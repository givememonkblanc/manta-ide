//! Quota signals must originate in the provider protocol, never ordinary model
//! output, tool logs, repository content or arbitrary stderr.
use super::*;
use std::sync::atomic::Ordering;

fn limited_message(message: &str) -> bool {
    let s = message.trim().to_ascii_lowercase();
    let s = s.strip_prefix("api error: ").unwrap_or(&s);
    [
        "you've hit your usage limit",
        "you have hit your usage limit",
        "usage limit reached",
        "free usage limit reached",
        "resource_exhausted",
        "you've hit your limit",
        "you've reached your usage limit",
        "you've hit your weekly limit",
        "you've hit your session limit",
        "you exceeded your current quota",
        "insufficient_quota",
        "usage_limit_reached",
        "rate limit exceeded",
        "rate limit reached",
        "quota exceeded",
        "your usage limit has been reached",
        "you have exhausted your quota",
    ]
    .iter()
    .any(|prefix| s.starts_with(prefix))
        || s.starts_with("request rejected (429) · usage limit reached")
        || (s.starts_with("429")
            && (s.contains("rate_limit_error")
                || s.contains("insufficient_quota")
                || s.contains("usage_limit_reached")))
}

pub(in crate::chat) fn limited_error(e: &Json) -> bool {
    ["type", "code", "codexErrorInfo", "error"].iter().any(|k| {
        matches!(
            e.get(k).and_then(Json::as_str),
            Some(
                "rate_limit_error"
                    | "usage_limit_reached"
                    | "usageLimitExceeded"
                    | "insufficient_quota"
                    | "rate_limit_exceeded"
                    | "RESOURCE_EXHAUSTED"
                    | "quota_exceeded"
                    | "rate_limit"
            )
        )
    }) || e
        .get("message")
        .and_then(Json::as_str)
        .is_some_and(limited_message)
}

pub(in crate::chat) fn limited_event(cli: DirectCli, e: &Json) -> bool {
    let kind = e.get("type").and_then(Json::as_str).unwrap_or("");
    match (cli, kind) {
        (DirectCli::Claude, "rate_limit_event") => {
            e.get("rate_limit_info")
                .and_then(|i| i.get("status"))
                .and_then(Json::as_str)
                == Some("rejected")
        }
        (DirectCli::Claude, "assistant") => {
            e.get("error").and_then(Json::as_str) == Some("rate_limit")
        }
        (DirectCli::Claude, "result")
            if e.get("is_error").and_then(Json::as_bool) == Some(true) =>
        {
            limited_error(e)
                || e.get("result")
                    .and_then(Json::as_str)
                    .is_some_and(limited_message)
        }
        (DirectCli::Codex, "turn.failed" | "error") => {
            limited_error(e) || e.get("error").is_some_and(limited_error)
        }
        _ => false,
    }
}

// OpenCode may keep retrying instead of sending a final ACP error. Observe
// only the primary provider failure emitted by this child's error logger.
pub(in crate::chat) fn opencode_limit(line: &str) -> bool {
    line.starts_with("timestamp=")
        && line.contains(" level=ERROR run=")
        && line.contains(" message=\"stream error\" providerID=")
        && line.contains(" small=false agent=")
        && line
            .split_once(" mode=primary error.error=\"AI_APICallError: ")
            .is_some_and(|(_, message)| limited_message(message))
}

#[derive(Default)]
pub(super) struct Pool {
    enabled: Vec<Worker>,
    fallback: Option<Worker>,
    exhausted: Vec<Worker>,
    pub last_builder: Option<Worker>,
}

pub(super) struct Launch {
    pub worker: Worker,
    pub args: Vec<String>,
}
impl Pool {
    pub fn for_thread(requests: &[String]) -> Self {
        let mut enabled = vec![Worker::Codex, Worker::OpenCode];
        let fallback = std::env::var("MANTA_TEAM_FALLBACK")
            .ok()
            .and_then(|v| Worker::parse(&v).ok());
        for w in [Worker::Claude, Worker::Antigravity] {
            if fallback == Some(w)
                || requests.iter().any(|r| {
                    matches!(handoff::target(r), Ok(Some(worker)) if worker==w)
                        || r.strip_prefix("/start ")
                            .and_then(|s| s.split_once(' '))
                            .and_then(|(name, _)| Worker::parse(name).ok())
                            == Some(w)
                })
            {
                enabled.push(w)
            }
        }
        Self {
            enabled,
            fallback,
            ..Self::default()
        }
    }

    pub fn allows(&self, w: Worker) -> bool {
        self.enabled.contains(&w)
    }
    fn ready(&self, w: Worker) -> bool {
        self.allows(w) && !self.exhausted.contains(&w)
    }
    pub fn exclude(&mut self, w: Worker) {
        if !self.exhausted.contains(&w) {
            self.exhausted.push(w)
        }
    }
    // Desktop owns the Child handles and enforces its sandbox. The Pado CLI
    // selects from explicitly enabled engines and supplies the native argv.
    fn launch(&self, cwd: &str, stage: Stage) -> Result<Option<Launch>, String> {
        let ready = self
            .enabled
            .iter()
            .copied()
            .filter(|w| self.ready(*w))
            .map(Worker::key)
            .collect::<Vec<_>>()
            .join(",");
        if ready.is_empty() {
            return Ok(None);
        }
        let role = match stage {
            Stage::Plan => "plan",
            Stage::Verify => "verify",
            Stage::Work(_) => "build",
            Stage::Fix(_) => "fix",
        };
        let mut args = vec!["control", "route", "--stage", role, "--ready", &ready];
        if let Stage::Work(w) | Stage::Fix(w) = stage {
            args.extend(["--preferred", w.key()]);
        }
        if let Some(w) = self.last_builder {
            args.extend(["--builder", w.key()]);
        }
        if let Some(w) = self.fallback {
            args.extend(["--fallback", w.key()]);
        }
        let raw = crate::pado::cli(cwd, &args)
            .map_err(|_| "Pado control unavailable. Install the paired CLI and Pado.")?;
        self.parse_launch(stage, &Json::parse(&raw)?).map(Some)
    }
    fn parse_launch(&self, stage: Stage, data: &Json) -> Result<Launch, String> {
        let w = Worker::parse(field(data, "engine")?)?;
        let read = matches!(stage, Stage::Verify | Stage::Plan);
        let acp = matches!(w, Worker::Antigravity | Worker::OpenCode);
        if !self.ready(w)
            || data.get("protocol").and_then(Json::as_i64) != Some(1)
            || data.get("readOnly").and_then(Json::as_bool) != Some(read)
            || field(data, "transport")? != if acp { "acp" } else { "jsonl" }
            || (stage == Stage::Verify
                && self.last_builder == Some(w)
                && self.enabled.iter().any(|v| *v != w && self.ready(*v)))
        {
            return Err("Pado returned an invalid engine or permission".into());
        }
        let args = data
            .get("args")
            .and_then(Json::as_arr)
            .ok_or("Missing Pado arguments")?
            .iter()
            .map(|a| a.as_str().map(str::to_owned).ok_or("Invalid Pado argument"))
            .collect::<Result<Vec<_>, _>>()?;
        // Fail closed on contract drift. Never turn arbitrary output into shell input.
        let expected = match w {
            Worker::Claude => DirectCli::Claude.args(if read { "review" } else { "build" }, None),
            Worker::Codex => DirectCli::Codex.args(if read { "plan" } else { "build" }, None),
            Worker::Antigravity if read => vec![
                "acp".into(),
                "--include-default-customizations=false".into(),
            ],
            Worker::Antigravity => vec!["acp".into()],
            Worker::OpenCode => ["acp", "--print-logs", "--log-level", "ERROR"]
                .map(str::to_owned)
                .to_vec(),
        };
        if args != expected {
            return Err("Pado launch arguments conflict with Desktop permissions".into());
        }
        Ok(Launch { worker: w, args })
    }
}

impl Live<'_> {
    pub(super) fn ensure_exited(&self) -> Result<(), String> {
        if let Some(child) = self.turn.process.lock().unwrap().as_ref() {
            if child
                .lock()
                .unwrap()
                .try_wait()
                .map_err(|e| e.to_string())?
                .is_none()
            {
                return Err("Worker exit not confirmed".into());
            }
        }
        Ok(())
    }
    pub(super) fn attempt(
        &mut self,
        stage: Stage,
        launch: &Launch,
        prompt: &str,
        activity: &mut handoff::Activity,
    ) -> Result<String, String> {
        let worker = launch.worker;
        self.turn.quota.store(false, Ordering::Release);
        let mut label = stage.label(worker);
        if stage == Stage::Verify && self.pool.last_builder == Some(worker) {
            label.push_str(" (fresh session, same engine)");
        }
        // The verifier gets the selected requirements, never past implementation reports.
        let with_memory;
        let prompt = match (&self.linked, stage) {
            (Some(task), Stage::Plan | Stage::Work(_) | Stage::Fix(_)) => {
                with_memory = format!("{}\n{prompt}", task.background());
                &with_memory
            }
            _ => prompt,
        };
        let result = self.step(label, |s| {
            agent(stage, launch, s.cwd, s.tid, s.turn, prompt, |c| {
                activity.observe(c)
            })
        });
        if result.is_err() && self.turn.quota.load(Ordering::Acquire) && !self.turn.stopped() {
            self.ensure_exited()?;
            self.pool.exclude(worker);
        }
        result
    }
    pub(super) fn switch(&mut self, from: Worker, to: Worker, details: &str) -> Result<(), String> {
        self.step(format!("Quota · {} → {}", from.key(), to.key()), |_| {
            Ok(format!(
                "Usage limit reached. Fresh session on {}.\n{details}",
                to.key()
            ))
        })?;
        Ok(())
    }

    pub(super) fn implement(
        &mut self,
        original: &Job,
        recovery: Option<&str>,
    ) -> Result<String, String> {
        if !self.pool.allows(original.owner) {
            return Err("Worker not enabled for this team. Choose the worker explicitly to share this task.".into());
        }
        let mut job = original.clone();
        let mut context = recovery.map(str::to_owned);
        loop {
            self.active()?;
            let launch = self
                .pool
                .launch(self.cwd, job.stage())?
                .ok_or("No eligible team worker remaining")?;
            let owner = launch.worker;
            if owner != job.owner {
                self.switch(job.owner, owner, "Continuing the pending assignment.")?;
                job.owner = owner;
            }
            if let Some(j) = &self.journal {
                j.save(&self.copy, &job, None)?;
            }
            let mut activity = handoff::Activity::default();
            let before = self.copy.snapshot()?;
            let result = self.attempt(
                job.stage(),
                &launch,
                &job.prompt(context.as_deref()),
                &mut activity,
            );
            let after = self.copy.snapshot();
            self.boundaries.push(format!(
                "{} {} {before:016x} -> {}",
                owner.key(),
                if result.is_ok() { "finished" } else { "interrupted" },
                after.as_ref().map(|v| format!("{v:016x}")).unwrap_or_else(|_| "unknown".into())
            ));
            if result.is_ok() {
                after?;
            }
            let Some(j) = &self.journal else {
                return result;
            };
            let error = match result {
                Ok(answer) => {
                    self.pool.last_builder = Some(owner);
                    j.clear()?;
                    return Ok(answer);
                }
                Err(error) => error,
            };
            self.ensure_exited()?;
            j.save(&self.copy, &job, Some(&activity))?;
            if !self.turn.stopped() && !self.pool.ready(owner) {
                if let Some(to) = self.pool.launch(self.cwd, job.stage())?.map(|l| l.worker) {
                    let (restored, info) = j.load(&self.copy, to)?;
                    self.switch(owner, to, &info)?;
                    job = restored;
                    context = Some(info);
                    continue;
                }
                return Err("All eligible workers reached their limits. Work saved. Retry /handoff with a different available worker.".into());
            }
            let reason = if self.turn.timed_out.load(Ordering::Acquire) {
                "Team timed out".into()
            } else if self.turn.stopped() {
                "Task stopped by user".into()
            } else {
                error
            };
            return Err(format!(
                "Interrupted {}. Review the copy, then send /handoff {} in this thread.\n{reason}",
                owner.key(),
                owner.other().key()
            ));
        }
    }

    pub(super) fn readonly(&mut self, stage: Stage, prompt: &str) -> Result<String, String> {
        let before = self.copy.snapshot()?;
        loop {
            self.active()?;
            let launch = self
                .pool
                .launch(self.cwd, stage)?
                .ok_or("No independent review available. Work is not verified.")?;
            let worker = launch.worker;
            let result = self.attempt(stage, &launch, prompt, &mut handoff::Activity::default());
            if self.copy.snapshot()? != before {
                return Err(
                    "Files changed during a read-only stage. Manual review required.".into(),
                );
            }
            if result.is_ok() || self.turn.stopped() || self.pool.ready(worker) {
                return result;
            }
            let to = self
                .pool
                .launch(self.cwd, stage)?
                .map(|l| l.worker)
                .ok_or("All eligible agents reached their limits. Work is not verified.")?;
            self.switch(
                worker,
                to,
                "Read-only stage. No implementation will be replayed.",
            )?;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn event(cli: DirectCli, s: &str) -> bool {
        limited_event(cli, &Json::parse(s).unwrap())
    }
    #[test]
    fn quota_is_a_provider_signal_not_free_text_or_a_context_window() {
        for data in [
            r#"{"type":"assistant","message":{"content":[{"type":"text","text":"Usage limit reached"}]}}"#,
            r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed_warning"}}"#,
            r#"{"type":"result","is_error":false,"result":"Usage limit reached"}"#,
            r#"{"type":"result","is_error":true,"result":"Not logged in"}"#,
            r#"{"type":"result","is_error":true,"result":"Context window exceeded"}"#,
            r#"{"type":"result","is_error":true,"result":"API Error: Connection refused"}"#,
            r#"{"type":"result","is_error":true,"result":"API Error: 401 authentication_error"}"#,
        ] {
            assert!(!event(DirectCli::Claude, data), "{data}")
        }
        for data in [
            r#"{"type":"rate_limit_event","rate_limit_info":{"status":"rejected"}}"#,
            r#"{"type":"assistant","error":"rate_limit"}"#,
            r#"{"type":"result","is_error":true,"result":"You've hit your limit · resets 5pm"}"#,
            r#"{"type":"result","is_error":true,"result":"API Error: Request rejected (429) · Usage limit reached"}"#,
        ] {
            assert!(event(DirectCli::Claude, data), "{data}")
        }
        for data in [
            r#"{"type":"turn.failed","error":{"codexErrorInfo":"usageLimitExceeded"}}"#,
            r#"{"type":"error","message":"You've hit your usage limit. Try later."}"#,
            r#"{"type":"turn.failed","error":{"code":"insufficient_quota"}}"#,
        ] {
            assert!(event(DirectCli::Codex, data))
        }
        for data in [
            r#"{"type":"item.completed","item":{"type":"agent_message","text":"usage limit reached"}}"#,
            r#"{"type":"turn.failed","error":{"message":"Rate limit documentation provided by user"}}"#,
            r#"{"type":"turn.failed","error":{"message":"maximum context length exceeded"}}"#,
        ] {
            assert!(!event(DirectCli::Codex, data))
        }
        assert!(limited_error(
            &Json::parse(r#"{"code":"rate_limit_exceeded"}"#).unwrap()
        ));
        assert!(!limited_error(
            &Json::parse(r#"{"message":"Unauthorized"}"#).unwrap()
        ));
    }

    #[test]
    fn opencode_internal_retries_are_distinct_from_tool_output() {
        let line = r#"timestamp=2027-01-01T00:00:00.000Z level=ERROR run=test message="stream error" providerID=opencode modelID=test session.id=test small=false agent=build mode=primary error.error="AI_APICallError: Free usage limit reached. More information""#;
        assert!(opencode_limit(line));
        assert!(!opencode_limit("Free usage limit reached."));
        assert!(!opencode_limit(&line.replace("small=false", "small=true")));
        assert!(!opencode_limit(
            &line.replace("Free usage limit reached", "network error")
        ));
        assert!(!opencode_limit(
            &line.replace("stream error", "tool result")
        ));
    }
    #[test]
    fn verify_requires_a_ready_independent_engine_and_read_only_argv() {
        use Worker::*;
        let mut pool = Pool::for_thread(&["goal".into(), "/handoff agy".into()]);
        pool.last_builder = Some(Antigravity);
        let json = r#"{"protocol":1,"engine":"codex","transport":"jsonl","readOnly":true,"args":["exec","--json","--skip-git-repo-check","-s","read-only","-"]}"#;
        let allowed = |s: &str| {
            pool.parse_launch(Stage::Verify, &Json::parse(s).unwrap())
                .is_ok()
        };
        assert!(allowed(json));
        assert!(!allowed(&json.replace("read-only", "workspace-write")));
        assert!(!allowed(&json.replace("true", "false")));
        assert!(!allowed(&json.replace("jsonl", "acp")));
        assert!(!allowed(
            r#"{"protocol":1,"engine":"agy","transport":"acp","readOnly":true,"args":["acp","--include-default-customizations=false"]}"#
        ));
        pool.exclude(Codex);
        assert!(pool
            .parse_launch(Stage::Verify, &Json::parse(json).unwrap())
            .is_err());
        assert_eq!(
            handoff::target("/handoff antigravity").unwrap(),
            Some(Antigravity)
        );
    }

    #[test]
    fn claude_reviewer_cannot_reuse_a_session_or_tools() {
        let args = DirectCli::Claude.args("review", None);
        assert!(args.windows(2).any(|a| a == ["--tools", ""]));
        assert!(args.contains(&"--strict-mcp-config".into()));
        assert!(!args.contains(&"--resume".into()));
    }
}
