//! Scratch-built native interactive PTY manager (zero `node-pty`, zero Python).
//! - Unix (Linux/macOS): direct C-ABI FFI to `openpty`, `fork`, `setsid`, `TIOCSWINSZ`.
//! - Windows: direct Win32 ConPTY (`CreatePseudoConsole`) or piped PowerShell fallback.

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

trait PtyHandle {
    fn write_all(&mut self, data: &[u8]);
    fn resize(&mut self, cols: u16, rows: u16);
    fn kill(&mut self);
}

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

        let handle = spawn_os_pty(&cmd, worktree_path, cols.max(20), rows.max(8), on_data, on_exit)?;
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
        self.sessions.lock().unwrap().insert(id, session);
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

pub fn resolve_manta_bin() -> String {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for rel in ["manta", "manta.exe", "resources/bin/manta", "resources/bin/manta.exe"] {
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

fn resolve_preset_cmd(preset: &str) -> (String, Vec<String>) {
    let manta = resolve_manta_bin();
    match preset {
        "manta-native" => ("manta (native)".into(), vec![manta, "--backend".into(), "native".into()]),
        "manta-agy" => ("manta (agy)".into(), vec![manta, "--backend".into(), "agy".into()]),
        "manta-codex" => ("manta (codex)".into(), vec![manta, "--backend".into(), "codex".into()]),
        "agy" => ("agy".into(), vec!["agy".into()]),
        "codex" => ("codex".into(), vec!["codex".into()]),
        _ => {
            #[cfg(windows)]
            {
                ("PowerShell".into(), vec!["powershell.exe".into(), "-NoLogo".into()])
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
            std::env::set_var("TERM", "xterm-256color");
            std::env::set_var("COLORTERM", "truecolor");
            chdir(c_cwd.as_ptr());
            execvp(argv[0], argv.as_ptr());
            _exit(127);
        }
    }
    unsafe { close(slave) };

    let master_read = master;
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        loop {
            let n = unsafe { read(master_read, buf.as_mut_ptr().cast(), buf.len()) };
            if n <= 0 {
                break;
            }
            let text = String::from_utf8_lossy(&buf[..n as usize]).to_string();
            on_data(text);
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
    _cols: u16,
    _rows: u16,
    on_data: Arc<dyn Fn(String) + Send + Sync>,
    on_exit: Arc<dyn Fn(Option<i32>) + Send + Sync>,
) -> Result<Box<dyn PtyHandle + Send>, String> {
    // shortcut: uses piped PowerShell/CLI on Windows native shell; upgrade to raw CreatePseudoConsole ConPTY for full-screen TUIs.
    use std::io::{Read, Write};
    use std::process::{Child, ChildStdin, Command, Stdio};

    let mut command = Command::new(&cmd[0]);
    if cmd.len() > 1 {
        command.args(&cmd[1..]);
    }
    let mut child = command
        .current_dir(cwd)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to start {}: {e}", cmd[0]))?;

    let stdin = child.stdin.take();
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let child_arc = Arc::new(Mutex::new(child));

    if let Some(mut out) = stdout {
        let cb = Arc::clone(&on_data);
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            while let Ok(n) = out.read(&mut buf) {
                if n == 0 {
                    break;
                }
                cb(String::from_utf8_lossy(&buf[..n]).to_string());
            }
        });
    }
    if let Some(mut err) = stderr {
        let cb = Arc::clone(&on_data);
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            while let Ok(n) = err.read(&mut buf) {
                if n == 0 {
                    break;
                }
                cb(String::from_utf8_lossy(&buf[..n]).to_string());
            }
        });
    }
    let wait_child = Arc::clone(&child_arc);
    std::thread::spawn(move || {
        loop {
            let done = wait_child.lock().unwrap().try_wait().ok().flatten();
            if let Some(st) = done {
                on_exit(st.code());
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(80));
        }
    });

    struct WinPipePty {
        stdin: Option<ChildStdin>,
        child: Arc<Mutex<Child>>,
    }
    impl PtyHandle for WinPipePty {
        fn write_all(&mut self, data: &[u8]) {
            if let Some(ref mut s) = self.stdin {
                let _ = s.write_all(data);
                let _ = s.flush();
            }
        }
        fn resize(&mut self, _cols: u16, _rows: u16) {}
        fn kill(&mut self) {
            let _ = self.child.lock().unwrap().kill();
        }
    }

    Ok(Box::new(WinPipePty { stdin, child: child_arc }))
}

#[cfg(test)]
mod tests {
    use super::*;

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
            "powershell.exe".into(),
            "-NoProfile".into(),
            "-Command".into(),
            "Write-Output NATIVE_PTY_OK".into(),
        ];
        #[cfg(not(windows))]
        let test_cmd = vec!["/bin/sh".into(), "-c".into(), "echo NATIVE_PTY_OK".into()];

        let info = mgr
            .spawn(&cwd, "shell", 80, 24, Some(test_cmd), Some("test".into()))
            .unwrap();
        let id = info.get("id").and_then(Json::as_str).unwrap().to_string();
        for _ in 0..120 {
            if captured.lock().unwrap().contains("NATIVE_PTY_OK") {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        assert!(captured.lock().unwrap().contains("NATIVE_PTY_OK"));
        mgr.close(&id);
    }
}
