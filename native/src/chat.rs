//! Native Rust ACP JSON-RPC 2.0 streaming chat manager for `manta --backend native acp`.

use std::collections::BTreeMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::json::Json;
use crate::pty::{resolve_manta_bin, EventSink};
use crate::security::{hide_console_window, write_private_file};

/// Bounds on what is written to disk: chat history must not grow without limit.
const MAX_SAVED_THREADS: usize = 50;
const MAX_SAVED_MESSAGES: usize = 500;

#[derive(Clone)]
struct ChatMessage {
    id: String,
    role: String,
    content: String,
    created_at: u64,
    streaming: bool,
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

pub struct ChatManager {
    threads: Arc<Mutex<BTreeMap<String, ChatThread>>>,
    active_procs: Arc<Mutex<BTreeMap<String, Arc<Mutex<Child>>>>>,
    seq: Arc<Mutex<u64>>,
    emit: EventSink,
    store: Option<PathBuf>,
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
            active_procs: Arc::new(Mutex::new(BTreeMap::new())),
            seq: Arc::new(Mutex::new(next)),
            emit,
            store,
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
        self.cancel(thread_id);
        self.threads.lock().unwrap().remove(thread_id);
        self.persist();
        let mut ev = Json::obj();
        ev.insert("type".into(), Json::from("thread-deleted"));
        ev.insert("threadId".into(), Json::from(thread_id));
        (self.emit)("chat-event", Json::Obj(ev));
    }

    pub fn cancel(&self, thread_id: &str) {
        if let Some(child) = self.active_procs.lock().unwrap().remove(thread_id) {
            let _ = child.lock().unwrap().kill();
        }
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
                error: None,
            });
            t.messages.push(ChatMessage {
                id: ai_id.clone(),
                role: "assistant".into(),
                content: String::new(),
                created_at: Self::now_ms(),
                streaming: true,
                error: None,
            });
            t.busy = true;
            (t.worktree_path.clone(), t.backend.clone(), t.mode.clone(), thread_to_json(t))
        };
        self.persist(); // the prompt is saved right away, so a crash mid-turn does not lose it
        self.emit_thread("thread-updated", thread_id, snap.clone());

        let threads = Arc::clone(&self.threads);
        let store = self.store.clone();
        let active_procs = Arc::clone(&self.active_procs);
        let emit = Arc::clone(&self.emit);
        let tid = thread_id.to_string();
        let prompt = if mode == "plan" {
            format!("[PLAN MODE — read-only analysis, do not edit files]\n{clean}")
        } else {
            clean.to_string()
        };

        std::thread::spawn(move || {
            let res = run_acp_turn(
                &backend,
                &mode,
                &worktree,
                &prompt,
                &tid,
                &active_procs,
                |delta| {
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
                },
            );
            active_procs.lock().unwrap().remove(&tid);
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

fn run_acp_turn(
    backend: &str,
    mode: &str,
    cwd: &str,
    prompt: &str,
    tid: &str,
    active_procs: &Arc<Mutex<BTreeMap<String, Arc<Mutex<Child>>>>>,
    mut on_delta: impl FnMut(&str),
) -> Result<(), String> {
    let (cmd, args): (String, Vec<String>) = match backend {
        "manta-agy" => ("agy".into(), vec!["acp".into()]),
        "manta-codex" => (
            resolve_manta_bin(),
            vec![
                "--backend".into(),
                "codex".into(),
                "--cwd".into(),
                cwd.into(),
                "-p".into(),
                prompt.into(),
                if mode == "plan" { "--plan" } else { "--auto" }.into(),
            ],
        ),
        _ => (resolve_manta_bin(), vec!["--backend".into(), "native".into(), "acp".into()]),
    };

    let mut command = Command::new(&cmd);
    command
        .args(&args)
        .current_dir(cwd)
        .env("MANTA_REMORA_CLIENT", "ide")
        .stdin(Stdio::piped())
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

    let mut stdin = child.stdin.take();
    let stdout = child.stdout.take().ok_or("Missing stdout")?;
    let mut stderr = child.stderr.take();
    let child_arc = Arc::new(Mutex::new(child));
    active_procs.lock().unwrap().insert(tid.to_string(), Arc::clone(&child_arc));

    if backend == "manta-codex" {
        drop(stdin);
        let reader = BufReader::new(stdout);
        for line in reader.lines().map_while(Result::ok) {
            on_delta(&format!("{line}\n"));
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
        return Ok(());
    }

    // Standard ACP stdio JSON-RPC 2.0 handshake: initialize -> session/new -> session/prompt
    let mut w = stdin.take().ok_or("Missing stdin")?;
    let send_rpc = |w: &mut std::process::ChildStdin, id: i64, method: &str, params: Json| -> Result<(), String> {
        let mut msg = Json::obj();
        msg.insert("jsonrpc".into(), Json::from("2.0"));
        msg.insert("id".into(), Json::from(id));
        msg.insert("method".into(), Json::from(method));
        msg.insert("params".into(), params);
        writeln!(w, "{}", Json::Obj(msg).stringify()).map_err(|e| e.to_string())?;
        w.flush().map_err(|e| e.to_string())
    };

    let mut init_p = Json::obj();
    init_p.insert("protocolVersion".into(), Json::from(1i64));
    send_rpc(&mut w, 1, "initialize", Json::Obj(init_p))?;

    let mut reader = BufReader::new(stdout);
    let mut prompt_sent = false;
    let mut line = String::new();

    while reader.read_line(&mut line).unwrap_or(0) > 0 {
        let trimmed = line.trim().to_string();
        line.clear();
        let Ok(msg) = Json::parse(&trimmed) else { continue };
        let id = msg.get("id").and_then(Json::as_i64);
        let method = msg.get("method").and_then(Json::as_str);

        if id == Some(1) && msg.get("result").is_some() {
            let mut p = Json::obj();
            p.insert("cwd".into(), Json::from(cwd));
            p.insert("mcpServers".into(), Json::Arr(Vec::new()));
            send_rpc(&mut w, 2, "session/new", Json::Obj(p))?;
        } else if id == Some(2) {
            if let Some(err) = msg.get("error").and_then(|e| e.get("message")).and_then(Json::as_str) {
                return Err(err.to_string());
            }
            let session_id = msg
                .get("result")
                .and_then(|r| r.get("sessionId"))
                .and_then(Json::as_str)
                .unwrap_or("");
            let mut block = Json::obj();
            block.insert("type".into(), Json::from("text"));
            block.insert("text".into(), Json::from(prompt));
            let mut p = Json::obj();
            p.insert("sessionId".into(), Json::from(session_id));
            p.insert("prompt".into(), Json::Arr(vec![Json::Obj(block)]));
            send_rpc(&mut w, 3, "session/prompt", Json::Obj(p))?;
            prompt_sent = true;
        } else if id == Some(3) {
            if let Some(err) = msg.get("error").and_then(|e| e.get("message")).and_then(Json::as_str) {
                return Err(err.to_string());
            }
            break;
        } else if method == Some("session/update") {
            if let Some(upd) = msg.get("params").and_then(|p| p.get("update")) {
                if let Some(t) = upd.get("content").and_then(|c| c.get("text")).and_then(Json::as_str) {
                    on_delta(t);
                }
            }
        } else if method == Some("session/request_permission") {
            if let Some(req_id) = msg.get("id") {
                let allow = mode == "build";
                let outcome = if allow {
                    let opt_id = msg
                        .get("params")
                        .and_then(|p| p.get("options"))
                        .and_then(Json::as_arr)
                        .and_then(|a| a.first())
                        .and_then(|o| o.get("optionId"))
                        .and_then(Json::as_str)
                        .unwrap_or("allow_once");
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
                reply.insert("id".into(), req_id.clone());
                reply.insert("result".into(), Json::Obj(res_obj));
                let _ = writeln!(w, "{}", Json::Obj(reply).stringify());
                let _ = w.flush();
            }
        }
    }

    drop(w);
    let _ = child_arc.lock().unwrap().kill();
    let _ = child_arc.lock().unwrap().wait();
    if !prompt_sent {
        let mut err_s = String::new();
        if let Some(ref mut se) = stderr {
            let _ = se.read_to_string(&mut err_s);
        }
        return Err(if err_s.trim().is_empty() {
            "ACP agent exited before starting session".to_string()
        } else {
            err_s.trim().chars().take(500).collect()
        });
    }
    Ok(())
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
                ChatMessage {
                    id: g("id"),
                    role: g("role"),
                    content,
                    created_at: m.get("createdAt").and_then(Json::as_i64).unwrap_or(0) as u64,
                    streaming: false,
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
            t.messages.push(ChatMessage { id: "msg_000007".into(), role: "user".into(), content: "hi".into(), created_at: 1, streaming: false, error: None });
            t.messages.push(ChatMessage { id: "msg_000008".into(), role: "assistant".into(), content: "half".into(), created_at: 2, streaming: true, error: None });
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
}
