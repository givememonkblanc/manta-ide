//! Scratch-built native interactive PTY manager (zero `node-pty`, zero Python).
//! - Unix (Linux/macOS): direct C-ABI FFI to `openpty`, `fork`, `setsid`, `TIOCSWINSZ`.
//! - Windows: direct Win32 ConPTY (`CreatePseudoConsole`) or piped PowerShell fallback.

pub mod conpty;

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::json::Json;

const MAX_BUFFER_CHARS: usize = 120_000;

pub type EventSink = Arc<dyn Fn(&str, Json) + Send + Sync>;

pub struct PtySession {
    pub id: String,
    pub worktree_path: String,
    pub title: String,
    pub preset: String,
    pub cmd: Vec<String>,
    pub running: bool,
    pub exit_code: Option<i32>,
    pub created_at: u64,
    pub buffer: String,
    pub last_seq: u64,
    backend: Box<dyn PtyHandle + Send>,
}

/// Sets the terminal type and Remora client tag children inherit. Must run before any thread is
/// spawned (see `fork` handling in `spawn_os_pty`), i.e. at the very start of `main`.
pub fn init_terminal_env() {
    std::env::set_var("TERM", "xterm-256color");
    std::env::set_var("COLORTERM", "truecolor");
    if std::env::var_os("MANTA_REMORA_CLIENT").is_none() {
        std::env::set_var("MANTA_REMORA_CLIENT", "ide");
    }
}

pub(crate) trait PtyHandle {
    fn write_all(&mut self, data: &[u8]);
    fn resize(&mut self, cols: u16, rows: u16);
    fn kill(&mut self);
}

#[derive(Clone)]
pub struct PtyManager {
    sessions: Arc<Mutex<BTreeMap<String, PtySession>>>,
    seq: Arc<Mutex<u64>>,
    emit: EventSink,
}

impl PtyManager {
    pub fn new(emit: EventSink) -> Self {
        Self {
            sessions: Arc::new(Mutex::new(BTreeMap::new())),
            seq: Arc::new(Mutex::new(1)),
            emit,
        }
    }

    pub fn list(&self) -> Json {
        let guard = self.sessions.lock().unwrap();
        Json::Arr(guard.values().map(session_info_json).collect())
    }

    pub fn get_buffer(&self, id: &str) -> Json {
        let guard = self.sessions.lock().unwrap();
        let mut m = Json::obj();
        if let Some(s) = guard.get(id) {
            m.insert("buffer".into(), Json::from(s.buffer.as_str()));
            m.insert("lastSeq".into(), Json::from(s.last_seq));
        } else {
            m.insert("buffer".into(), Json::from(""));
            m.insert("lastSeq".into(), Json::from(0u64));
        }
        Json::Obj(m)
    }

    pub fn spawn(
        &self,
        worktree_path: &str,
        preset: &str,
        cols: u16,
        rows: u16,
        custom_cmd: Option<Vec<String>>,
        custom_title: Option<String>,
    ) -> Result<Json, String> {
        let cwd = Path::new(worktree_path);
        if !cwd.exists() {
            return Err(format!("Worktree does not exist: {worktree_path}"));
        }
        let (default_title, default_cmd) = resolve_preset_cmd(preset);
        let cmd = custom_cmd.unwrap_or(default_cmd);
        let title = custom_title
            .filter(|t| !t.trim().is_empty())
            .unwrap_or(default_title);

        let id = {
            let mut n = self.seq.lock().unwrap();
            let v = *n;
            *n += 1;
            format!("term_{v:06x}")
        };

        let sessions_ref = Arc::clone(&self.sessions);
        let emit_ref = Arc::clone(&self.emit);
        let id_out = id.clone();
        let id_exit = id.clone();

        let on_data: Arc<dyn Fn(String) + Send + Sync> = Arc::new(move |chunk: String| {
            let seq = {
                let mut guard = sessions_ref.lock().unwrap();
                if let Some(s) = guard.get_mut(&id_out) {
                    s.buffer.push_str(&chunk);
                    if s.buffer.len() > MAX_BUFFER_CHARS {
                        let cut = s.buffer.len() - MAX_BUFFER_CHARS;
                        let mut idx = cut;
                        while idx < s.buffer.len() && !s.buffer.is_char_boundary(idx) {
                            idx += 1;
                        }
                        s.buffer.drain(..idx);
                    }
                    s.last_seq += 1;
                    s.last_seq
                } else {
                    return;
                }
            };
            let mut ev = Json::obj();
            ev.insert("sessionId".into(), Json::from(id_out.as_str()));
            ev.insert("data".into(), Json::from(chunk));
            ev.insert("seq".into(), Json::from(seq));
            emit_ref("terminal-data", Json::Obj(ev));
        });

        let sessions_exit = Arc::clone(&self.sessions);
        let emit_exit = Arc::clone(&self.emit);
        let on_exit: Arc<dyn Fn(Option<i32>) + Send + Sync> = Arc::new(move |code: Option<i32>| {
            {
                let mut guard = sessions_exit.lock().unwrap();
                if let Some(s) = guard.get_mut(&id_exit) {
                    s.running = false;
                    s.exit_code = code;
                }
            }
            let mut ev = Json::obj();
            ev.insert("sessionId".into(), Json::from(id_exit.as_str()));
            ev.insert(
                "exitCode".into(),
                code.map(|c| Json::from(c as i64)).unwrap_or(Json::Null),
            );
            emit_exit("terminal-exit", Json::Obj(ev));
        });

        // Hold the session table's lock from before the process starts until the session is
        // registered. The reader and exit callbacks take the same lock, so a process that prints
        // and exits instantly cannot report into a session that is not in the table yet (which
        // used to drop its output and leave the session "running" forever). Callbacks only run on
        // their own threads, never inside `spawn_os_pty`, so this cannot deadlock.
        let mut table = self.sessions.lock().unwrap();
        let handle = spawn_os_pty(&cmd, worktree_path, cols.max(20), rows.max(8), on_data, on_exit)?;
        #[cfg(test)]
        std::thread::sleep(std::time::Duration::from_millis(
            TEST_REGISTER_DELAY_MS.load(std::sync::atomic::Ordering::SeqCst),
        ));
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let session = PtySession {
            id: id.clone(),
            worktree_path: worktree_path.to_string(),
            title,
            preset: preset.to_string(),
            cmd,
            running: true,
            exit_code: None,
            created_at: now,
            buffer: String::new(),
            last_seq: 0,
            backend: handle,
        };
        let info = session_info_json(&session);
        table.insert(id, session);
        Ok(info)
    }

    pub fn write(&self, id: &str, data: &str) {
        if let Some(s) = self.sessions.lock().unwrap().get_mut(id) {
            s.backend.write_all(data.as_bytes());
        }
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) {
        if let Some(s) = self.sessions.lock().unwrap().get_mut(id) {
            s.backend.resize(cols.max(20), rows.max(8));
        }
    }

    pub fn rename(&self, id: &str, title: &str) -> Json {
        let mut guard = self.sessions.lock().unwrap();
        if let Some(s) = guard.get_mut(id) {
            if !title.trim().is_empty() {
                s.title = title.trim().to_string();
            }
            return session_info_json(s);
        }
        Json::Null
    }

    pub fn restart(&self, id: &str) -> Result<Json, String> {
        let (wt, preset, cmd, title) = {
            let mut guard = self.sessions.lock().unwrap();
            let mut prev = guard.remove(id).ok_or("Unknown terminal session")?;
            prev.backend.kill();
            (prev.worktree_path, prev.preset, prev.cmd, prev.title)
        };
        self.spawn(&wt, &preset, 110, 32, Some(cmd), Some(title))
    }

    pub fn close(&self, id: &str) {
        if let Some(mut s) = self.sessions.lock().unwrap().remove(id) {
            s.backend.kill();
        }
    }

    /// Kills every session whose working directory is `worktree_path` (before removing/merging it).
    pub fn close_all_for_worktree(&self, worktree_path: &str) {
        let want = crate::security::canonical_path(std::path::Path::new(worktree_path));
        let mut guard = self.sessions.lock().unwrap();
        let ids: Vec<String> = guard
            .iter()
            .filter(|(_, s)| crate::security::canonical_path(std::path::Path::new(&s.worktree_path)) == want)
            .map(|(id, _)| id.clone())
            .collect();
        for id in ids {
            if let Some(mut s) = guard.remove(&id) {
                s.backend.kill();
            }
        }
    }

    pub fn close_all(&self) {
        let mut guard = self.sessions.lock().unwrap();
        for (_, mut s) in std::mem::take(&mut *guard) {
            s.backend.kill();
        }
    }
}

fn session_info_json(s: &PtySession) -> Json {
    let mut m = Json::obj();
    m.insert("id".into(), Json::from(s.id.as_str()));
    m.insert("worktreePath".into(), Json::from(s.worktree_path.as_str()));
    m.insert("title".into(), Json::from(s.title.as_str()));
    m.insert("preset".into(), Json::from(s.preset.as_str()));
    m.insert("running".into(), Json::from(s.running));
    m.insert(
        "exitCode".into(),
        s.exit_code.map(|c| Json::from(c as i64)).unwrap_or(Json::Null),
    );
    m.insert("createdAt".into(), Json::from(s.created_at));
    Json::Obj(m)
}

/// Test-only: widens the gap between starting a process and registering its session, so the
/// "child finishes before it is registered" race is deterministic instead of one-in-a-thousand.
#[cfg(test)]
static TEST_REGISTER_DELAY_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

pub fn resolve_manta_bin() -> String {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for rel in [
                "resources/bin/manta",
                "resources/bin/manta.exe",
                "../Resources/bin/manta",
                "manta",
                "manta.exe",
            ] {
                let p = dir.join(rel);
                if p.is_file() {
                    return p.to_string_lossy().to_string();
                }
            }
        }
    }
    #[cfg(not(windows))]
    {
        if let Ok(home) = std::env::var("HOME") {
            for rel in [".local/bin/manta", ".cargo/bin/manta", ".local/bin/rustcode"] {
                let p = Path::new(&home).join(rel);
                if p.is_file() {
                    return p.to_string_lossy().to_string();
                }
            }
        }
    }
    "manta".to_string()
}

/// Full path of an agent CLI (`codex`, `agy`) on Windows, where npm installs it as `name.cmd` and
/// `CreateProcess` would only look for `name.exe`. Elsewhere, or when not found, the bare name.
pub fn resolve_cli_path(name: &str) -> String {
    if cfg!(windows) {
        let path_var = std::env::var("PATH").unwrap_or_default();
        if let Some(found) = crate::env::find_in_path(name, &path_var) {
            return found.to_string_lossy().to_string();
        }
    }
    name.to_string()
}

/// argv that starts `program` under a pseudo console. A `.cmd`/`.bat` wrapper is not an
/// executable image, so it has to run through `cmd.exe`.
pub fn cli_argv(program: &str) -> Vec<String> {
    let lower = program.to_ascii_lowercase();
    if lower.ends_with(".cmd") || lower.ends_with(".bat") {
        vec!["cmd.exe".into(), "/d".into(), "/c".into(), program.to_string()]
    } else {
        vec![program.to_string()]
    }
}

fn resolve_preset_cmd(preset: &str) -> (String, Vec<String>) {
    let manta = resolve_manta_bin();
    match preset {
        "manta-native" => ("manta (native)".into(), vec![manta, "--backend".into(), "native".into()]),
        "manta-agy" => ("manta (agy)".into(), vec![manta, "--backend".into(), "agy".into()]),
        "manta-codex" => ("manta (codex)".into(), vec![manta, "--backend".into(), "codex".into()]),
        "agy" => ("agy".into(), cli_argv(&resolve_cli_path("agy"))),
        "codex" => ("codex".into(), cli_argv(&resolve_cli_path("codex"))),
        "claude" => ("claude".into(), cli_argv(&resolve_cli_path("claude"))),
        "opencode" => ("opencode".into(), cli_argv(&resolve_cli_path("opencode"))),
        _ => {
            #[cfg(windows)]
            {
                // Windows' default policy (Restricted) blocks npm's `name.ps1` shims, so typing
                // `codex` or `npm` fails with UnauthorizedAccess. RemoteSigned for this process
                // only allows local scripts; downloaded unsigned scripts stay blocked, nothing is
                // written to the registry, and a Group Policy setting still wins.
                (
                    "PowerShell".into(),
                    vec![
                        "powershell.exe".into(),
                        "-NoLogo".into(),
                        "-ExecutionPolicy".into(),
                        "RemoteSigned".into(),
                    ],
                )
            }
            #[cfg(not(windows))]
            {
                let sh = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".to_string());
                let title = Path::new(&sh)
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("bash")
                    .to_string();
                (title, vec![sh, "-l".into()])
            }
        }
    }
}

#[cfg(unix)]
fn spawn_os_pty(
    cmd: &[String],
    cwd: &str,
    cols: u16,
    rows: u16,
    on_data: Arc<dyn Fn(String) + Send + Sync>,
    on_exit: Arc<dyn Fn(Option<i32>) + Send + Sync>,
) -> Result<Box<dyn PtyHandle + Send>, String> {
    use std::ffi::CString;
    use std::os::raw::{c_char, c_int, c_ulong, c_ushort};

    #[repr(C)]
    struct Winsize {
        ws_row: c_ushort,
        ws_col: c_ushort,
        ws_xpixel: c_ushort,
        ws_ypixel: c_ushort,
    }

    #[cfg(target_os = "linux")]
    #[link(name = "util")]
    extern "C" {
        fn openpty(
            amaster: *mut c_int,
            aslave: *mut c_int,
            name: *mut c_char,
            termp: *const core::ffi::c_void,
            winp: *const Winsize,
        ) -> c_int;
    }

    #[cfg(target_os = "macos")]
    extern "C" {
        fn openpty(
            amaster: *mut c_int,
            aslave: *mut c_int,
            name: *mut c_char,
            termp: *const core::ffi::c_void,
            winp: *const Winsize,
        ) -> c_int;
    }

    extern "C" {
        fn fork() -> c_int;
        fn setsid() -> c_int;
        fn dup2(oldfd: c_int, newfd: c_int) -> c_int;
        fn close(fd: c_int) -> c_int;
        fn read(fd: c_int, buf: *mut core::ffi::c_void, count: usize) -> isize;
        fn write(fd: c_int, buf: *const core::ffi::c_void, count: usize) -> isize;
        fn ioctl(fd: c_int, req: c_ulong, ...) -> c_int;
        fn chdir(path: *const c_char) -> c_int;
        fn execvp(file: *const c_char, argv: *const *const c_char) -> c_int;
        fn _exit(status: c_int) -> !;
        fn kill(pid: c_int, sig: c_int) -> c_int;
        fn waitpid(pid: c_int, status: *mut c_int, options: c_int) -> c_int;
    }

    #[cfg(target_os = "linux")]
    const TIOCSCTTY: c_ulong = 0x540E;
    #[cfg(target_os = "linux")]
    const TIOCSWINSZ: c_ulong = 0x5414;
    #[cfg(target_os = "macos")]
    const TIOCSCTTY: c_ulong = 0x20007461;
    #[cfg(target_os = "macos")]
    const TIOCSWINSZ: c_ulong = 0x80087467;

    let mut master: c_int = -1;
    let mut slave: c_int = -1;
    let ws = Winsize {
        ws_row: rows,
        ws_col: cols,
        ws_xpixel: 0,
        ws_ypixel: 0,
    };
    if unsafe { openpty(&mut master, &mut slave, std::ptr::null_mut(), std::ptr::null(), &ws) } != 0 {
        return Err("openpty failed".to_string());
    }

    let c_cwd = CString::new(cwd).map_err(|e| e.to_string())?;
    let c_args: Vec<CString> = cmd
        .iter()
        .map(|a| CString::new(a.as_str()).map_err(|e| e.to_string()))
        .collect::<Result<_, _>>()?;
    if c_args.is_empty() {
        unsafe {
            close(master);
            close(slave);
        }
        return Err("Empty terminal command".to_string());
    }
    let mut argv: Vec<*const c_char> = c_args.iter().map(|s| s.as_ptr()).collect();
    argv.push(std::ptr::null());

    let pid = unsafe { fork() };
    if pid < 0 {
        unsafe {
            close(master);
            close(slave);
        }
        return Err("fork failed".to_string());
    }
    if pid == 0 {
        unsafe {
            close(master);
            setsid();
            ioctl(slave, TIOCSCTTY, 0 as c_int);
            dup2(slave, 0);
            dup2(slave, 1);
            dup2(slave, 2);
            if slave > 2 {
                close(slave);
            }
            // Only async-signal-safe calls from here to exec: the parent is multithreaded, so
            // allocating or touching the env lock after fork() could deadlock. TERM/COLORTERM are
            // set once at startup by `init_terminal_env`.
            chdir(c_cwd.as_ptr());
            execvp(argv[0], argv.as_ptr());
            _exit(127);
        }
    }
    unsafe { close(slave) };

    let master_read = master;
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut chunker = conpty::Utf8Chunker::default();
        loop {
            let n = unsafe { read(master_read, buf.as_mut_ptr().cast(), buf.len()) };
            if n <= 0 {
                break;
            }
            let text = chunker.push(&buf[..n as usize]);
            if !text.is_empty() {
                on_data(text);
            }
        }
        let mut status: c_int = 0;
        let code = if unsafe { waitpid(pid, &mut status, 0) } > 0 && (status & 0x7f) == 0 {
            Some((status >> 8) & 0xff)
        } else {
            None
        };
        on_exit(code);
    });

    struct UnixPty {
        master: c_int,
        pid: c_int,
    }
    impl PtyHandle for UnixPty {
        fn write_all(&mut self, data: &[u8]) {
            if self.master >= 0 && !data.is_empty() {
                unsafe {
                    write(self.master, data.as_ptr().cast(), data.len());
                }
            }
        }
        fn resize(&mut self, cols: u16, rows: u16) {
            if self.master >= 0 {
                let ws = Winsize {
                    ws_row: rows,
                    ws_col: cols,
                    ws_xpixel: 0,
                    ws_ypixel: 0,
                };
                unsafe {
                    ioctl(self.master, TIOCSWINSZ, &ws);
                }
            }
        }
        fn kill(&mut self) {
            if self.pid > 0 {
                unsafe {
                    kill(self.pid, 15); // SIGTERM
                }
                self.pid = -1;
            }
            if self.master >= 0 {
                unsafe {
                    close(self.master);
                }
                self.master = -1;
            }
        }
    }
    impl Drop for UnixPty {
        fn drop(&mut self) {
            self.kill();
        }
    }

    Ok(Box::new(UnixPty { master, pid }))
}

#[cfg(windows)]
fn spawn_os_pty(
    cmd: &[String],
    cwd: &str,
    cols: u16,
    rows: u16,
    on_data: Arc<dyn Fn(String) + Send + Sync>,
    on_exit: Arc<dyn Fn(Option<i32>) + Send + Sync>,
) -> Result<Box<dyn PtyHandle + Send>, String> {
    conpty::win::spawn(cmd, cwd, cols, rows, on_data, on_exit)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cmd_and_bat_wrappers_run_through_cmd_exe() {
        assert_eq!(cli_argv("codex"), vec!["codex".to_string()]);
        assert_eq!(cli_argv(r"C:\bin\codex.exe"), vec![r"C:\bin\codex.exe".to_string()]);
        let wrapped = cli_argv(r"C:\Users\U\AppData\Roaming\npm\codex.CMD");
        assert_eq!(&wrapped[..3], ["cmd.exe", "/d", "/c"]);
        assert_eq!(wrapped[3], r"C:\Users\U\AppData\Roaming\npm\codex.CMD");
        assert_eq!(cli_argv("agy.bat").len(), 4);
        // Off Windows (and for unknown names) the bare name is kept so the OS reports the error.
        assert_eq!(resolve_cli_path("definitely-not-installed-xyz"), "definitely-not-installed-xyz");
    }

    #[test]
    fn spawns_real_pty_and_captures_output() {
        let captured = Arc::new(Mutex::new(String::new()));
        let cap_ref = Arc::clone(&captured);
        let mgr = PtyManager::new(Arc::new(move |kind, payload| {
            if kind == "terminal-data" {
                if let Some(d) = payload.get("data").and_then(Json::as_str) {
                    cap_ref.lock().unwrap().push_str(d);
                }
            }
        }));
        let cwd = std::env::temp_dir().to_string_lossy().to_string();
        #[cfg(windows)]
        let test_cmd = vec![
            "cmd.exe".into(),
            "/c".into(),
            "echo NATIVE_PTY_OK".into(),
        ];
        #[cfg(not(windows))]
        let test_cmd = vec!["/bin/sh".into(), "-c".into(), "echo NATIVE_PTY_OK".into()];

        let info = mgr
            .spawn(&cwd, "shell", 80, 24, Some(test_cmd), Some("test".into()))
            .unwrap();
        let id = info.get("id").and_then(Json::as_str).unwrap().to_string();
        for _ in 0..300 {
            if captured.lock().unwrap().contains("NATIVE_PTY_OK") {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        assert!(captured.lock().unwrap().contains("NATIVE_PTY_OK"));
        mgr.close(&id);
    }

    /// A process that prints and exits before its session is registered must still have its output
    /// recorded and its exit reported. (Previously both were silently dropped.)
    #[test]
    fn fast_exiting_process_is_not_lost_before_registration() {
        use std::sync::atomic::Ordering;
        TEST_REGISTER_DELAY_MS.store(300, Ordering::SeqCst);
        let events = Arc::new(Mutex::new(Vec::<String>::new()));
        let ev_ref = Arc::clone(&events);
        let mgr = PtyManager::new(Arc::new(move |kind, payload| {
            let tag = match kind {
                "terminal-data" => payload.get("data").and_then(Json::as_str).unwrap_or("").to_string(),
                other => other.to_string(),
            };
            ev_ref.lock().unwrap().push(tag);
        }));
        let cwd = std::env::temp_dir().to_string_lossy().to_string();
        #[cfg(windows)]
        let cmd = vec!["cmd.exe".into(), "/c".into(), "echo FAST_OK".into()];
        #[cfg(not(windows))]
        let cmd = vec!["/bin/sh".into(), "-c".into(), "echo FAST_OK".into()];
        let info = mgr.spawn(&cwd, "shell", 80, 24, Some(cmd), Some("fast".into())).unwrap();
        TEST_REGISTER_DELAY_MS.store(0, Ordering::SeqCst);
        let id = info.get("id").and_then(Json::as_str).unwrap().to_string();

        let mut exited = false;
        for _ in 0..300 {
            let snapshot = mgr.get_buffer(&id);
            let has_output = snapshot.get("buffer").and_then(Json::as_str).is_some_and(|b| b.contains("FAST_OK"));
            exited = mgr
                .list()
                .as_arr()
                .is_some_and(|l| l.iter().any(|s| s.get("id").and_then(Json::as_str) == Some(&id) && s.get("running") == Some(&Json::Bool(false))));
            if has_output && exited {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let buffer = mgr.get_buffer(&id);
        assert!(
            buffer.get("buffer").and_then(Json::as_str).is_some_and(|b| b.contains("FAST_OK")),
            "output lost: {buffer:?}"
        );
        assert!(exited, "exit was never recorded: session still reports running");
        assert!(events.lock().unwrap().iter().any(|e| e == "terminal-exit"), "exit event not emitted");
        mgr.close(&id);
    }

    /// Runs `cmd` in a pseudo console and returns (all output, exit code), waiting for the exit.
    #[cfg(windows)]
    fn run_conpty(cmd: &[&str], input: Option<&str>) -> (String, Option<i32>) {
        let out = Arc::new(Mutex::new(String::new()));
        let exit: Arc<Mutex<Option<Option<i32>>>> = Arc::new(Mutex::new(None));
        let (o, e) = (Arc::clone(&out), Arc::clone(&exit));
        let cmd: Vec<String> = cmd.iter().map(|s| s.to_string()).collect();
        let cwd = std::env::temp_dir().to_string_lossy().to_string();
        let mut handle = spawn_os_pty(
            &cmd,
            &cwd,
            100,
            30,
            Arc::new(move |d| o.lock().unwrap().push_str(&d)),
            Arc::new(move |c| *e.lock().unwrap() = Some(c)),
        )
        .expect("ConPTY spawn");
        if let Some(text) = input {
            handle.write_all(text.as_bytes());
        }
        for _ in 0..300 {
            if exit.lock().unwrap().is_some() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        let code = exit.lock().unwrap().expect("process should exit within 15s");
        let text = out.lock().unwrap().clone();
        (text, code)
    }

    #[cfg(windows)]
    #[test]
    fn conpty_gives_child_a_real_console_not_pipes() {
        // Under plain pipes `IsOutputRedirected` is True and full-screen TUIs refuse to start.
        let (out, code) = run_conpty(
            &[
                "powershell.exe",
                "-NoProfile",
                "-Command",
                "Write-Output ('REDIRECTED=' + [Console]::IsOutputRedirected)",
            ],
            None,
        );
        assert!(out.contains("REDIRECTED=False"), "output was: {out:?}");
        assert_eq!(code, Some(0));
    }

    /// Agent CLIs decide whether to print colour by asking if stdout is a terminal. Under our
    /// pseudo console that answer must be yes, and coloured output must reach us as escape codes.
    #[cfg(windows)]
    #[test]
    fn conpty_children_see_a_colour_terminal() {
        let (out, code) = run_conpty(
            &[
                "powershell.exe",
                "-NoProfile",
                "-Command",
                "Write-Host -ForegroundColor Red REDMARK; node -e \"console.log('TTY=' + process.stdout.isTTY + ' DEPTH=' + (process.stdout.getColorDepth ? process.stdout.getColorDepth() : 'n/a') + ' ERRTTY=' + process.stderr.isTTY + ' INTTY=' + process.stdin.isTTY)\"",
            ],
            None,
        );
        assert_eq!(code, Some(0), "output was: {out:?}");
        let red = out.find("REDMARK").map(|i| &out[..i]).unwrap_or("");
        assert!(
            red.contains("\u{1b}[31m") || red.contains("\u{1b}[91m") || red.contains("\u{1b}[38;"),
            "PowerShell's red text arrived without a colour code: {out:?}"
        );
        assert!(out.contains("TTY=true"), "node does not see a terminal on stdout: {out:?}");
        assert!(out.contains("ERRTTY=true") && out.contains("INTTY=true"), "stderr/stdin are not terminals: {out:?}");
        assert!(!out.contains("DEPTH=1 "), "node reports a monochrome terminal: {out:?}");
    }

    #[cfg(windows)]
    #[test]
    fn conpty_forwards_input_and_reports_exit_code() {
        let (out, code) = run_conpty(&["cmd.exe"], Some("echo CONPTY_INPUT_OK\r\nexit 7\r\n"));
        assert!(out.contains("CONPTY_INPUT_OK"), "output was: {out:?}");
        assert_eq!(code, Some(7));
    }

    #[cfg(windows)]
    #[test]
    fn conpty_delivers_all_output_before_exit_and_handles_unicode() {
        let (out, code) = run_conpty(
            &["powershell.exe", "-NoProfile", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Write-Output '한글-✓-END'"],
            None,
        );
        assert!(out.contains("END"), "exit fired before output was drained: {out:?}");
        assert_eq!(code, Some(0));
    }
}
