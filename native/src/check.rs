//! Runs a verification command (tests, build, lint) inside a worktree and reports the outcome.
//! Used by the compare view to show pass/fail next to each agent's diff.

use crate::json::Json;
use crate::security::hide_console_window;
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Output kept for display: the end of the log, where failures usually are.
const MAX_OUTPUT_BYTES: usize = 16 * 1024;

pub struct CheckResult {
    pub exit_code: Option<i32>,
    pub timed_out: bool,
    pub duration_ms: u64,
    pub output: String,
}

#[cfg(unix)]
extern "C" {
    fn kill(pid: i32, sig: i32) -> i32;
}

fn shell_command(command: &str) -> Command {
    #[cfg(windows)]
    {
        let mut c = Command::new("powershell.exe");
        c.args(["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "RemoteSigned", "-Command", command]);
        hide_console_window(&mut c);
        c
    }
    #[cfg(not(windows))]
    {
        let mut c = Command::new("/bin/sh");
        c.args(["-c", command]);
        hide_console_window(&mut c);
        c
    }
}

/// Keeps the last `max` bytes of `bytes`, on a char boundary, noting that earlier output was cut.
pub fn tail_lossy(bytes: &[u8], max: usize) -> String {
    let text = String::from_utf8_lossy(bytes);
    if text.len() <= max {
        return text.into_owned();
    }
    let mut start = text.len() - max;
    while !text.is_char_boundary(start) {
        start += 1;
    }
    format!("… (earlier output cut)\n{}", &text[start..])
}

pub fn run_check(worktree: &str, command: &str, timeout: Duration) -> Result<CheckResult, String> {
    run_interruptible(worktree, command, timeout, || false)
}

pub fn run_interruptible(worktree: &str, command: &str, timeout: Duration, stopped: impl Fn() -> bool) -> Result<CheckResult, String> {
    if command.trim().is_empty() {
        return Err("Empty check command".into());
    }
    if !std::path::Path::new(worktree).is_dir() {
        return Err(format!("Worktree does not exist: {worktree}"));
    }
    let mut cmd = shell_command(command);
    cmd.current_dir(worktree)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("CI", "1")
        .env("NO_COLOR", "1");
    #[cfg(unix)]
    {
        // Own process group, so a timeout can stop the whole tree and not just the shell.
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    let started = Instant::now();
    let mut child = cmd.spawn().map_err(|e| format!("Could not start the command: {e}"))?;

    // Both pipes are drained on threads, otherwise a chatty command fills the pipe and stalls.
    let drain = |mut pipe: Box<dyn Read + Send>| {
        std::thread::spawn(move || {
            let mut all = Vec::new();
            let mut buf = [0u8; 8192];
            while let Ok(n) = pipe.read(&mut buf) {
                if n == 0 {
                    break;
                }
                all.extend_from_slice(&buf[..n]);
                // Bound memory: only the tail is ever shown.
                if all.len() > MAX_OUTPUT_BYTES * 4 {
                    let cut = all.len() - MAX_OUTPUT_BYTES * 2;
                    all.drain(..cut);
                }
            }
            all
        })
    };
    let out = drain(Box::new(child.stdout.take().unwrap()));
    let err = drain(Box::new(child.stderr.take().unwrap()));

    let mut timed_out = false;
    let status = loop {
        match child.try_wait() {
            Ok(Some(s)) => break Some(s),
            Ok(None) => {}
            Err(e) => return Err(e.to_string()),
        }
        if stopped() || started.elapsed() >= timeout {
            timed_out = true;
            #[cfg(unix)]
            unsafe {
                kill(-(child.id() as i32), 9);
            }
            #[cfg(windows)]
            {
                let mut tk = Command::new("taskkill");
                tk.args(["/T", "/F", "/PID", &child.id().to_string()])
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::null());
                hide_console_window(&mut tk);
                let _ = tk.status();
            }
            let _ = child.kill();
            break child.wait().ok();
        }
        std::thread::sleep(Duration::from_millis(25));
    };

    let mut bytes = out.join().unwrap_or_default();
    bytes.extend_from_slice(&err.join().unwrap_or_default());
    Ok(CheckResult {
        exit_code: if timed_out { None } else { status.and_then(|s| s.code()) },
        timed_out,
        duration_ms: started.elapsed().as_millis() as u64,
        output: tail_lossy(&bytes, MAX_OUTPUT_BYTES),
    })
}

pub fn run_check_json(worktree: &str, command: &str, timeout_ms: Option<u64>) -> Result<Json, String> {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(600_000).clamp(1_000, 3_600_000));
    let r = run_check(worktree, command, timeout)?;
    let mut m = Json::obj();
    m.insert("exitCode".into(), r.exit_code.map(|c| Json::from(c as i64)).unwrap_or(Json::Null));
    m.insert("timedOut".into(), Json::from(r.timed_out));
    m.insert("durationMs".into(), Json::from(r.duration_ms));
    m.insert("output".into(), Json::from(r.output));
    Ok(Json::Obj(m))
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;

    fn dir() -> String {
        std::env::temp_dir().to_string_lossy().to_string()
    }

    #[test]
    fn reports_exit_code_and_output_of_both_streams() {
        let ok = run_check(&dir(), "echo hello; echo oops >&2", Duration::from_secs(10)).unwrap();
        assert_eq!(ok.exit_code, Some(0));
        assert!(ok.output.contains("hello") && ok.output.contains("oops"));
        let bad = run_check(&dir(), "echo failing; exit 3", Duration::from_secs(10)).unwrap();
        assert_eq!(bad.exit_code, Some(3));
        assert!(!bad.timed_out);
    }

    #[test]
    fn runs_in_the_worktree_directory() {
        let d = std::env::temp_dir().join(format!("manta-check-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let r = run_check(d.to_str().unwrap(), "pwd", Duration::from_secs(10)).unwrap();
        let real = std::fs::canonicalize(&d).unwrap();
        assert!(r.output.trim().ends_with(real.file_name().unwrap().to_str().unwrap()), "{}", r.output);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn timeout_kills_the_whole_process_tree() {
        let started = Instant::now();
        // The shell forks a long sleep; killing only the shell would leave the pipe open for 30 s.
        let r = run_check(&dir(), "sleep 30 & sleep 30", Duration::from_millis(300)).unwrap();
        assert!(r.timed_out);
        assert_eq!(r.exit_code, None);
        assert!(started.elapsed() < Duration::from_secs(10), "took {:?}", started.elapsed());
    }

    #[test]
    fn keeps_only_the_tail_of_huge_output() {
        let r = run_check(&dir(), "yes line | head -c 400000; echo THE_END", Duration::from_secs(20)).unwrap();
        assert!(r.output.contains("THE_END"));
        assert!(r.output.len() < MAX_OUTPUT_BYTES + 100);
        assert!(r.output.starts_with("… (earlier output cut)"));
    }

    #[test]
    fn rejects_empty_command_and_missing_directory() {
        assert!(run_check(&dir(), "  ", Duration::from_secs(1)).is_err());
        assert!(run_check("/definitely/not/here", "true", Duration::from_secs(1)).is_err());
    }
}
