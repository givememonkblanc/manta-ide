//! Native Rust ACP JSON-RPC 2.0 streaming chat manager for `manta --backend native acp`.
//!
//! Keeps one persistent ACP child process + `sessionId` per thread across turns (so multi-turn
//! conversation memory survives within a session), streams `agent_message_chunk` text deltas and
//! `tool_call` / `tool_call_update` cards, and cleanly disposes child processes on cancel/delete/exit.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::json::Json;
use crate::terminal::{resolve_manta_bin, EventSink};
use crate::security::{hide_console_window, write_private_file};

/// Bounds on what is written to disk: chat history must not grow without limit.
const MAX_SAVED_THREADS: usize = 50;
const MAX_SAVED_MESSAGES: usize = 500;
const MAX_TOOL_OUTPUT_CHARS: usize = 4_000;

#[derive(Clone, Debug, PartialEq, Eq)]
struct ChatToolCall {
    id: String,
    name: String,
    status: String,
    args: Option<String>,
    output: Option<String>,
}

#[derive(Clone)]
struct ChatMessage {
    id: String,
    role: String,
    content: String,
    created_at: u64,
    streaming: bool,
    tool_calls: Vec<ChatToolCall>,
    error: Option<String>,
}

#[derive(Clone)]
struct ChatThread {
    id: String,
    worktree_path: String,
    title: String,
    backend: String,
    mode: String,
    busy: bool,
    created_at: u64,
    messages: Vec<ChatMessage>,
    /// Loaded from disk after a restart. The agent process is new, so it does not remember it.
    restored: bool,
}

/// Long-lived ACP stdio process owned by a single chat thread.
struct AcpSession {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    stderr_tail: Arc<Mutex<String>>,
    session_id: String,
    next_id: i64,
}

impl AcpSession {
    fn spawn(cmd: &str, args: &[String], cwd: &str, trace_id: &str) -> Result<Self, String> {
        let mut command = Command::new(cmd);
        command
            .args(args)
            .current_dir(cwd)
            .env("MANTA_REMORA_CLIENT", "ide")
            .env("MANTA_TRACE_ID", trace_id)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        hide_console_window(&mut command);

        let mut child = command.spawn().map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                let name = Path::new(cmd).file_name().and_then(|s| s.to_str()).unwrap_or(cmd);
                let install = if name.to_ascii_lowercase().starts_with("agy") {
                    "Install Antigravity (https://antigravity.google)"
                } else {
                    "Install Manta CLI (https://github.com/givememonkblanc/manta)"
                };
                format!("CLI \"{name}\" was not found on PATH. {install} or switch to Terminal.")
            } else {
                e.to_string()
            }
        })?;

        let stdin = child.stdin.take().ok_or("Missing stdin")?;
        let stdout = BufReader::new(child.stdout.take().ok_or("Missing stdout")?);
        let stderr_tail = Arc::new(Mutex::new(String::new()));
        if let Some(mut se) = child.stderr.take() {
            let tail = Arc::clone(&stderr_tail);
            std::thread::spawn(move || {
                let mut buf = [0u8; 2048];
                while let Ok(n) = se.read(&mut buf) {
                    if n == 0 {
                        break;
                    }
                    let chunk = String::from_utf8_lossy(&buf[..n]);
                    let mut g = tail.lock().unwrap();
                    g.push_str(&chunk);
                    if g.len() > 2048 {
                        let cut = g.len() - 1024;
                        let mut idx = cut;
                        while idx < g.len() && !g.is_char_boundary(idx) {
                            idx += 1;
                        }
                        g.drain(..idx);
                    }
                }
            });
        }

        let mut sess = Self {
            child,
            stdin,
            stdout,
            stderr_tail,
            session_id: String::new(),
            next_id: 1,
        };
        if let Err(err) = sess.handshake(cwd) {
            sess.terminate();
            return Err(err);
        }
        Ok(sess)
    }

    fn send_rpc(&mut self, id: i64, method: &str, params: Json) -> Result<(), String> {
        let mut msg = Json::obj();
        msg.insert("jsonrpc".into(), Json::from("2.0"));
        msg.insert("id".into(), Json::from(id));
        msg.insert("method".into(), Json::from(method));
        msg.insert("params".into(), params);
        writeln!(self.stdin, "{}", Json::Obj(msg).stringify()).map_err(|e| e.to_string())?;
        self.stdin.flush().map_err(|e| e.to_string())
    }

    fn send_notification(&mut self, method: &str, params: Json) -> Result<(), String> {
        let mut msg = Json::obj();
        msg.insert("jsonrpc".into(), Json::from("2.0"));
        msg.insert("method".into(), Json::from(method));
        msg.insert("params".into(), params);
        writeln!(self.stdin, "{}", Json::Obj(msg).stringify()).map_err(|e| e.to_string())?;
        self.stdin.flush().map_err(|e| e.to_string())
    }

    fn read_message(&mut self) -> Option<Json> {
        let mut line = String::new();
        loop {
            line.clear();
            let n = self.stdout.read_line(&mut line).unwrap_or(0);
            if n == 0 {
                return None;
            }
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            if let Ok(msg) = Json::parse(trimmed) {
                return Some(msg);
            }
        }
    }

    fn stderr_hint(&self, fallback: &str) -> String {
        let err_s = self.stderr_tail.lock().unwrap().trim().to_string();
        if err_s.is_empty() {
            fallback.to_string()
        } else {
            err_s.chars().take(500).collect()
        }
    }

    fn handshake(&mut self, cwd: &str) -> Result<(), String> {
        let init_id = self.next_id;
        self.next_id += 1;
        let mut init_p = Json::obj();
        init_p.insert("protocolVersion".into(), Json::from(1i64));
        init_p.insert("clientCapabilities".into(), Json::Obj(Json::obj()));
        let mut info = Json::obj();
        info.insert("name".into(), Json::from("manta-ide"));
        info.insert("version".into(), Json::from(env!("CARGO_PKG_VERSION")));
        init_p.insert("clientInfo".into(), Json::Obj(info));
        self.send_rpc(init_id, "initialize", Json::Obj(init_p))?;

        loop {
            let Some(msg) = self.read_message() else {
                return Err(self.stderr_hint("ACP agent exited during initialize"));
            };
            if msg.get("id").and_then(Json::as_i64) == Some(init_id) {
                if let Some(err) = msg.get("error").and_then(|e| e.get("message")).and_then(Json::as_str) {
                    return Err(err.to_string());
                }
                break;
            }
        }

        let new_id = self.next_id;
        self.next_id += 1;
        let mut p = Json::obj();
        p.insert("cwd".into(), Json::from(cwd));
        p.insert("mcpServers".into(), Json::Arr(Vec::new()));
        self.send_rpc(new_id, "session/new", Json::Obj(p))?;

        loop {
            let Some(msg) = self.read_message() else {
                return Err(self.stderr_hint("ACP agent exited during session/new"));
            };
            if msg.get("id").and_then(Json::as_i64) == Some(new_id) {
                if let Some(err) = msg.get("error").and_then(|e| e.get("message")).and_then(Json::as_str) {
                    return Err(err.to_string());
                }
                let sid = msg
                    .get("result")
                    .and_then(|r| r.get("sessionId"))
                    .and_then(Json::as_str)
                    .unwrap_or("")
                    .to_string();
                if sid.is_empty() {
                    return Err("ACP session/new returned no sessionId".to_string());
                }
                self.session_id = sid;
                return Ok(());
            }
        }
    }

    fn prompt(
        &mut self,
        mode: &str,
        prompt: &str,
        mut on_delta: impl FnMut(&str),
        mut on_tool_call: impl FnMut(ChatToolCall),
    ) -> Result<(), String> {
        let req_id = self.next_id;
        self.next_id += 1;
        let mut block = Json::obj();
        block.insert("type".into(), Json::from("text"));
        block.insert("text".into(), Json::from(prompt));
        let mut p = Json::obj();
        p.insert("sessionId".into(), Json::from(self.session_id.as_str()));
        p.insert("prompt".into(), Json::Arr(vec![Json::Obj(block)]));
        self.send_rpc(req_id, "session/prompt", Json::Obj(p))?;

        while let Some(msg) = self.read_message() {
            let id = msg.get("id").and_then(Json::as_i64);
            let method = msg.get("method").and_then(Json::as_str);

            if id == Some(req_id) {
                if let Some(err) = msg.get("error").and_then(|e| e.get("message")).and_then(Json::as_str) {
                    return Err(err.to_string());
                }
                return Ok(());
            }

            if method == Some("session/update") {
                if let Some(upd) = msg.get("params").and_then(|p| p.get("update")) {
                    let kind = upd.get("sessionUpdate").and_then(Json::as_str).unwrap_or("");
                    if kind == "tool_call" || kind == "tool_call_update" {
                        if let Some(tc) = parse_tool_call(upd) {
                            on_tool_call(tc);
                        }
                    } else if kind == "agent_thought_chunk" || kind == "user_message_chunk" {
                        // Private reasoning and the echoed prompt are not part of the answer.
                    } else if let Some(t) = upd.get("content").and_then(|c| c.get("text")).and_then(Json::as_str) {
                        on_delta(t);
                    }
                }
            } else if method == Some("session/request_permission") {
                if let Some(perm_id) = msg.get("id") {
                    let tool_kind = msg
                        .get("params")
                        .and_then(|p| p.get("toolCall"))
                        .and_then(|tc| tc.get("kind"))
                        .and_then(Json::as_str)
                        .unwrap_or("");
                    let is_read = tool_kind == "read" || tool_kind == "search";
                    let allow = mode == "build" || is_read;
                    let options = msg
                        .get("params")
                        .and_then(|p| p.get("options"))
                        .and_then(Json::as_arr)
                        .unwrap_or(&[]);
                    let picked = if allow {
                        find_option_id(options, &["allow_once", "allow_always"])
                            .or_else(|| options.first().and_then(|o| o.get("optionId")).and_then(Json::as_str))
                    } else {
                        find_option_id(options, &["reject_once", "reject_always"])
                    };
                    let outcome = if let Some(opt_id) = picked {
                        let mut o = Json::obj();
                        o.insert("outcome".into(), Json::from("selected"));
                        o.insert("optionId".into(), Json::from(opt_id));
                        Json::Obj(o)
                    } else {
                        let mut o = Json::obj();
                        o.insert("outcome".into(), Json::from("cancelled"));
                        Json::Obj(o)
                    };
                    let mut res_obj = Json::obj();
                    res_obj.insert("outcome".into(), outcome);
                    let mut reply = Json::obj();
                    reply.insert("jsonrpc".into(), Json::from("2.0"));
                    reply.insert("id".into(), perm_id.clone());
                    reply.insert("result".into(), Json::Obj(res_obj));
                    let _ = writeln!(self.stdin, "{}", Json::Obj(reply).stringify());
                    let _ = self.stdin.flush();
                }
            }
        }
        Err(self.stderr_hint("ACP agent exited before completing the response"))
    }

    fn is_alive(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(None))
    }

    fn terminate(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Drop for AcpSession {
    fn drop(&mut self) {
        self.terminate();
    }
}

fn find_option_id<'a>(options: &'a [Json], kinds: &[&str]) -> Option<&'a str> {
    for want in kinds {
        for opt in options {
            if opt.get("kind").and_then(Json::as_str) == Some(*want) {
                if let Some(id) = opt.get("optionId").and_then(Json::as_str) {
                    return Some(id);
                }
            }
        }
    }
    None
}

fn json_to_display_string(v: &Json) -> Option<String> {
    match v {
        Json::Null => None,
        Json::Str(s) => Some(s.clone()),
        other => Some(other.stringify()),
    }
}

fn truncate_chars(s: String, max: usize) -> String {
    if s.chars().count() <= max {
        s
    } else {
        let mut out: String = s.chars().take(max).collect();
        out.push_str("\n… (truncated)");
        out
    }
}

fn parse_tool_call(u: &Json) -> Option<ChatToolCall> {
    let id = u
        .get("toolCallId")
        .and_then(Json::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("tc_0")
        .to_string();
    let name = u
        .get("title")
        .or_else(|| u.get("kind"))
        .and_then(Json::as_str)
        .filter(|s| !s.is_empty())
        .unwrap_or("tool")
        .to_string();
    let raw_st = u.get("status").and_then(Json::as_str).unwrap_or("in_progress");
    let status = match raw_st {
        "completed" => "completed",
        "failed" => "failed",
        _ => "running",
    }
    .to_string();
    let args = u
        .get("rawInput")
        .and_then(json_to_display_string)
        .map(|s| truncate_chars(s, MAX_TOOL_OUTPUT_CHARS));
    let output = if let Some(raw_out) = u.get("rawOutput").and_then(json_to_display_string) {
        Some(truncate_chars(raw_out, MAX_TOOL_OUTPUT_CHARS))
    } else if let Some(arr) = u.get("content").and_then(Json::as_arr) {
        let texts: Vec<&str> = arr
            .iter()
            .filter_map(|c| {
                c.get("content")
                    .and_then(|inner| inner.get("text"))
                    .and_then(Json::as_str)
                    .or_else(|| c.get("text").and_then(Json::as_str))
            })
            .filter(|s| !s.is_empty())
            .collect();
        if texts.is_empty() {
            None
        } else {
            Some(truncate_chars(texts.join("\n"), MAX_TOOL_OUTPUT_CHARS))
        }
    } else {
        None
    };
    Some(ChatToolCall {
        id,
        name,
        status,
        args,
        output,
    })
}

fn merge_tool_call(list: &mut Vec<ChatToolCall>, incoming: ChatToolCall) -> ChatToolCall {
    if let Some(existing) = list.iter_mut().find(|x| x.id == incoming.id) {
        if incoming.name != "tool" {
            existing.name = incoming.name;
        }
        existing.status = incoming.status;
        if incoming.args.is_some() {
            existing.args = incoming.args;
        }
        if incoming.output.is_some() {
            existing.output = incoming.output;
        }
        existing.clone()
    } else {
        list.push(incoming.clone());
        incoming
    }
}

#[derive(Clone)]
pub struct ChatManager {
    threads: Arc<Mutex<BTreeMap<String, ChatThread>>>,
    acp_sessions: Arc<Mutex<BTreeMap<String, Arc<Mutex<AcpSession>>>>>,
    active_oneshot: Arc<Mutex<BTreeMap<String, Arc<Mutex<Child>>>>>,
    /// Session ids of directly-run CLIs (Claude Code, Codex), so the next turn resumes the same
    /// conversation. Kept in memory only, like live ACP sessions.
    cli_sessions: Arc<Mutex<BTreeMap<String, String>>>,
    seq: Arc<Mutex<u64>>,
    emit: EventSink,
    store: Option<PathBuf>,
    acp_override: Option<(String, Vec<String>)>,
}

impl ChatManager {
    /// `store` is the file chat history is saved to (and loaded from); `None` keeps it in memory only.
    pub fn new(emit: EventSink, store: Option<PathBuf>) -> Self {
        let threads = store.as_deref().map(load_threads).unwrap_or_default();
        // Ids are `<prefix>_<hex counter>`; continue after the highest one already on disk.
        let next = threads
            .values()
            .flat_map(|t| std::iter::once(t.id.as_str()).chain(t.messages.iter().map(|m| m.id.as_str())))
            .filter_map(|id| u64::from_str_radix(id.rsplit('_').next()?, 16).ok())
            .max()
            .map_or(1, |m| m + 1);
        Self {
            threads: Arc::new(Mutex::new(threads)),
            acp_sessions: Arc::new(Mutex::new(BTreeMap::new())),
            active_oneshot: Arc::new(Mutex::new(BTreeMap::new())),
            cli_sessions: Arc::new(Mutex::new(BTreeMap::new())),
            seq: Arc::new(Mutex::new(next)),
            emit,
            store,
            acp_override: None,
        }
    }

    /// Writes history to disk. Called after structural changes and finished turns, not per streamed
    /// token. Failures are ignored: losing history must never break chatting.
    fn persist(&self) {
        if let Some(path) = &self.store {
            save_threads(path, &self.threads.lock().unwrap());
        }
    }

    fn next_id(&self, prefix: &str) -> String {
        let mut n = self.seq.lock().unwrap();
        let v = *n;
        *n += 1;
        format!("{prefix}_{v:06x}")
    }

    fn now_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    pub fn list(&self, worktree_path: Option<&str>) -> Json {
        let guard = self.threads.lock().unwrap();
        let items: Vec<Json> = guard
            .values()
            .filter(|t| worktree_path.map(|w| t.worktree_path == w).unwrap_or(true))
            .map(thread_to_json)
            .collect();
        Json::Arr(items)
    }

    pub fn create(&self, worktree_path: &str, backend: &str, mode: &str) -> Json {
        let id = self.next_id("chat");
        let count = {
            let guard = self.threads.lock().unwrap();
            guard.values().filter(|t| t.worktree_path == worktree_path).count() + 1
        };
        let thread = ChatThread {
            id: id.clone(),
            worktree_path: worktree_path.to_string(),
            title: format!("Chat {count}"),
            backend: if backend.is_empty() { "manta-native" } else { backend }.to_string(),
            mode: if mode.is_empty() { "build" } else { mode }.to_string(),
            busy: false,
            created_at: Self::now_ms(),
            messages: Vec::new(),
            restored: false,
        };
        let snap = thread_to_json(&thread);
        self.threads.lock().unwrap().insert(id.clone(), thread);
        self.persist();
        self.emit_thread("thread-updated", &id, snap.clone());
        snap
    }

    pub fn set_mode(&self, thread_id: &str, mode: &str) -> Json {
        let mut guard = self.threads.lock().unwrap();
        if let Some(t) = guard.get_mut(thread_id) {
            t.mode = mode.to_string();
            let snap = thread_to_json(t);
            drop(guard);
            self.persist();
            self.emit_thread("thread-updated", thread_id, snap.clone());
            return snap;
        }
        Json::Null
    }

    pub fn delete(&self, thread_id: &str) {
        self.kill_thread_process(thread_id);
        self.threads.lock().unwrap().remove(thread_id);
        self.persist();
        let mut ev = Json::obj();
        ev.insert("type".into(), Json::from("thread-deleted"));
        ev.insert("threadId".into(), Json::from(thread_id));
        (self.emit)("chat-event", Json::Obj(ev));
    }

    pub fn cancel(&self, thread_id: &str) {
        // Oneshot backend (manta-codex) is stopped immediately.
        if let Some(child) = self.active_oneshot.lock().unwrap().remove(thread_id) {
            let _ = child.lock().unwrap().kill();
            return;
        }
        // For persistent ACP sessions, try a polite cancel if unlocked; otherwise terminate cleanly
        // once the active turn releases the lock.
        if let Some(sess_arc) = self.acp_sessions.lock().unwrap().remove(thread_id) {
            dispose_acp_session(sess_arc, true);
        }
    }

    pub fn close_all(&self) {
        let sessions: Vec<_> = {
            let mut g = self.acp_sessions.lock().unwrap();
            let vals = g.values().cloned().collect();
            g.clear();
            vals
        };
        for s in sessions {
            dispose_acp_session(s, false);
        }
        let oneshots: Vec<_> = {
            let mut g = self.active_oneshot.lock().unwrap();
            let vals = g.values().cloned().collect();
            g.clear();
            vals
        };
        for c in oneshots {
            if let Ok(mut guard) = c.try_lock() {
                let _ = guard.kill();
            }
        }
    }

    fn kill_thread_process(&self, thread_id: &str) {
        if let Some(child) = self.active_oneshot.lock().unwrap().remove(thread_id) {
            let _ = child.lock().unwrap().kill();
        }
        if let Some(sess_arc) = self.acp_sessions.lock().unwrap().remove(thread_id) {
            dispose_acp_session(sess_arc, false);
        }
        self.cli_sessions.lock().unwrap().remove(thread_id);
    }

    pub fn send(&self, thread_id: &str, text: &str) -> Result<Json, String> {
        let clean = text.trim();
        if clean.is_empty() {
            return Err("Message cannot be empty".to_string());
        }
        let user_id = self.next_id("msg");
        let ai_id = self.next_id("msg");
        let (worktree, backend, mode, snap) = {
            let mut guard = self.threads.lock().unwrap();
            let t = guard.get_mut(thread_id).ok_or("Unknown chat thread")?;
            if t.busy {
                return Err("Thread is already generating a response".to_string());
            }
            if t.messages.is_empty() {
                t.title = clean.chars().take(36).collect();
            }
            t.messages.push(ChatMessage {
                id: user_id,
                role: "user".into(),
                content: clean.to_string(),
                created_at: Self::now_ms(),
                streaming: false,
                tool_calls: Vec::new(),
                error: None,
            });
            t.messages.push(ChatMessage {
                id: ai_id.clone(),
                role: "assistant".into(),
                content: String::new(),
                created_at: Self::now_ms(),
                streaming: true,
                tool_calls: Vec::new(),
                error: None,
            });
            t.busy = true;
            (t.worktree_path.clone(), t.backend.clone(), t.mode.clone(), thread_to_json(t))
        };
        self.persist(); // the prompt is saved right away, so a crash mid-turn does not lose it
        self.emit_thread("thread-updated", thread_id, snap.clone());

        let threads = Arc::clone(&self.threads);
        let acp_sessions = Arc::clone(&self.acp_sessions);
        let active_oneshot = Arc::clone(&self.active_oneshot);
        let cli_sessions = Arc::clone(&self.cli_sessions);
        let store = self.store.clone();
        let emit = Arc::clone(&self.emit);
        let acp_override = self.acp_override.clone();
        let tid = thread_id.to_string();
        let prompt = if mode == "plan" {
            format!("[PLAN MODE — read-only analysis, do not edit files]\n{clean}")
        } else {
            clean.to_string()
        };

        std::thread::spawn(move || {
            let emit_delta = |delta: &str| {
                {
                    let mut guard = threads.lock().unwrap();
                    if let Some(t) = guard.get_mut(&tid) {
                        if let Some(m) = t.messages.iter_mut().find(|m| m.id == ai_id) {
                            m.content.push_str(delta);
                        }
                    }
                }
                let mut ev = Json::obj();
                ev.insert("type".into(), Json::from("message-delta"));
                ev.insert("threadId".into(), Json::from(tid.as_str()));
                ev.insert("messageId".into(), Json::from(ai_id.as_str()));
                ev.insert("delta".into(), Json::from(delta));
                emit("chat-event", Json::Obj(ev));
            };

            let emit_tool = |tc: ChatToolCall| {
                let merged = {
                    let mut guard = threads.lock().unwrap();
                    if let Some(t) = guard.get_mut(&tid) {
                        if let Some(m) = t.messages.iter_mut().find(|m| m.id == ai_id) {
                            merge_tool_call(&mut m.tool_calls, tc)
                        } else {
                            tc
                        }
                    } else {
                        tc
                    }
                };
                let mut ev = Json::obj();
                ev.insert("type".into(), Json::from("tool-call"));
                ev.insert("threadId".into(), Json::from(tid.as_str()));
                ev.insert("messageId".into(), Json::from(ai_id.as_str()));
                ev.insert("toolCall".into(), tool_call_to_json(&merged));
                emit("chat-event", Json::Obj(ev));
            };

            let res = if backend == "manta-codex" {
                run_codex_oneshot(&mode, &worktree, &prompt, &tid, &active_oneshot, emit_delta, emit_tool)
            } else if let Some(cli) = DirectCli::for_backend(&backend) {
                run_direct_cli_turn(
                    cli,
                    &mode,
                    &worktree,
                    &prompt,
                    &tid,
                    &active_oneshot,
                    &cli_sessions,
                    emit_delta,
                    emit_tool,
                )
            } else {
                run_persistent_acp_turn(
                    &backend,
                    &mode,
                    &worktree,
                    &prompt,
                    &tid,
                    &acp_sessions,
                    acp_override.as_ref(),
                    emit_delta,
                    emit_tool,
                )
            };

            active_oneshot.lock().unwrap().remove(&tid);
            let final_snap = {
                let mut guard = threads.lock().unwrap();
                if let Some(t) = guard.get_mut(&tid) {
                    if let Some(m) = t.messages.iter_mut().find(|m| m.id == ai_id) {
                        m.streaming = false;
                        if let Err(err) = res {
                            m.error = Some(err.clone());
                            if m.content.is_empty() {
                                m.content = format!("Error: {err}");
                            }
                        }
                    }
                    t.busy = false;
                    t.restored = false; // it has talked to the live agent since
                    Some(thread_to_json(t))
                } else {
                    None
                }
            };
            if let Some(path) = &store {
                save_threads(path, &threads.lock().unwrap());
            }
            if let Some(s) = final_snap {
                let mut ev = Json::obj();
                ev.insert("type".into(), Json::from("turn-done"));
                ev.insert("threadId".into(), Json::from(tid.as_str()));
                ev.insert("thread".into(), s);
                emit("chat-event", Json::Obj(ev));
            }
        });

        Ok(snap)
    }

    fn emit_thread(&self, kind: &str, tid: &str, thread: Json) {
        let mut ev = Json::obj();
        ev.insert("type".into(), Json::from(kind));
        ev.insert("threadId".into(), Json::from(tid));
        ev.insert("thread".into(), thread);
        (self.emit)("chat-event", Json::Obj(ev));
    }
}

fn dispose_acp_session(sess_arc: Arc<Mutex<AcpSession>>, polite_cancel: bool) {
    let terminated_now = match sess_arc.try_lock() {
        Ok(mut s) => {
            if polite_cancel && !s.session_id.is_empty() {
                let mut p = Json::obj();
                p.insert("sessionId".into(), Json::from(s.session_id.as_str()));
                let _ = s.send_notification("session/cancel", Json::Obj(p));
            }
            s.terminate();
            true
        }
        Err(_) => false,
    };
    if !terminated_now {
        std::thread::spawn(move || {
            if let Ok(mut s) = sess_arc.lock() {
                s.terminate();
            }
        });
    }
}

/// Formats a deterministic RFC 4122 UUID (36 chars) for a chat thread ID so `manta`, `remora`,
/// and `reef` all accept `MANTA_TRACE_ID` as a strict UUID with zero external crates.
fn thread_trace_uuid(tid: &str) -> String {
    let mut h1: u64 = 0xcbf29ce484222325;
    let mut h2: u64 = 0x100000001b3u64.wrapping_mul(0x9e3779b97f4a7c15);
    for (i, &b) in tid.as_bytes().iter().enumerate() {
        h1 ^= b as u64;
        h1 = h1.wrapping_mul(0x100000001b3);
        h2 ^= (b as u64).wrapping_add(i as u64);
        h2 = h2.rotate_left(7).wrapping_mul(0x9e3779b185ebca87);
    }
    let mut bytes = [0u8; 16];
    bytes[..8].copy_from_slice(&h1.to_be_bytes());
    bytes[8..].copy_from_slice(&h2.to_be_bytes());
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    format!(
        "{:02x}{:02x}{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}-{:02x}{:02x}{:02x}{:02x}{:02x}{:02x}",
        bytes[0], bytes[1], bytes[2], bytes[3],
        bytes[4], bytes[5],
        bytes[6], bytes[7],
        bytes[8], bytes[9],
        bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
    )
}

/// What one line of `manta -p` output means for the chat view.
#[derive(Debug, PartialEq)]
enum OneshotLine {
    /// Part of the assistant's answer.
    Text(String),
    /// A tool call started, got more output, or finished: show/update its collapsed card.
    Tool,
    /// Tool output folded into the current card; nothing to show yet.
    Quiet,
}

/// Splits the plain-text output of `manta --backend codex -p …` into answer text and tool calls.
///
/// The CLI prints tool activity inline (`⚙ name args`, `  │ output…`, `  ✓ name (N lines)`).
/// Streaming that verbatim into the chat buried a five-line answer under screens of command
/// output; here it becomes collapsed tool cards, as the ACP backends already produce.
#[derive(Default)]
struct OneshotParser {
    seq: usize,
    current: Option<ChatToolCall>,
    /// The finished tool's summary lines (4-space indented) may still follow.
    after_finish: bool,
}

const ONESHOT_TOOL_OUTPUT_MAX: usize = 8000;

fn strip_ansi(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' && chars.peek() == Some(&'[') {
            chars.next();
            for d in chars.by_ref() {
                if d.is_ascii_alphabetic() {
                    break;
                }
            }
        } else {
            out.push(c);
        }
    }
    out
}

impl OneshotParser {
    fn append_output(&mut self, line: &str) {
        if let Some(tool) = self.current.as_mut() {
            let out = tool.output.get_or_insert_with(String::new);
            if out.len() < ONESHOT_TOOL_OUTPUT_MAX {
                out.push_str(line);
                out.push('\n');
            }
        }
    }

    fn feed(&mut self, raw: &str) -> OneshotLine {
        let line = strip_ansi(raw);
        if let Some(rest) = line.strip_prefix("⚙ ") {
            self.seq += 1;
            self.after_finish = false;
            let (name, args) = rest.split_once(' ').unwrap_or((rest, ""));
            self.current = Some(ChatToolCall {
                id: format!("oneshot-{}", self.seq),
                name: name.to_string(),
                status: "running".into(),
                args: Some(args.trim().to_string()).filter(|a| !a.is_empty()),
                output: None,
            });
            return OneshotLine::Tool;
        }
        if self.current.is_some() {
            if let Some(out) = line.strip_prefix("  │ ").or_else(|| line.strip_prefix("  │")) {
                self.append_output(out);
                return OneshotLine::Quiet;
            }
            let finished = if line.starts_with("  ✓ ") {
                Some("completed")
            } else if line.starts_with("  ✗ ") || line.starts_with("  ⊘ ") {
                Some("failed")
            } else {
                None
            };
            if let Some(status) = finished {
                if let Some(tool) = self.current.as_mut() {
                    tool.status = status.into();
                }
                self.after_finish = true;
                return OneshotLine::Tool;
            }
            if self.after_finish && line.starts_with("    ") {
                self.append_output(line.trim_start());
                return OneshotLine::Tool;
            }
            // Anything else ends the tool block.
            self.current = None;
            self.after_finish = false;
        }
        let text = line.strip_prefix("▸ ").unwrap_or(&line);
        OneshotLine::Text(format!("{text}\n"))
    }
}

fn run_codex_oneshot(
    mode: &str,
    cwd: &str,
    prompt: &str,
    tid: &str,
    active_oneshot: &Arc<Mutex<BTreeMap<String, Arc<Mutex<Child>>>>>,
    mut on_delta: impl FnMut(&str),
    mut on_tool_call: impl FnMut(ChatToolCall),
) -> Result<(), String> {
    let cmd = resolve_manta_bin();
    let args: Vec<String> = vec![
        "--backend".into(),
        "codex".into(),
        "--cwd".into(),
        cwd.into(),
        "-p".into(),
        prompt.into(),
        if mode == "plan" { "--plan" } else { "--auto" }.into(),
    ];
    let trace_id = thread_trace_uuid(tid);
    let mut command = Command::new(&cmd);
    command
        .args(&args)
        .current_dir(cwd)
        .env("MANTA_REMORA_CLIENT", "ide")
        .env("MANTA_TRACE_ID", &trace_id)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut command);

    let mut child = command.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            let name = Path::new(&cmd).file_name().and_then(|s| s.to_str()).unwrap_or(&cmd);
            format!(
                "CLI \"{name}\" was not found on PATH. Install Manta CLI (https://github.com/givememonkblanc/manta) or switch to Terminal."
            )
        } else {
            e.to_string()
        }
    })?;

    let stdout = child.stdout.take().ok_or("Missing stdout")?;
    let mut stderr = child.stderr.take();
    let child_arc = Arc::new(Mutex::new(child));
    active_oneshot
        .lock()
        .unwrap()
        .insert(tid.to_string(), Arc::clone(&child_arc));

    let reader = BufReader::new(stdout);
    let mut parser = OneshotParser::default();
    for line in reader.lines().map_while(Result::ok) {
        match parser.feed(&line) {
            OneshotLine::Text(text) => on_delta(&text),
            OneshotLine::Tool => {
                if let Some(tool) = parser.current.clone() {
                    on_tool_call(tool);
                }
            }
            OneshotLine::Quiet => {}
        }
    }
    let status = child_arc.lock().unwrap().wait().map_err(|e| e.to_string())?;
    if !status.success() {
        let mut err_s = String::new();
        if let Some(ref mut se) = stderr {
            let _ = se.read_to_string(&mut err_s);
        }
        return Err(if err_s.trim().is_empty() {
            format!("Agent exited with {status}")
        } else {
            err_s.trim().chars().take(400).collect()
        });
    }
    Ok(())
}

/// Coding-agent CLIs the chat talks to directly — no Manta wrapper in between — through their
/// own machine-readable output. (Antigravity and OpenCode speak ACP and use `AcpSession`.)
#[derive(Clone, Copy, Debug, PartialEq)]
enum DirectCli {
    /// `claude -p --output-format stream-json`
    Claude,
    /// `codex exec --json`
    Codex,
}

/// One thing a line of CLI output contributes to the chat.
#[derive(Debug, PartialEq)]
enum CliEvent {
    Text(String),
    Tool(ChatToolCall),
    /// The CLI's own conversation id, to resume on the next turn.
    Session(String),
    Failed(String),
}

fn json_text(v: &Json) -> String {
    match v {
        Json::Str(s) => s.clone(),
        // Claude tool results may be a list of `{type: "text", text}` blocks.
        Json::Arr(items) => items
            .iter()
            .filter_map(|i| i.get("text").and_then(Json::as_str))
            .collect::<Vec<_>>()
            .join("\n"),
        Json::Null => String::new(),
        other => other.stringify(),
    }
}

impl DirectCli {
    fn for_backend(backend: &str) -> Option<Self> {
        match backend {
            "claude" => Some(Self::Claude),
            "codex" => Some(Self::Codex),
            _ => None,
        }
    }

    fn program(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
        }
    }

    fn install_hint(self) -> &'static str {
        match self {
            Self::Claude => "Install Claude Code (npm i -g @anthropic-ai/claude-code) and sign in by running `claude` once",
            Self::Codex => "Install Codex CLI (npm i -g @openai/codex) and sign in with `codex login`",
        }
    }

    /// Arguments for one turn. The prompt is not among them: it goes to the CLI on stdin, so
    /// multi-line text and quotes survive Windows `.cmd` wrappers unchanged.
    fn args(self, mode: &str, session: Option<&str>) -> Vec<String> {
        let plan = mode == "plan";
        let mut args: Vec<String> = Vec::new();
        match self {
            Self::Claude => {
                args.extend(["-p", "--output-format", "stream-json", "--verbose", "--permission-mode"].map(String::from));
                // BUILD may edit files without asking; anything else that needs approval is
                // declined by the CLI because nobody is there to answer.
                args.push(if plan { "plan" } else { "acceptEdits" }.into());
                if let Some(id) = session {
                    args.extend(["--resume".to_string(), id.to_string()]);
                }
            }
            Self::Codex => {
                args.extend(["exec", "--json", "--skip-git-repo-check", "-s"].map(String::from));
                args.push(if plan { "read-only" } else { "workspace-write" }.into());
                if let Some(id) = session {
                    args.extend(["resume".to_string(), id.to_string()]);
                }
                // `-` = read the prompt from stdin.
                args.push("-".into());
            }
        }
        args
    }

    /// Translates one JSON line of the CLI's output.
    fn parse(self, ev: &Json) -> Vec<CliEvent> {
        let kind = ev.get("type").and_then(Json::as_str).unwrap_or("");
        let mut out = Vec::new();
        match self {
            Self::Claude => match kind {
                "system" => {
                    if let Some(id) = ev.get("session_id").and_then(Json::as_str) {
                        out.push(CliEvent::Session(id.to_string()));
                    }
                }
                "assistant" | "user" => {
                    let blocks = ev
                        .get("message")
                        .and_then(|m| m.get("content"))
                        .and_then(Json::as_arr)
                        .unwrap_or(&[]);
                    for b in blocks {
                        match b.get("type").and_then(Json::as_str).unwrap_or("") {
                            "text" if kind == "assistant" => {
                                if let Some(t) = b.get("text").and_then(Json::as_str).filter(|t| !t.is_empty()) {
                                    out.push(CliEvent::Text(format!("{t}\n\n")));
                                }
                            }
                            "tool_use" => out.push(CliEvent::Tool(ChatToolCall {
                                id: b.get("id").and_then(Json::as_str).unwrap_or("tool").to_string(),
                                name: b.get("name").and_then(Json::as_str).unwrap_or("tool").to_string(),
                                status: "running".into(),
                                args: b.get("input").map(Json::stringify).map(|a| truncate_chars(a, 2000)),
                                output: None,
                            })),
                            "tool_result" => {
                                let failed = b.get("is_error").and_then(Json::as_bool).unwrap_or(false);
                                out.push(CliEvent::Tool(ChatToolCall {
                                    id: b.get("tool_use_id").and_then(Json::as_str).unwrap_or("tool").to_string(),
                                    // "tool" keeps the name from the matching tool_use.
                                    name: "tool".into(),
                                    status: if failed { "failed" } else { "completed" }.into(),
                                    args: None,
                                    output: b.get("content").map(json_text).map(|o| truncate_chars(o, 8000)),
                                }));
                            }
                            _ => {}
                        }
                    }
                }
                "result" => {
                    if let Some(id) = ev.get("session_id").and_then(Json::as_str) {
                        out.push(CliEvent::Session(id.to_string()));
                    }
                    if ev.get("is_error").and_then(Json::as_bool).unwrap_or(false) {
                        let msg = ev.get("result").map(json_text).filter(|m| !m.is_empty());
                        out.push(CliEvent::Failed(msg.unwrap_or_else(|| "Claude Code reported an error".into())));
                    }
                }
                _ => {}
            },
            Self::Codex => match kind {
                "thread.started" => {
                    if let Some(id) = ev.get("thread_id").and_then(Json::as_str) {
                        out.push(CliEvent::Session(id.to_string()));
                    }
                }
                "item.started" | "item.updated" | "item.completed" => {
                    let Some(item) = ev.get("item") else { return out };
                    let item_type = item.get("type").and_then(Json::as_str).unwrap_or("");
                    let done = kind == "item.completed";
                    match item_type {
                        "agent_message" => {
                            if done {
                                if let Some(t) = item.get("text").and_then(Json::as_str).filter(|t| !t.is_empty()) {
                                    out.push(CliEvent::Text(format!("{t}\n\n")));
                                }
                            }
                        }
                        // The model's private reasoning is not part of the answer.
                        "reasoning" | "" => {}
                        _ => {
                            let failed = item.get("status").and_then(Json::as_str) == Some("failed")
                                || item.get("exit_code").and_then(Json::as_i64).is_some_and(|c| c != 0);
                            let args = item
                                .get("command")
                                .map(json_text)
                                .or_else(|| item.get("changes").map(Json::stringify))
                                .or_else(|| item.get("query").map(json_text))
                                .filter(|a| !a.is_empty());
                            let output = item
                                .get("aggregated_output")
                                .or_else(|| item.get("output"))
                                .map(json_text)
                                .filter(|o| !o.is_empty());
                            out.push(CliEvent::Tool(ChatToolCall {
                                id: item.get("id").and_then(Json::as_str).unwrap_or("item").to_string(),
                                name: item_type.to_string(),
                                status: if !done { "running" } else if failed { "failed" } else { "completed" }.into(),
                                args: args.map(|a| truncate_chars(a, 2000)),
                                output: output.map(|o| truncate_chars(o, 8000)),
                            }));
                        }
                    }
                }
                "turn.failed" | "error" => {
                    let msg = ev
                        .get("error")
                        .and_then(|e| e.get("message"))
                        .or_else(|| ev.get("message"))
                        .map(json_text)
                        .filter(|m| !m.is_empty());
                    out.push(CliEvent::Failed(msg.unwrap_or_else(|| "Codex reported an error".into())));
                }
                _ => {}
            },
        }
        out
    }
}

/// Runs one chat turn by starting the agent's own CLI, feeding it the prompt on stdin and
/// reading its JSON event stream.
#[allow(clippy::too_many_arguments)]
fn run_direct_cli_turn(
    cli: DirectCli,
    mode: &str,
    cwd: &str,
    prompt: &str,
    tid: &str,
    active_oneshot: &Arc<Mutex<BTreeMap<String, Arc<Mutex<Child>>>>>,
    cli_sessions: &Arc<Mutex<BTreeMap<String, String>>>,
    mut on_delta: impl FnMut(&str),
    mut on_tool_call: impl FnMut(ChatToolCall),
) -> Result<(), String> {
    let session = cli_sessions.lock().unwrap().get(tid).cloned();
    let program = crate::terminal::resolve_cli_path(cli.program());
    let mut command = Command::new(&program);
    command
        .args(cli.args(mode, session.as_deref()))
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut command);

    let mut child = command.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            format!("\"{}\" was not found on PATH. {}.", cli.program(), cli.install_hint())
        } else {
            format!("Could not start {}: {e}", cli.program())
        }
    })?;

    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(prompt.as_bytes());
        // Dropping stdin closes it, which is what tells the CLI the prompt is complete.
    }
    let stdout = child.stdout.take().ok_or("Missing stdout")?;
    // Drain stderr on its own thread so a chatty CLI cannot block on a full pipe.
    let stderr_tail = Arc::new(Mutex::new(String::new()));
    if let Some(mut se) = child.stderr.take() {
        let tail = Arc::clone(&stderr_tail);
        std::thread::spawn(move || {
            let mut buf = String::new();
            let _ = se.read_to_string(&mut buf);
            *tail.lock().unwrap() = buf;
        });
    }
    let child_arc = Arc::new(Mutex::new(child));
    active_oneshot.lock().unwrap().insert(tid.to_string(), Arc::clone(&child_arc));

    let mut failure: Option<String> = None;
    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
        let Ok(ev) = Json::parse(line.trim()) else { continue };
        for out in cli.parse(&ev) {
            match out {
                CliEvent::Text(t) => on_delta(&t),
                CliEvent::Tool(tc) => on_tool_call(tc),
                CliEvent::Session(id) => {
                    cli_sessions.lock().unwrap().insert(tid.to_string(), id);
                }
                CliEvent::Failed(msg) => failure = Some(msg),
            }
        }
    }
    let status = child_arc.lock().unwrap().wait().map_err(|e| e.to_string())?;
    if let Some(msg) = failure {
        return Err(msg);
    }
    if !status.success() {
        // Give the reader thread a moment to finish collecting stderr.
        std::thread::sleep(std::time::Duration::from_millis(50));
        let err = stderr_tail.lock().unwrap().trim().to_string();
        return Err(if err.is_empty() {
            format!("{} exited with {status}", cli.program())
        } else {
            err.chars().rev().take(600).collect::<Vec<_>>().into_iter().rev().collect()
        });
    }
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn run_persistent_acp_turn(
    backend: &str,
    mode: &str,
    cwd: &str,
    prompt: &str,
    tid: &str,
    acp_sessions: &Arc<Mutex<BTreeMap<String, Arc<Mutex<AcpSession>>>>>,
    acp_override: Option<&(String, Vec<String>)>,
    on_delta: impl FnMut(&str),
    on_tool_call: impl FnMut(ChatToolCall),
) -> Result<(), String> {
    // Reuse an existing live session for this thread so multi-turn memory is preserved.
    let existing = acp_sessions.lock().unwrap().get(tid).cloned();
    let sess_arc = match existing {
        Some(arc) if arc.lock().unwrap().is_alive() => arc,
        _ => {
            let (cmd, args): (String, Vec<String>) = if let Some((c, a)) = acp_override {
                (c.clone(), a.clone())
            } else if backend == "manta-agy" || backend == "agy" {
                (crate::terminal::resolve_cli_path("agy"), vec!["acp".into()])
            } else if backend == "opencode" {
                (crate::terminal::resolve_cli_path("opencode"), vec!["acp".into()])
            } else {
                (
                    resolve_manta_bin(),
                    vec!["--backend".into(), "native".into(), "acp".into()],
                )
            };
            let trace_id = thread_trace_uuid(tid);
            let fresh = Arc::new(Mutex::new(AcpSession::spawn(&cmd, &args, cwd, &trace_id)?));
            acp_sessions
                .lock()
                .unwrap()
                .insert(tid.to_string(), Arc::clone(&fresh));
            fresh
        }
    };

    let res = {
        let mut sess = sess_arc.lock().unwrap();
        sess.prompt(mode, prompt, on_delta, on_tool_call)
    };
    if res.is_err() || !sess_arc.lock().unwrap().is_alive() {
        // Evict broken/dead sessions so the next turn starts cleanly.
        acp_sessions.lock().unwrap().remove(tid);
    }
    res
}

fn tool_call_to_json(tc: &ChatToolCall) -> Json {
    let mut m = Json::obj();
    m.insert("id".into(), Json::from(tc.id.as_str()));
    m.insert("name".into(), Json::from(tc.name.as_str()));
    m.insert("status".into(), Json::from(tc.status.as_str()));
    if let Some(ref a) = tc.args {
        m.insert("args".into(), Json::from(a.as_str()));
    }
    if let Some(ref o) = tc.output {
        m.insert("output".into(), Json::from(o.as_str()));
    }
    Json::Obj(m)
}

fn thread_to_json(t: &ChatThread) -> Json {
    let mut m = Json::obj();
    m.insert("id".into(), Json::from(t.id.as_str()));
    m.insert("worktreePath".into(), Json::from(t.worktree_path.as_str()));
    m.insert("title".into(), Json::from(t.title.as_str()));
    m.insert("backend".into(), Json::from(t.backend.as_str()));
    m.insert("mode".into(), Json::from(t.mode.as_str()));
    m.insert("busy".into(), Json::from(t.busy));
    m.insert("createdAt".into(), Json::from(t.created_at));
    if t.restored {
        m.insert("restored".into(), Json::from(true));
    }
    let msgs: Vec<Json> = t
        .messages
        .iter()
        .map(|msg| {
            let mut mm = Json::obj();
            mm.insert("id".into(), Json::from(msg.id.as_str()));
            mm.insert("role".into(), Json::from(msg.role.as_str()));
            mm.insert("content".into(), Json::from(msg.content.as_str()));
            mm.insert("createdAt".into(), Json::from(msg.created_at));
            mm.insert("streaming".into(), Json::from(msg.streaming));
            if !msg.tool_calls.is_empty() {
                mm.insert(
                    "toolCalls".into(),
                    Json::Arr(msg.tool_calls.iter().map(tool_call_to_json).collect()),
                );
            }
            if let Some(ref e) = msg.error {
                mm.insert("error".into(), Json::from(e.as_str()));
            }
            Json::Obj(mm)
        })
        .collect();
    m.insert("messages".into(), Json::Arr(msgs));
    Json::Obj(m)
}

fn save_threads(path: &Path, threads: &BTreeMap<String, ChatThread>) {
    // Newest threads win when over the cap; each thread keeps its latest messages.
    let mut all: Vec<&ChatThread> = threads.values().collect();
    all.sort_by_key(|t| std::cmp::Reverse(t.created_at));
    let items: Vec<Json> = all
        .into_iter()
        .take(MAX_SAVED_THREADS)
        .map(|t| {
            let mut copy = t.clone();
            let skip = copy.messages.len().saturating_sub(MAX_SAVED_MESSAGES);
            copy.messages.drain(..skip);
            thread_to_json(&copy)
        })
        .collect();
    let mut root = Json::obj();
    root.insert("version".into(), Json::from(1i64));
    root.insert("threads".into(), Json::Arr(items));
    // Write-then-rename so a crash mid-write cannot leave a truncated history file.
    let tmp = path.with_extension("json.tmp");
    if write_private_file(&tmp, &Json::Obj(root).stringify()).is_ok() {
        let _ = std::fs::rename(&tmp, path);
    }
}

/// Reads saved history. Threads whose worktree is gone are dropped; a turn that was in flight when
/// the app stopped is closed off with an explanation instead of streaming forever.
fn load_threads(path: &Path) -> BTreeMap<String, ChatThread> {
    let mut out = BTreeMap::new();
    let Ok(raw) = std::fs::read_to_string(path) else { return out };
    let Ok(root) = Json::parse(&raw) else { return out };
    let Some(items) = root.get("threads").and_then(Json::as_arr) else { return out };
    for item in items {
        let str_of = |k: &str| item.get(k).and_then(Json::as_str).unwrap_or("").to_string();
        let (id, wt) = (str_of("id"), str_of("worktreePath"));
        if id.is_empty() || !Path::new(&wt).is_dir() {
            continue;
        }
        let messages = item
            .get("messages")
            .and_then(Json::as_arr)
            .unwrap_or(&[])
            .iter()
            .map(|m| {
                let g = |k: &str| m.get(k).and_then(Json::as_str).unwrap_or("").to_string();
                let interrupted = m.get("streaming").and_then(Json::as_bool).unwrap_or(false);
                let mut content = g("content");
                let error = m.get("error").and_then(Json::as_str).map(str::to_string);
                if interrupted {
                    // A note in the text, not `error`: the UI treats `error` as a login problem.
                    if !content.is_empty() {
                        content.push_str("\n\n");
                    }
                    content.push_str("*Interrupted — the app was closed while this reply was being written.*");
                }
                let tool_calls = m
                    .get("toolCalls")
                    .and_then(Json::as_arr)
                    .unwrap_or(&[])
                    .iter()
                    .map(|tc| ChatToolCall {
                        id: tc.get("id").and_then(Json::as_str).unwrap_or("").to_string(),
                        name: tc.get("name").and_then(Json::as_str).unwrap_or("tool").to_string(),
                        status: tc.get("status").and_then(Json::as_str).unwrap_or("completed").to_string(),
                        args: tc.get("args").and_then(Json::as_str).map(str::to_string),
                        output: tc.get("output").and_then(Json::as_str).map(str::to_string),
                    })
                    .collect();
                ChatMessage {
                    id: g("id"),
                    role: g("role"),
                    content,
                    created_at: m.get("createdAt").and_then(Json::as_i64).unwrap_or(0) as u64,
                    streaming: false,
                    tool_calls,
                    error,
                }
            })
            .collect();
        let or = |v: String, d: &str| if v.is_empty() { d.to_string() } else { v };
        out.insert(
            id.clone(),
            ChatThread {
                id,
                worktree_path: wt,
                title: or(str_of("title"), "Chat"),
                backend: or(str_of("backend"), "manta-native"),
                mode: or(str_of("mode"), "build"),
                busy: false,
                created_at: item.get("createdAt").and_then(Json::as_i64).unwrap_or(0) as u64,
                messages,
                restored: true,
            },
        );
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sink() -> EventSink {
        Arc::new(|_, _| {})
    }

    #[test]
    fn history_survives_a_restart_and_ids_do_not_collide() {
        let dir = std::env::temp_dir().join(format!("manta-chat-store-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let wt = dir.join("wt");
        std::fs::create_dir_all(&wt).unwrap();
        let wt_s = wt.to_string_lossy().to_string();
        let file = dir.join("chat.json");

        let first = ChatManager::new(sink(), Some(file.clone()));
        let created = first.create(&wt_s, "manta-native", "plan");
        let old_id = created.get("id").and_then(Json::as_str).unwrap().to_string();
        {
            let mut g = first.threads.lock().unwrap();
            let t = g.get_mut(&old_id).unwrap();
            t.title = "Fix the bug".into();
            t.messages.push(ChatMessage { id: "msg_000007".into(), role: "user".into(), content: "hi".into(), created_at: 1, streaming: false, tool_calls: Vec::new(), error: None });
            t.messages.push(ChatMessage { id: "msg_000008".into(), role: "assistant".into(), content: "half".into(), created_at: 2, streaming: true, tool_calls: Vec::new(), error: None });
        }
        first.persist();
        drop(first);

        let second = ChatManager::new(sink(), Some(file.clone()));
        let list = second.list(Some(&wt_s));
        let threads = list.as_arr().unwrap();
        assert_eq!(threads.len(), 1);
        let t = &threads[0];
        assert_eq!(t.get("title").and_then(Json::as_str), Some("Fix the bug"));
        assert_eq!(t.get("mode").and_then(Json::as_str), Some("plan"));
        assert_eq!(t.get("restored").and_then(Json::as_bool), Some(true));
        assert_eq!(t.get("busy").and_then(Json::as_bool), Some(false));
        let msgs = t.get("messages").and_then(Json::as_arr).unwrap();
        assert_eq!(msgs[0].get("content").and_then(Json::as_str), Some("hi"));
        // The reply that was streaming when the app stopped is closed off, not left "streaming".
        assert_eq!(msgs[1].get("streaming").and_then(Json::as_bool), Some(false));
        assert!(msgs[1].get("content").and_then(Json::as_str).unwrap().contains("Interrupted"));
        assert!(msgs[1].get("error").is_none(), "an interrupt is not a login error");

        // New threads and messages continue after the saved ids.
        let fresh = second.create(&wt_s, "manta-native", "build");
        assert_ne!(fresh.get("id").and_then(Json::as_str), Some(old_id.as_str()));
        assert!(second.next_id("msg").as_str() > "msg_000008");

        // A thread whose worktree no longer exists is dropped; deleting persists.
        std::fs::remove_dir_all(&wt).unwrap();
        let third = ChatManager::new(sink(), Some(file.clone()));
        assert_eq!(third.list(None).as_arr().unwrap().len(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn delete_emits_thread_deleted_event() {
        let seen = Arc::new(Mutex::new(Vec::<String>::new()));
        let seen_ref = Arc::clone(&seen);
        let emit: EventSink = Arc::new(move |ev, payload| {
            if ev == "chat-event" {
                if let Some(kind) = payload.get("type").and_then(Json::as_str) {
                    seen_ref.lock().unwrap().push(kind.to_string());
                }
            }
        });
        let mgr = ChatManager::new(emit, None);
        let created = mgr.create("/tmp", "manta-native", "build");
        let id = created.get("id").and_then(Json::as_str).unwrap().to_string();
        mgr.delete(&id);
        assert!(seen.lock().unwrap().iter().any(|k| k == "thread-deleted"));
    }

    #[test]
    fn corrupt_or_missing_history_file_is_ignored() {
        let dir = std::env::temp_dir().join(format!("manta-chat-bad-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("chat.json");
        assert_eq!(ChatManager::new(sink(), Some(file.clone())).list(None).as_arr().unwrap().len(), 0);
        std::fs::write(&file, "{ not json").unwrap();
        assert_eq!(ChatManager::new(sink(), Some(file)).list(None).as_arr().unwrap().len(), 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Spawns a tiny mock ACP server and proves two consecutive turns reuse the SAME child process
    /// and sessionId (multi-turn memory) while streaming and persisting `tool_call` updates.
    #[cfg(unix)]
    #[test]
    fn persistent_acp_reuses_session_and_streams_tool_calls() {
        let dir = std::env::temp_dir().join(format!("manta-acp-persist-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let script = dir.join("mock_acp.py");
        std::fs::write(
            &script,
            r#"import json, os, sys
turn = 0
pid = os.getpid()
for line in sys.stdin:
    line = line.strip()
    if not line: continue
    msg = json.loads(line)
    mid = msg.get("id")
    meth = msg.get("method")
    if meth == "initialize":
        print(json.dumps({"jsonrpc":"2.0","id":mid,"result":{"protocolVersion":1}}), flush=True)
    elif meth == "session/new":
        print(json.dumps({"jsonrpc":"2.0","id":mid,"result":{"sessionId":f"sess-{pid}"}}), flush=True)
    elif meth == "session/prompt":
        turn += 1
        sid = msg["params"]["sessionId"]
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{"update":{"sessionUpdate":"tool_call","toolCallId":"tc1","title":"read_file","status":"in_progress","rawInput":{"path":"a.txt"}}}}), flush=True)
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{"update":{"sessionUpdate":"tool_call_update","toolCallId":"tc1","title":"read_file","status":"completed","rawOutput":"ok"}}}), flush=True)
        print(json.dumps({"jsonrpc":"2.0","method":"session/update","params":{"update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":f"turn={turn} sid={sid}"}}}}), flush=True)
        print(json.dumps({"jsonrpc":"2.0","id":mid,"result":{"stopReason":"end_turn"}}), flush=True)
"#,
        )
        .unwrap();

        let tool_events = Arc::new(Mutex::new(Vec::<String>::new()));
        let tool_ref = Arc::clone(&tool_events);
        let emit: EventSink = Arc::new(move |ev, payload| {
            if ev == "chat-event" && payload.get("type").and_then(Json::as_str) == Some("tool-call") {
                if let Some(st) = payload.get("toolCall").and_then(|t| t.get("status")).and_then(Json::as_str) {
                    tool_ref.lock().unwrap().push(st.to_string());
                }
            }
        });

        let mut mgr = ChatManager::new(emit, Some(dir.join("chat.json")));
        mgr.acp_override = Some(("python3".into(), vec![script.to_string_lossy().to_string()]));
        let created = mgr.create(&dir.to_string_lossy(), "manta-native", "build");
        let tid = created.get("id").and_then(Json::as_str).unwrap().to_string();

        let wait_idle = |m: &ChatManager| {
            for _ in 0..200 {
                let list = m.list(None);
                let busy = list.as_arr().unwrap()[0].get("busy").and_then(Json::as_bool).unwrap_or(true);
                if !busy {
                    return;
                }
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            panic!("chat turn timed out");
        };

        mgr.send(&tid, "first").unwrap();
        wait_idle(&mgr);
        mgr.send(&tid, "second").unwrap();
        wait_idle(&mgr);

        let list = mgr.list(None);
        let msgs = list.as_arr().unwrap()[0].get("messages").and_then(Json::as_arr).unwrap();
        let reply1 = msgs[1].get("content").and_then(Json::as_str).unwrap();
        let reply2 = msgs[3].get("content").and_then(Json::as_str).unwrap();
        assert!(reply1.starts_with("turn=1 sid=sess-"), "reply1={reply1}");
        assert!(reply2.starts_with("turn=2 sid=sess-"), "reply2={reply2}");
        // Exact same sessionId proves the same persistent ACP process handled both turns!
        assert_eq!(reply1.split("sid=").nth(1), reply2.split("sid=").nth(1));

        let tcs = msgs[1].get("toolCalls").and_then(Json::as_arr).unwrap();
        assert_eq!(tcs.len(), 1);
        assert_eq!(tcs[0].get("name").and_then(Json::as_str), Some("read_file"));
        assert_eq!(tcs[0].get("status").and_then(Json::as_str), Some("completed"));
        assert_eq!(tcs[0].get("output").and_then(Json::as_str), Some("ok"));
        assert!(tool_events.lock().unwrap().contains(&"running".to_string()));
        assert!(tool_events.lock().unwrap().contains(&"completed".to_string()));

        mgr.close_all();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn oneshot_output_becomes_answer_text_and_collapsed_tool_cards() {
        let transcript = [
            "",
            "▸ I'll list the tags first.",
            "⚙ shell rg -o '<[a-z]+' index.html",
            "  │ <html",
            "  │ <head",
            "  │ <body",
            "  ✓ shell (3 lines, 120ms)",
            "",
            "▸ The page has three top-level tags.",
            "    indented text in the answer stays text",
            "⚙ read_file app.py",
            "  ✗ read_file (1 lines, 3ms)",
            "    No such file",
            "\u{1b}[2mDone.\u{1b}[0m",
        ];
        let mut parser = OneshotParser::default();
        let mut text = String::new();
        let mut tools: Vec<ChatToolCall> = Vec::new();
        for line in transcript {
            match parser.feed(line) {
                OneshotLine::Text(t) => text.push_str(&t),
                OneshotLine::Tool => {
                    let tool = parser.current.clone().unwrap();
                    match tools.iter_mut().find(|t| t.id == tool.id) {
                        Some(existing) => *existing = tool,
                        None => tools.push(tool),
                    }
                }
                OneshotLine::Quiet => {}
            }
        }
        assert!(text.contains("I'll list the tags first."));
        assert!(text.contains("The page has three top-level tags."));
        assert!(text.contains("indented text in the answer stays text"));
        assert!(text.contains("Done.") && !text.contains('\u{1b}'));
        assert!(!text.contains("<html") && !text.contains("⚙") && !text.contains("No such file"));

        assert_eq!(tools.len(), 2);
        assert_eq!(tools[0].name, "shell");
        assert_eq!(tools[0].status, "completed");
        assert_eq!(tools[0].args.as_deref(), Some("rg -o '<[a-z]+' index.html"));
        assert_eq!(tools[0].output.as_deref(), Some("<html\n<head\n<body\n"));
        assert_eq!(tools[1].status, "failed");
        assert_eq!(tools[1].output.as_deref(), Some("No such file\n"));
    }

    fn parse_all(cli: DirectCli, lines: &[&str]) -> Vec<CliEvent> {
        lines.iter().flat_map(|l| cli.parse(&Json::parse(l).unwrap())).collect()
    }

    /// Lines captured from `claude -p --output-format stream-json --verbose` (2.1.x), shortened.
    #[test]
    fn claude_stream_json_becomes_text_tool_cards_and_a_session_id() {
        let events = parse_all(
            DirectCli::Claude,
            &[
                r#"{"type":"system","subtype":"init","cwd":"/w","session_id":"8681085e","tools":["Bash"]}"#,
                r#"{"type":"assistant","message":{"content":[{"type":"tool_use","id":"toolu_01","name":"Bash","input":{"command":"ls"}}]}}"#,
                r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed"}}"#,
                r#"{"type":"user","message":{"content":[{"tool_use_id":"toolu_01","type":"tool_result","content":"a.txt","is_error":false}]}}"#,
                r#"{"type":"assistant","message":{"content":[{"type":"text","text":"OK"}]}}"#,
                r#"{"type":"result","subtype":"success","is_error":false,"result":"OK","session_id":"8681085e"}"#,
            ],
        );
        assert_eq!(events[0], CliEvent::Session("8681085e".into()));
        let CliEvent::Tool(started) = &events[1] else { panic!("tool start: {events:?}") };
        assert_eq!((started.name.as_str(), started.status.as_str()), ("Bash", "running"));
        assert!(started.args.as_deref().unwrap().contains("ls"));
        let CliEvent::Tool(finished) = &events[2] else { panic!("tool result: {events:?}") };
        assert_eq!((finished.id.as_str(), finished.status.as_str()), ("toolu_01", "completed"));
        assert_eq!(finished.output.as_deref(), Some("a.txt"));
        assert_eq!(events[3], CliEvent::Text("OK\n\n".into()));
        assert_eq!(events[4], CliEvent::Session("8681085e".into()));
        assert_eq!(events.len(), 5, "the final `result` repeats the text and must not duplicate it");

        // The tool result merges into the card opened by tool_use and keeps its name.
        let mut cards = Vec::new();
        merge_tool_call(&mut cards, started.clone());
        let merged = merge_tool_call(&mut cards, finished.clone());
        assert_eq!((merged.name.as_str(), merged.status.as_str(), cards.len()), ("Bash", "completed", 1));

        let failed = parse_all(
            DirectCli::Claude,
            &[r#"{"type":"result","subtype":"error_during_execution","is_error":true,"result":"Not logged in","session_id":"s"}"#],
        );
        assert_eq!(failed[1], CliEvent::Failed("Not logged in".into()));
    }

    /// Lines captured from `codex exec --json` (0.177), plus a command item.
    #[test]
    fn codex_exec_json_becomes_text_tool_cards_and_a_session_id() {
        let events = parse_all(
            DirectCli::Codex,
            &[
                r#"{"type":"thread.started","thread_id":"01a2bce1"}"#,
                r#"{"type":"turn.started"}"#,
                r#"{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"I'll run `ls` now.","phase":"commentary"}}"#,
                r#"{"type":"item.started","item":{"id":"item_1","type":"command_execution","command":"ls","aggregated_output":"","status":"in_progress"}}"#,
                r#"{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"ls","aggregated_output":"a.txt\n","exit_code":0,"status":"completed"}}"#,
                r#"{"type":"item.completed","item":{"id":"item_2","type":"reasoning","text":"thinking"}}"#,
                r#"{"type":"item.completed","item":{"id":"item_3","type":"agent_message","text":"OK","phase":"final_answer"}}"#,
                r#"{"type":"turn.completed","usage":{"input_tokens":1}}"#,
            ],
        );
        assert_eq!(events[0], CliEvent::Session("01a2bce1".into()));
        assert_eq!(events[1], CliEvent::Text("I'll run `ls` now.\n\n".into()));
        let CliEvent::Tool(started) = &events[2] else { panic!("{events:?}") };
        assert_eq!((started.name.as_str(), started.status.as_str()), ("command_execution", "running"));
        let CliEvent::Tool(done) = &events[3] else { panic!("{events:?}") };
        assert_eq!((done.status.as_str(), done.args.as_deref(), done.output.as_deref()), ("completed", Some("ls"), Some("a.txt\n")));
        assert_eq!(events[4], CliEvent::Text("OK\n\n".into()));
        assert_eq!(events.len(), 5, "reasoning and bookkeeping events are not shown");

        let failed = parse_all(
            DirectCli::Codex,
            &[
                r#"{"type":"item.completed","item":{"id":"i","type":"command_execution","command":"false","exit_code":1,"status":"completed"}}"#,
                r#"{"type":"turn.failed","error":{"message":"usage limit reached"}}"#,
            ],
        );
        let CliEvent::Tool(tc) = &failed[0] else { panic!() };
        assert_eq!(tc.status, "failed");
        assert_eq!(failed[1], CliEvent::Failed("usage limit reached".into()));
    }

    #[test]
    fn direct_cli_arguments_follow_mode_and_resume_without_carrying_the_prompt() {
        assert_eq!(DirectCli::for_backend("claude"), Some(DirectCli::Claude));
        assert_eq!(DirectCli::for_backend("codex"), Some(DirectCli::Codex));
        assert_eq!(DirectCli::for_backend("manta-codex"), None);

        let plan = DirectCli::Claude.args("plan", None).join(" ");
        assert_eq!(plan, "-p --output-format stream-json --verbose --permission-mode plan");
        let build = DirectCli::Claude.args("build", Some("sid-1")).join(" ");
        assert!(build.ends_with("--permission-mode acceptEdits --resume sid-1"), "{build}");

        assert_eq!(DirectCli::Codex.args("plan", None).join(" "), "exec --json --skip-git-repo-check -s read-only -");
        assert_eq!(
            DirectCli::Codex.args("build", Some("t-9")).join(" "),
            "exec --json --skip-git-repo-check -s workspace-write resume t-9 -"
        );
    }

    #[test]
    fn thread_trace_uuid_is_strict_rfc4122_36_char_uuid() {
        let u1 = thread_trace_uuid("chat_000001");
        let u2 = thread_trace_uuid("chat_000001");
        let u3 = thread_trace_uuid("chat_000002");
        assert_eq!(u1, u2);
        assert_ne!(u1, u3);
        assert_eq!(u1.len(), 36);
        let parts: Vec<&str> = u1.split('-').collect();
        assert_eq!(parts.len(), 5);
        assert_eq!(
            parts.iter().map(|p| p.len()).collect::<Vec<_>>(),
            vec![8, 4, 4, 4, 12]
        );
        assert!(parts[2].starts_with('4'));
        assert!(matches!(parts[3].chars().next(), Some('8' | '9' | 'a' | 'b')));
        assert!(u1.bytes().all(|b| b == b'-' || b.is_ascii_hexdigit()));
    }
}
