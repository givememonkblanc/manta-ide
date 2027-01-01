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
    pub fn pick(&self, stage: Stage) -> Option<Worker> {
        let mut candidates = self.enabled.iter().copied().filter(|&w| self.ready(w));
        match stage {
            // Prefer a different engine. Even with only one left, use a
            // fresh session with no builder transcript or write tools.
            Stage::Verify => candidates
                .clone()
                .find(|w| Some(*w) != self.last_builder)
                .or_else(|| candidates.next()),
            Stage::Plan => candidates.next(),
            Stage::Work(w) | Stage::Fix(w) => [Some(w), self.fallback, Some(w.other())]
                .into_iter()
                .flatten()
                .find(|&v| self.ready(v))
                .or_else(|| candidates.next()),
        }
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
        worker: Worker,
        prompt: &str,
        activity: &mut handoff::Activity,
    ) -> Result<String, String> {
        self.turn.quota.store(false, Ordering::Release);
        let mut label = stage.label(worker);
        if stage == Stage::Verify && self.pool.last_builder == Some(worker) {
            label.push_str(" (fresh session, same engine)");
        }
        let result = self.step(label, |s| {
            agent(stage, worker, s.cwd, s.tid, s.turn, prompt, |c| {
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
            let owner = self
                .pool
                .pick(job.stage())
                .ok_or("No eligible team worker remaining")?;
            if owner != job.owner {
                self.switch(job.owner, owner, "Continuing the pending assignment.")?;
                job.owner = owner;
            }
            if let Some(j) = &self.journal {
                j.save(&self.copy, &job, None)?;
            }
            let mut activity = handoff::Activity::default();
            let result = self.attempt(
                job.stage(),
                owner,
                &job.prompt(context.as_deref()),
                &mut activity,
            );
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
                if let Some(to) = self.pool.pick(job.stage()) {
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
            let worker = self
                .pool
                .pick(stage)
                .ok_or("No independent review available. Work is not verified.")?;
            let result = self.attempt(stage, worker, prompt, &mut handoff::Activity::default());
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
                .pick(stage)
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
    fn antigravity_can_take_over_without_becoming_its_own_first_reviewer() {
        use Worker::*;
        let mut p = Pool {
            enabled: vec![Codex, OpenCode, Claude, Antigravity],
            fallback: Some(Antigravity),
            ..Pool::default()
        };
        assert_eq!(handoff::target("/handoff agy").unwrap(), Some(Antigravity));
        assert_eq!(
            handoff::target("/handoff antigravity").unwrap(),
            Some(Antigravity)
        );
        p.exclude(Claude);
        assert_eq!(p.pick(Stage::Work(Claude)), Some(Antigravity));
        p.last_builder = Some(Antigravity);
        assert_eq!(p.pick(Stage::Verify), Some(Codex));
        p.exclude(Codex);
        assert_eq!(p.pick(Stage::Verify), Some(OpenCode));
        p.exclude(OpenCode);
        assert_eq!(p.pick(Stage::Verify), Some(Antigravity));
    }
    #[test]
    fn route_is_bounded_across_build_review_and_corrections() {
        use Worker::*;
        let mut p = Pool {
            enabled: vec![Codex, OpenCode, Claude],
            ..Pool::default()
        };
        assert_eq!(p.pick(Stage::Work(Claude)), Some(Claude));
        p.exclude(Claude);
        assert_eq!(p.pick(Stage::Work(Claude)), Some(OpenCode));
        p.last_builder = Some(OpenCode);
        assert_eq!(p.pick(Stage::Verify), Some(Codex));
        p.exclude(Codex);
        assert_eq!(p.pick(Stage::Verify), Some(OpenCode));
        assert_eq!(p.pick(Stage::Fix(Codex)), Some(OpenCode));
        assert_eq!(p.pick(Stage::Plan), Some(OpenCode));
        p.exclude(OpenCode);
        for stage in [
            Stage::Work(Claude),
            Stage::Fix(OpenCode),
            Stage::Plan,
            Stage::Verify,
        ] {
            assert_eq!(p.pick(stage), None);
        }
    }

    #[test]
    fn prefer_another_reviewer_and_support_explicit_claude_takeover() {
        use Worker::*;
        let mut p = Pool::for_thread(&["goal".into(), "/handoff claude".into()]);
        p.fallback = None;
        assert!(p.allows(Claude));
        p.last_builder = Some(Codex);
        assert_eq!(p.pick(Stage::Verify), Some(OpenCode));
        p.exclude(OpenCode);
        assert_eq!(p.pick(Stage::Verify), Some(Claude));
        let args = DirectCli::Claude.args("review", None);
        assert!(args.windows(2).any(|a| a == ["--tools", ""]));
        assert!(args.contains(&"--strict-mcp-config".into()));
        assert!(!args.contains(&"--resume".into()));
    }
}
