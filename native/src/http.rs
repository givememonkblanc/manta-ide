//! Zero-dependency HTTP/1.1 + Server-Sent Events localhost server for Manta Desktop.

use std::collections::BTreeMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use crate::bridge_js::render_bridge_js;
use crate::chat::ChatManager;
use crate::git::{self, WorkspaceStore};
use crate::json::Json;
use crate::terminal::{EventSink, PtyManager};
use crate::security::{constant_time_eq, safe_resolve_inside};

pub struct AppState {
    pub token: String,
    shares: Mutex<crate::sharing::Shares>,
    ide_port: std::sync::atomic::AtomicU16,
    pub computers: crate::computers::Computers,
    pub dist_dir: PathBuf,
    pub store: Mutex<WorkspaceStore>,
    pub pty: PtyManager,
    pub chat: ChatManager,
    pub renderer_booted: Arc<AtomicBool>,
    sse_clients: Arc<Mutex<Vec<TcpStream>>>,
}

impl AppState {
    pub fn new(token: String, dist_dir: PathBuf, config_dir: Option<PathBuf>) -> Arc<Self> {
        let sse_clients: Arc<Mutex<Vec<TcpStream>>> = Arc::new(Mutex::new(Vec::new()));
        let sse_ref = Arc::clone(&sse_clients);
        let emit: EventSink = Arc::new(move |event_name: &str, payload: Json| {
            let frame = format!("event: {event_name}\ndata: {}\n\n", payload.stringify());
            let mut clients = sse_ref.lock().unwrap();
            clients.retain_mut(|stream| stream.write_all(frame.as_bytes()).is_ok());
        });

        let pty = PtyManager::new(Arc::clone(&emit));
        let chat_file = config_dir
            .clone()
            .unwrap_or_else(|| crate::security::config_dir("manta-ide"))
            .join("chat.json");
        let chat = ChatManager::new(emit, Some(chat_file));
        let computers = crate::computers::Computers::new(config_dir.clone()
            .unwrap_or_else(|| crate::security::config_dir("manta-ide")));
        let store = Mutex::new(WorkspaceStore::load(config_dir));
        Arc::new(Self {
            token,
            shares: Mutex::default(),
            ide_port: std::sync::atomic::AtomicU16::new(0),
            computers,
            dist_dir,
            store,
            pty,
            chat,
            renderer_booted: Arc::new(AtomicBool::new(false)),
            sse_clients,
        })
    }
}

pub fn start_server(
    state: Arc<AppState>,
    port: u16,
) -> Result<(u16, std::thread::JoinHandle<()>), String> {
    let listener = TcpListener::bind(("127.0.0.1", port)).map_err(|e| e.to_string())?;
    let bound_port = listener.local_addr().map_err(|e| e.to_string())?.port();
    state.ide_port.store(bound_port, Ordering::Release);
    let handle = std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            // Terminal output and keystrokes are many tiny writes. With Nagle's algorithm each one
            // can wait on the peer's delayed ACK (up to ~200 ms on Windows), which shows up as
            // laggy typing and late screen updates.
            let _ = stream.set_nodelay(true);
            let st = Arc::clone(&state);
            std::thread::spawn(move || handle_connection(stream, st, bound_port));
        }
    });
    Ok((bound_port, handle))
}

fn host_allowed(host: &str, bound_port: u16) -> bool {
    let h = host.trim().to_ascii_lowercase();
    h == format!("127.0.0.1:{bound_port}") || h == format!("localhost:{bound_port}")
}

fn origin_allowed(headers: &BTreeMap<String, String>, bound_port: u16) -> bool {
    if let Some(sfs) = headers.get("sec-fetch-site").map(|s| s.to_ascii_lowercase()) {
        if !matches!(sfs.as_str(), "same-origin" | "none") {
            return false;
        }
    }
    if let Some(origin) = headers.get("origin").map(|s| s.to_ascii_lowercase()) {
        let ok = origin == format!("http://127.0.0.1:{bound_port}")
            || origin == format!("http://localhost:{bound_port}");
        if !ok {
            return false;
        }
    }
    true
}

fn handle_connection(mut stream: TcpStream, state: Arc<AppState>, bound_port: u16) {
    let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(10)));
    let _ = stream.set_write_timeout(Some(std::time::Duration::from_secs(10)));
    let Ok(cloned) = stream.try_clone() else { return };
    let mut reader = BufReader::new(cloned);
    let mut req_line = String::new();
    if reader.read_line(&mut req_line).unwrap_or(0) == 0 {
        return;
    }
    let parts: Vec<&str> = req_line.trim().split_whitespace().collect();
    if parts.len() < 2 {
        return;
    }
    let method = parts[0];
    let raw_target = parts[1];

    let mut headers = BTreeMap::new();
    let mut line = String::new();
    let mut header_count = 0usize;
    while reader.read_line(&mut line).unwrap_or(0) > 0 {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            break;
        }
        header_count += 1;
        if header_count > 64 {
            write_json(&mut stream, 400, &err_json("Too many headers"));
            return;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            headers.insert(k.trim().to_ascii_lowercase(), v.trim().to_string());
        }
        line.clear();
    }

    let host = headers.get("host").map(String::as_str).unwrap_or("");
    if !host_allowed(host, bound_port) || !origin_allowed(&headers, bound_port) {
        write_json(&mut stream, 403, &err_json("Forbidden host or origin"));
        return;
    }

    let raw_content_len: usize = headers
        .get("content-length")
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    if raw_content_len > 8 * 1024 * 1024 {
        write_json(&mut stream, 413, &err_json("Payload too large"));
        return;
    }
    let mut body = vec![0u8; raw_content_len];
    if raw_content_len > 0 && reader.read_exact(&mut body).is_err() {
        return;
    }

    let (path, query) = raw_target.split_once('?').unwrap_or((raw_target, ""));

    // SSE stream endpoint (authenticated via ?token=...)
    if method == "GET" && path == "/events" {
        let tok = query_param(query, "token").unwrap_or_default();
        if !constant_time_eq(&tok, &state.token) {
            write_json(&mut stream, 401, &err_json("Unauthorized"));
            return;
        }
        let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nConnection: keep-alive\r\n\r\n: connected\n\n";
        if stream.write_all(head.as_bytes()).is_ok() {
            state.sse_clients.lock().unwrap().push(stream);
        }
        return;
    }

    // Health check
    if method == "GET" && path == "/health" {
        let mut m = Json::obj();
        m.insert("ok".into(), Json::from(true));
        m.insert("shell".into(), Json::from("manta-desktop-rust"));
        write_json(&mut stream, 200, &Json::Obj(m));
        return;
    }

    // Authenticated RPC endpoint
    if method == "POST" && path.starts_with("/rpc/") {
        let auth = headers
            .get("authorization")
            .and_then(|v| v.strip_prefix("Bearer "))
            .unwrap_or("");
        if !constant_time_eq(auth, &state.token) {
            write_json(&mut stream, 401, &err_json("Unauthorized"));
            return;
        }
        let rpc_name = &path[5..];
        let body_str = String::from_utf8_lossy(&body);
        let args = Json::parse(if body_str.trim().is_empty() { "[]" } else { &body_str })
            .unwrap_or_else(|_| Json::Arr(Vec::new()));
        let arg_slice = args.as_arr().unwrap_or(&[]);
        match dispatch_rpc(rpc_name, arg_slice, &state) {
            Ok(result) => {
                let mut m = Json::obj();
                m.insert("result".into(), result);
                write_json(&mut stream, 200, &Json::Obj(m));
            }
            Err(msg) => write_json(&mut stream, 400, &err_json(&msg)),
        }
        return;
    }

    // Same-origin window.ide bridge script (complies strictly with CSP script-src 'self')
    if method == "GET" && path == "/__manta_bridge.js" {
        let js = render_bridge_js(&state.token);
        write_bytes(&mut stream, 200, "application/javascript; charset=utf-8", js.as_bytes());
        return;
    }

    // The only embeddable document is a fixed sandbox, with no desktop bridge.
    if method == "GET" && path == "/manta-preview.html" {
        let body = include_bytes!("preview.html");
        let head = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nContent-Security-Policy: frame-ancestors 'self'; sandbox allow-scripts\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
            body.len()
        );
        let _ = stream.write_all(head.as_bytes());
        let _ = stream.write_all(body);
        return;
    }

    // Static React renderer SPA with injected window.ide bridge
    if method == "GET" {
        serve_static(&mut stream, path, &state);
        return;
    }

    write_json(&mut stream, 404, &err_json("Not found"));
}

fn ssh_hosts(config: &str) -> Vec<String> {
    let mut names = std::collections::BTreeSet::new();
    for line in config.lines() {
        let mut words = line.split('#').next().unwrap_or("").split_whitespace();
        if !words.next().is_some_and(|key| key.eq_ignore_ascii_case("host")) { continue; }
        for host in words {
            if host.len() <= 128 && host != "local" && host.as_bytes()[0].is_ascii_alphanumeric()
                && host.bytes().all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c)) {
                names.insert(host.to_owned());
            }
        }
    }
    names.into_iter().collect()
}

fn require_worktree(st: &AppState, path: &str) -> Result<(), String> {
    let repos = st.store.lock().unwrap().list_repos();
    let allowed = repos.as_arr().into_iter().flatten()
        .filter_map(|repo| repo.get("worktrees").and_then(Json::as_arr))
        .flatten().any(|tree| tree.get("path").and_then(Json::as_str) == Some(path));
    if allowed { Ok(()) } else { Err("Select a registered worktree".into()) }
}

fn folder_storage(st: &AppState, root: &str) -> Result<PathBuf, String> {
    let store = st.store.lock().unwrap();
    if !store.repo_paths.iter().any(|p| p == root) {
        return Err("Select an open folder".into());
    }
    Ok(store.folder_storage())
}

fn dispatch_rpc(name: &str, args: &[Json], st: &AppState) -> Result<Json, String> {
    let s = |i: usize| args.get(i).and_then(Json::as_str).unwrap_or("");
    let opt_s = |i: usize| args.get(i).and_then(Json::as_str).filter(|v| !v.is_empty());

    match name {
        "computer" => {
            let q = args.first().ok_or("Missing desktop request")?;
            let paths = if matches!(q.get("op").and_then(Json::as_str), Some("create" | "save" | "local")) {
                st.store.lock().unwrap().repo_paths.clone()
            } else { Vec::new() };
            st.computers.handle(q, &paths)
        }
        "listRepos" => {
            st.renderer_booted.store(true, Ordering::Release);
            Ok(st.store.lock().unwrap().list_repos())
        }
        "pickRepoFolder" => {
            // Resolve the start folder first so the store lock is not held while the dialog is open.
            let start = st.store.lock().unwrap().picker_start_dir();
            Ok(git::pick_folder_dialog(start.as_deref(), opt_s(0)).map(Json::Str).unwrap_or(Json::Null))
        }
        "addRepo" => st.store.lock().unwrap().add_repo(s(0)),
        "removeRepo" => Ok(st.store.lock().unwrap().remove_repo(s(0))),
        "createFolderTeam" => git::folder::create(s(0), &folder_storage(st, s(0))?),
        "reviewFolderFile" => {
            let storage = folder_storage(st, s(0))?;
            let expected = args.get(3).and_then(Json::as_str);
            let verified = st.chat.require_verified_folder(s(1), &storage);
            let ready = verified.is_ok();
            if expected.is_some() { verified?; }
            let mut preview = git::folder::review(&storage, s(0), s(1), s(2), expected)?;
            if let Json::Obj(data) = &mut preview {
                data.insert("verified".into(), Json::from(ready));
            }
            Ok(preview)
        }
        "createWorktree" => {
            let p = args.first().ok_or("Missing createWorktree params")?;
            let repo_path = p.get("repoPath").and_then(Json::as_str).ok_or("Missing repoPath")?;
            let branch = p.get("branchName").and_then(Json::as_str).ok_or("Missing branchName")?;
            // The renderer sends `baseRef`; `baseBranch` is accepted for older callers.
            let base = p
                .get("baseRef")
                .or_else(|| p.get("baseBranch"))
                .and_then(Json::as_str)
                .filter(|b| !b.trim().is_empty());
            let created = git::create_worktree(repo_path, branch, base)?;
            // Mirror Electron: run the optional setup script in a shell tab of the new worktree.
            if let Some(setup) = p.get("setupScript").and_then(Json::as_str).map(str::trim).filter(|s| !s.is_empty()) {
                if let Ok(info) = st.pty.spawn(&created, "shell", 110, 32, None, Some("setup".into())) {
                    if let Some(id) = info.get("id").and_then(Json::as_str) {
                        let (pty, id, cmd) = (st.pty.clone(), id.to_string(), format!("{setup}\n"));
                        std::thread::spawn(move || {
                            std::thread::sleep(std::time::Duration::from_millis(300));
                            pty.write(&id, &cmd);
                        });
                    }
                }
            }
            let repos = st.store.lock().unwrap().list_repos();
            let mut m = Json::obj();
            m.insert("repos".into(), repos);
            m.insert("createdPath".into(), Json::from(created));
            Ok(Json::Obj(m))
        }
        "removeWorktree" => {
            let force = args.get(2).and_then(Json::as_bool).unwrap_or(false);
            let branch_mode = args.get(3).and_then(Json::as_str).filter(|v| !v.is_empty()).unwrap_or("none");
            git::remove_worktree(s(0), s(1), force, branch_mode, &|| st.pty.close_all_for_worktree(s(1)))?;
            Ok(st.store.lock().unwrap().list_repos())
        }
        "mergeWorktree" => {
            let cleanup = args.get(3).and_then(Json::as_bool).unwrap_or(false);
            git::merge_worktree(s(0), s(1), opt_s(2), cleanup, &|| st.pty.close_all_for_worktree(s(0)))
        }
        "listBranches" => Ok(Json::Arr(git::list_branches(s(0)).into_iter().map(Json::Str).collect())),
        "detectSetupScript" => Ok(git::detect_setup_script(s(0)).map(Json::Str).unwrap_or(Json::Null)),
        "listDir" => git::list_dir(s(0), s(1)),
        "listAllFiles" => git::list_all_files(s(0), s(1)),
        "searchFiles" => git::search_files(s(0), s(1)),
        "readImage" => git::read_image(s(0), s(1)),
        "cloudHosts" => {
            let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" });
            let config = home.and_then(|h| fs::read_to_string(PathBuf::from(h).join(".ssh/config")).ok())
                .unwrap_or_default();
            Ok(Json::from(ssh_hosts(&config).into_iter().map(Json::from).collect::<Vec<_>>()))
        }
        "deliveryPlan" => {
            require_worktree(st, s(0))?;
            Json::parse(&crate::docs::manta(s(0), &["delivery"])?)
        }
        "share" => {
            let op = s(1);
            let target = args.get(2).unwrap_or(&Json::Null);
            if matches!(op, "private" | "quick" | "preview" | "publish") {
                require_worktree(st, s(0))?;
            }
            if matches!(op,"private" | "quick" | "status" | "stop"){
                return st.shares.lock().unwrap().handle(s(0),op,target,st.ide_port.load(Ordering::Acquire));
            }
            if !matches!(op,"tools" | "peers" | "accounts" | "login" | "preview" | "publish") {
                return Err("Unsupported share request".into());
            }
            let mut argv = vec!["share", op];
            for (key,flag) in [("name","--name"),("folder","--folder"),("account","--account"),
                ("snapshot","--snapshot"),("digest","--digest")] {
                if let Some(v)=target.get(key).and_then(Json::as_str) {
                    if v.is_empty() || v.starts_with('-') || v.len()>512 { return Err(format!("Invalid {key}")); }
                    argv.extend([flag,v]);
                }
            }
            if matches!(op,"preview" | "publish"){
                Json::parse(&crate::docs::manta(s(0),&argv)?)
            }else{
                Json::parse(&crate::docs::manta(&std::env::temp_dir().to_string_lossy(),&argv)?)
            }
        }
        "aws" => {
            require_worktree(st, s(0))?;
            let op = s(1);
            if !matches!(op, "connect" | "login" | "plan" | "apply" | "status" | "backup" | "restore-plan" | "restore") {
                return Err("Unsupported AWS request".into());
            }
            let target = args.get(2).ok_or("Missing AWS settings")?;
            let mut argv = vec!["aws", op];
            for (key, flag) in [("profile","--profile"), ("name","--name"), ("kind","--kind"),
                ("domain","--domain"), ("folder","--folder"), ("probe","--probe"),
                ("internal","--internal"), ("account","--account"), ("approve","--approve"),
                ("backupId","--backup-id")] {
                if let Some(v) = target.get(key).and_then(Json::as_str) {
                    if v.is_empty() || v.starts_with('-') || v.len() > 512 {
                        return Err(format!("Invalid {key}"));
                    }
                    argv.extend([flag, v]);
                }
            }
            if target.get("postgres").and_then(Json::as_str) == Some("yes") {
                argv.push("--postgres");
            }
            Json::parse(&crate::docs::manta(s(0), &argv)?)
        }
        "cloud" => {
            require_worktree(st, s(0))?;
            let op = s(1);
            if !matches!(op, "doctor" | "preview" | "deploy" | "status" | "stop" | "rollback") {
                return Err("Unsupported cloud request".into());
            }
            let target = args.get(2).ok_or("Missing cloud target")?;
            let mut argv = vec!["cloud", op];
            for (key, flag) in [("host","--host"), ("name","--name"), ("kind","--kind"),
                ("port","--port"), ("folder","--folder"), ("probe","--probe"),
                ("internal","--internal"), ("snapshot","--snapshot"), ("digest","--digest")] {
                if let Some(v) = target.get(key).and_then(Json::as_str) {
                    if v.is_empty() || v.starts_with('-') || v.len() > 512 {
                        return Err(format!("Invalid {key}"));
                    }
                    argv.extend([flag, v]);
                }
            }
            Json::parse(&crate::docs::manta(s(0), &argv)?)
        }
        "listTasks" => Ok(git::list_tasks(s(0))),
        "runTask" => {
            let wt = s(0);
            let task = args.get(1).ok_or("Missing task")?;
            let tname = task.get("name").and_then(Json::as_str).unwrap_or("task");
            let cmd_str = task.get("command").and_then(Json::as_str).ok_or("Missing command")?;
            #[cfg(windows)]
            let cmd = vec![
                "powershell.exe".into(),
                "-NoProfile".into(),
                "-ExecutionPolicy".into(),
                "RemoteSigned".into(),
                "-Command".into(),
                cmd_str.into(),
            ];
            #[cfg(not(windows))]
            let cmd = vec!["/bin/sh".into(), "-lc".into(), cmd_str.into()];
            st.pty.spawn(wt, "shell", 110, 32, Some(cmd), Some(tname.into()))
        }
        "readFile" => git::read_file_safe(s(0), s(1)),
        "writeFile" => {
            git::write_file_safe(s(0), s(1), s(2))?;
            Ok(Json::Null)
        }
        // Agent documents: Manta's private store, outside the worktree.
        "docsList" => crate::docs::list(s(0), s(1)),
        "docsRead" => crate::docs::read(s(0), s(1)),
        "docsWrite" => {
            crate::docs::write(s(0), s(1), s(2))?;
            Ok(Json::Null)
        }
        "rulesStatus" => crate::docs::status(s(0)),
        "rulesApprove" => crate::docs::approve(s(0), s(1), s(2)),
        "rulesReject" => crate::docs::reject(s(0), s(1), s(2)),
        "gitMergeBaseFile" => git::merge_base_file(s(0), s(1), s(2)),
        "gitBranchSummary" => Ok(git::branch_summary(s(0), opt_s(1))),
        "gitBranchChanges" => git::branch_changes(s(0), opt_s(1)),
        "gitBranchDiff" => git::branch_diff(s(0), opt_s(1), opt_s(2)).map(Json::from),
        "undoMerge" => git::undo_merge(args.first().ok_or("Missing undoMerge params")?),
        "runCheck" => crate::check::run_check_json(s(0), s(1), args.get(2).and_then(Json::as_i64).filter(|v| *v > 0).map(|v| v as u64)),
        "checkEnvironment" => Ok(crate::env::check_environment()),
        "checkModelConnection" => Ok(crate::env::check_model_connection()),
        "readClipboardText" => crate::clipboard::read_text().map(Json::from),
        "writeClipboardText" => crate::clipboard::write_text(s(0)).map(|_| Json::Null),
        "gitStatus" => Ok(git::git_status(s(0))),
        "gitDiff" => Ok(Json::from(git::git_diff(s(0), opt_s(1)))),
        "gitStage" => {
            git::git_stage(s(0), opt_s(1))?;
            Ok(Json::Null)
        }
        "gitUnstage" => {
            git::git_unstage(s(0), opt_s(1))?;
            Ok(Json::Null)
        }
        "gitDiscard" => {
            git::git_discard(s(0), s(1))?;
            Ok(Json::Null)
        }
        "gitCommit" => git::git_commit(s(0), s(1)).map(Json::from),
        "gitPush" => git::git_push(s(0)).map(Json::from),
        "gitPull" => git::git_pull(s(0)).map(Json::from),
        "gitCreatePr" => git::git_create_pr(s(0), s(1), s(2)).map(Json::from),
        "getLayout" => Ok(Json::Obj(st.store.lock().unwrap().layout.clone())),
        "saveLayout" => {
            if let Some(obj) = args.first().and_then(Json::as_obj) {
                let mut store = st.store.lock().unwrap();
                store.layout = obj.clone();
                store.save();
            }
            Ok(Json::Null)
        }
        "listTerminals" => Ok(st.pty.list()),
        "spawnTerminal" => {
            let cols = args.get(2).and_then(Json::as_i64).unwrap_or(110) as u16;
            let rows = args.get(3).and_then(Json::as_i64).unwrap_or(32) as u16;
            st.pty.spawn(s(0), s(1), cols, rows, None, None)
        }
        "getTerminalBuffer" => Ok(st.pty.get_buffer(s(0))),
        "writeTerminal" => {
            st.pty.write(s(0), s(1));
            Ok(Json::Null)
        }
        "resizeTerminal" => {
            let cols = args.get(1).and_then(Json::as_i64).unwrap_or(110) as u16;
            let rows = args.get(2).and_then(Json::as_i64).unwrap_or(32) as u16;
            st.pty.resize(s(0), cols, rows);
            Ok(Json::Null)
        }
        "renameTerminal" => Ok(st.pty.rename(s(0), s(1))),
        "restartTerminal" => st.pty.restart(s(0)),
        "closeTerminal" => {
            st.pty.close(s(0));
            Ok(Json::Null)
        }
        "chatList" => Ok(st.chat.list(opt_s(0))),
        "padoForeground" => {
            require_worktree(st, s(0))?;
            if s(1) == "verify-copy" {
                let storage = st.store.lock().unwrap().folder_storage();
                crate::chat::review_copy(Path::new(s(0)), &storage, s(2), s(3))
            } else {
                crate::pado::foreground(s(0), s(1), s(2), s(3), s(4), s(5))
            }
        }
        "padoCommands" => crate::pado::help_index(s(0)),
        "teamSources" => crate::chat::team_sources(s(0)),
        "chatCreate" => Ok(match opt_s(3) {
            Some(link) => st.chat.create_linked(s(0), s(1), s(2), Some(link)),
            None => st.chat.create(s(0), s(1), s(2)),
        }),
        "chatSetMode" => Ok(st.chat.set_mode(s(0), s(1))),
        // args: threadId, text, images (unused by the native shell), hidden context
        "chatSend" => st.chat.send_with_context(s(0), s(1), opt_s(3)),
        "gitLog" => Ok(git::git_log(s(0), opt_s(1), args.get(2).and_then(Json::as_i64).unwrap_or(50))),
        "chatCancel" => {
            st.chat.cancel(s(0));
            Ok(Json::Null)
        }
        "chatDelete" => {
            st.chat.delete(s(0));
            Ok(Json::Null)
        }
        "pado" => crate::pado::api(s(0), s(1), opt_s(2)),
        "padoAttach" => {
            // The session lives in pado's keeping; this terminal only looks in on it. Closing the
            // terminal leaves the session running.
            let cmd = crate::pado::attach_cmd(s(0))?;
            let home = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")).unwrap_or_else(|_| ".".into());
            let cwd = if std::path::Path::new(s(1)).is_dir() { s(1).to_string() } else { home };
            let cols = args.get(2).and_then(Json::as_i64).unwrap_or(110) as u16;
            let rows = args.get(3).and_then(Json::as_i64).unwrap_or(32) as u16;
            st.pty.spawn(&cwd, "shell", cols, rows, Some(cmd), Some(s(0).to_string()))
        }
        "checkUpdate" => Ok(check_latest_release()),
        other => Err(format!("Unknown RPC method: {other}")),
    }
}

/// Checks GitHub Releases API (4s timeout, zero external crates) for a newer Manta IDE version.
pub fn check_latest_release() -> Json {
    let current = env!("CARGO_PKG_VERSION");
    let mut out = Json::obj();
    out.insert("current".into(), Json::from(current));
    out.insert("updateAvailable".into(), Json::from(false));
    let url = "https://api.github.com/repos/givememonkblanc/manta-ide/releases/latest";

    #[cfg(windows)]
    let raw = std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-Command",
            "try { (Invoke-WebRequest -UseBasicParsing -TimeoutSec 4 -Headers @{'User-Agent'='manta-ide'} 'https://api.github.com/repos/givememonkblanc/manta-ide/releases/latest').Content } catch { '' }",
        ])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned());

    #[cfg(not(windows))]
    let raw = std::process::Command::new("curl")
        .args([
            "-fsSL",
            "--max-time",
            "4",
            "-H",
            "User-Agent: manta-ide",
            url,
        ])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).into_owned());

    let Some(body) = raw.filter(|s| !s.trim().is_empty()) else {
        out.insert("status".into(), Json::from("offline"));
        return Json::Obj(out);
    };
    let Ok(parsed) = Json::parse(&body) else {
        out.insert("status".into(), Json::from("invalid_response"));
        return Json::Obj(out);
    };
    let latest_tag = parsed
        .get("tag_name")
        .and_then(Json::as_str)
        .unwrap_or("")
        .to_string();
    let html_url = parsed
        .get("html_url")
        .and_then(Json::as_str)
        .unwrap_or("https://github.com/givememonkblanc/manta-ide/releases")
        .to_string();
    let newer = is_newer_semver(current, &latest_tag);
    out.insert("status".into(), Json::from("ok"));
    out.insert("latest".into(), Json::from(latest_tag));
    out.insert("url".into(), Json::from(html_url));
    out.insert("updateAvailable".into(), Json::from(newer));
    Json::Obj(out)
}

fn parse_semver_core(tag: &str) -> Option<(u64, u64, u64, bool)> {
    let trimmed = tag.trim().trim_start_matches('v');
    let (core, has_pre) = match trimmed.split_once('-') {
        Some((c, _)) => (c, true),
        None => (trimmed, false),
    };
    let mut parts = core.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    Some((major, minor, patch, has_pre))
}

fn is_newer_semver(current: &str, candidate: &str) -> bool {
    let (Some((cm, cn, cp, cpre)), Some((lm, ln, lp, lpre))) =
        (parse_semver_core(current), parse_semver_core(candidate))
    else {
        return false;
    };
    if (lm, ln, lp) != (cm, cn, cp) {
        return (lm, ln, lp) > (cm, cn, cp);
    }
    cpre && !lpre
}

fn serve_static(stream: &mut TcpStream, req_path: &str, state: &AppState) {
    let rel = req_path.trim_start_matches('/');
    let rel = if rel.is_empty() { "index.html" } else { rel };
    let target = match safe_resolve_inside(&state.dist_dir, rel) {
        Ok(p) if p.is_file() => p,
        _ => match safe_resolve_inside(&state.dist_dir, "index.html") {
            Ok(p) if p.is_file() => p,
            _ => {
                write_bytes(
                    stream,
                    404,
                    "text/plain",
                    b"Renderer bundle not found. Run `bun run build:renderer` first.",
                );
                return;
            }
        },
    };
    let mime = content_type(&target);
    if target.file_name().and_then(|s| s.to_str()) == Some("index.html") {
        if let Ok(html) = fs::read_to_string(&target) {
            let tag = r#"<script src="/__manta_bridge.js"></script>"#;
            let injected = if html.contains("<script type=\"module\"") {
                html.replacen("<script type=\"module\"", &format!("{tag}\n    <script type=\"module\""), 1)
            } else if html.contains("</head>") {
                html.replacen("</head>", &format!("{tag}\n</head>"), 1)
            } else {
                format!("{tag}\n{html}")
            };
            write_bytes(stream, 200, mime, injected.as_bytes());
            return;
        }
    }
    if let Ok(bytes) = fs::read(&target) {
        write_bytes(stream, 200, mime, &bytes);
    } else {
        write_bytes(stream, 500, "text/plain", b"Read failed");
    }
}

fn content_type(path: &Path) -> &'static str {
    match path.extension().and_then(|s| s.to_str()).unwrap_or("") {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "application/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "ico" => "image/x-icon",
        _ => "application/octet-stream",
    }
}

fn query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(v.to_string());
            }
        }
    }
    None
}

fn err_json(msg: &str) -> Json {
    let mut m = Json::obj();
    m.insert("error".into(), Json::from(msg));
    Json::Obj(m)
}

fn write_json(stream: &mut TcpStream, status: u16, body: &Json) {
    let raw = body.stringify();
    write_bytes(stream, status, "application/json; charset=utf-8", raw.as_bytes());
}

fn write_bytes(stream: &mut TcpStream, status: u16, mime: &str, body: &[u8]) {
    let reason = match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        413 => "Payload Too Large",
        _ => "Error",
    };
    let head = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: {mime}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nCross-Origin-Resource-Policy: same-origin\r\nX-Frame-Options: DENY\r\nX-Content-Type-Options: nosniff\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(head.as_bytes());
    let _ = stream.write_all(body);
    let _ = stream.flush();
}

#[cfg(test)]
mod bridge_parity {
    /// Every `call("x", ...)` in the injected bridge must have a matching RPC handler, so a method
    /// the renderer calls can never be silently missing in the native shell.
    #[test]
    fn cloud_suggests_only_explicit_aliases() {
        assert_eq!(super::ssh_hosts("Host app staging # no\n  HostName hidden\nHost * !bad app -o\nhost qa-01"),
                   vec!["app", "qa-01", "staging"]);
    }

    #[test]
    fn every_bridge_call_has_an_rpc_handler() {
        let bridge = include_str!("bridge_js.rs");
        let http = include_str!("http.rs");
        let mut missing = Vec::new();
        for part in bridge.split("call(\"").skip(1) {
            let name = part.split('"').next().unwrap_or("");
            if !name.is_empty() && !http.contains(&format!("\"{name}\" =>")) {
                missing.push(name.to_string());
            }
        }
        assert!(missing.is_empty(), "bridge calls without RPC handler: {missing:?}");
    }

    #[test]
    fn create_worktree_rpc_honors_base_ref() {
        use super::{dispatch_rpc, AppState};
        use crate::json::Json;
        use std::process::Command;
        let base = std::env::temp_dir().join(format!("manta-rpc-baseref-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let repo = base.join("demo");
        std::fs::create_dir_all(&repo).unwrap();
        let git = |args: &[&str]| {
            let ok = Command::new("git")
                .args(["-c", "user.name=T", "-c", "user.email=t@e.c"])
                .args(args)
                .current_dir(&repo)
                .status()
                .unwrap()
                .success();
            assert!(ok, "git {args:?} failed");
        };
        git(&["init", "-q", "-b", "main"]);
        std::fs::write(repo.join("a.txt"), "a").unwrap();
        git(&["add", "."]);
        git(&["commit", "-qm", "init"]);
        git(&["checkout", "-qb", "other"]);
        std::fs::write(repo.join("only-on-other.txt"), "x").unwrap();
        git(&["add", "."]);
        git(&["commit", "-qm", "other"]);
        git(&["checkout", "-q", "main"]);

        let state = AppState::new("t".into(), std::env::temp_dir(), Some(base.join("cfg")));
        let mut params = Json::obj();
        params.insert("repoPath".into(), Json::from(repo.to_string_lossy().to_string()));
        params.insert("branchName".into(), Json::from("feat/from-other"));
        params.insert("baseRef".into(), Json::from("other"));
        let res = dispatch_rpc("createWorktree", &[Json::Obj(params)], &state).unwrap();
        let created = res.get("createdPath").and_then(Json::as_str).unwrap();
        assert!(
            std::path::Path::new(created).join("only-on-other.txt").exists(),
            "the worktree must start from the requested baseRef, not HEAD"
        );
        let _ = std::fs::remove_dir_all(&base);
    }

    /// The renderer reads `window.ide.capabilities` on every render; the native bridge must define
    /// each flag explicitly (false for what the Rust shell does not implement yet).
    #[test]
    fn bridge_declares_every_capability() {
        let bridge = include_str!("bridge_js.rs");
        assert!(bridge.contains("imagePicker: false"), "missing capability: imagePicker");
    }

    #[test]
    fn semver_update_comparison_handles_prerelease_and_bumps() {
        use super::is_newer_semver;
        assert!(is_newer_semver("0.2.0-preview.4", "v0.2.0"));
        assert!(is_newer_semver("0.2.0", "v0.2.1"));
        assert!(is_newer_semver("0.2.0", "v1.0.0"));
        assert!(!is_newer_semver("0.2.0", "v0.2.0"));
        assert!(!is_newer_semver("0.2.0", "v0.1.9"));
        assert!(!is_newer_semver("0.2.0", "v0.2.0-preview.5"));
    }

    #[test]
    fn host_and_origin_validation_blocks_dns_rebinding_and_cross_site() {
        use super::{host_allowed, origin_allowed};
        use std::collections::BTreeMap;
        assert!(host_allowed("127.0.0.1:4567", 4567));
        assert!(host_allowed("localhost:4567", 4567));
        assert!(!host_allowed("evil.com:4567", 4567));
        assert!(!host_allowed("127.0.0.1:9999", 4567));

        let mut ok_h = BTreeMap::new();
        ok_h.insert("sec-fetch-site".into(), "same-origin".into());
        ok_h.insert("origin".into(), "http://127.0.0.1:4567".into());
        assert!(origin_allowed(&ok_h, 4567));

        let mut bad_sfs = BTreeMap::new();
        bad_sfs.insert("sec-fetch-site".into(), "cross-site".into());
        assert!(!origin_allowed(&bad_sfs, 4567));

        let mut bad_org = BTreeMap::new();
        bad_org.insert("origin".into(), "https://attacker.example".into());
        assert!(!origin_allowed(&bad_org, 4567));
    }
}
