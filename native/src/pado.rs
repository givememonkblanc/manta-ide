//! Pado — the groupware the agents work in: orders, approvals, who is in, what was accepted.
//!
//! The records are kept by the `pado` command (it ships beside `manta`), in a private store
//! outside every project. The IDE never reads that store itself: it asks `pado api <path>`,
//! the same data the pado web page shows, and gets one JSON answer per question. No port stays
//! open for this.

use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

use crate::json::Json;
use crate::security::hide_console_window;

/// `pado` sits next to `manta`; failing that, whatever the PATH finds.
pub fn resolve_pado_bin() -> String {
    let manta = crate::terminal::resolve_manta_bin();
    let p = Path::new(&manta);
    if let (Some(dir), Some(name)) = (p.parent(), p.file_name().and_then(|n| n.to_str())) {
        let sibling = dir.join(name.replace("manta", "pado").replace("rustcode", "pado"));
        if sibling.is_file() {
            return sibling.to_string_lossy().to_string();
        }
    }
    "pado".to_string()
}

/// One question to pado. `query` is `key=value` lines; `body`, when given, makes it a change.
pub fn api(path: &str, query: &str, body: Option<&str>) -> Result<Json, String> {
    if !path.starts_with("/api/") || path.contains(char::is_whitespace) {
        return Err("only `/api/...` can be asked".to_string());
    }
    let mut cmd = Command::new(resolve_pado_bin());
    cmd.arg("api").arg(path);
    for kv in query.lines().filter(|l| l.contains('=')) {
        cmd.arg("--query").arg(kv);
    }
    if body.is_some() {
        cmd.arg("--post").arg("-");
    }
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    hide_console_window(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            "pado is not installed on this computer. It ships with the Manta CLI — update Manta."
                .to_string()
        } else {
            format!("Could not run pado: {e}")
        }
    })?;
    if let Some(mut stdin) = child.stdin.take() {
        if let Some(b) = body {
            let _ = stdin.write_all(b.as_bytes());
        }
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    let text = String::from_utf8_lossy(&out.stdout);
    let parsed = Json::parse(text.trim());
    if !out.status.success() {
        // A refusal comes back as `{"error": "..."}` on standard output.
        if let Ok(Json::Obj(o)) = &parsed {
            if let Some(Json::Str(e)) = o.get("error") {
                return Err(e.clone());
            }
        }
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err.contains("unrecognized subcommand") {
            "This pado is too old for the IDE. Update Manta.".to_string()
        } else if err.is_empty() {
            text.trim().chars().take(300).collect()
        } else {
            err.chars().take(300).collect()
        });
    }
    parsed.map_err(|_| "pado answered with something that is not JSON".to_string())
}

/// The command that shows a held session's live screen in a terminal.
pub fn attach_cmd(name: &str) -> Result<Vec<String>, String> {
    let ok = name.starts_with("pado-")
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
    if !ok {
        return Err("not a pado session".to_string());
    }
    Ok(vec![
        resolve_pado_bin(),
        "session".into(),
        "attach".into(),
        name.into(),
    ])
}

const FAILED: &str = "Pado command failed. Check the paired CLI installation.";

pub(crate) fn cli(cwd: &str, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new(resolve_pado_bin());
    cmd.args(["--cwd", cwd])
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    crate::security::hide_console_window(&mut cmd);
    let mut child = cmd.spawn().map_err(|_| FAILED)?;
    let out = child.stdout.take().unwrap();
    let (tx, rx) = std::sync::mpsc::channel();
    const LIMIT: u64 = 8 * 1024 * 1024;
    std::thread::spawn(move || {
        let mut buf = String::new();
        let _ = tx.send(out.take(LIMIT + 1).read_to_string(&mut buf).map(|_| buf));
    });
    let start = std::time::Instant::now();
    let timeout = Duration::from_secs(12);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) => return Err(FAILED.into()),
            Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(25)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(FAILED.into());
            }
        }
    }
    let out = rx
        .recv_timeout(timeout.saturating_sub(start.elapsed()))
        .map_err(|_| FAILED)?
        .map_err(|_| FAILED)?;
    if out.len() as u64 > LIMIT {
        return Err(FAILED.into());
    }
    Ok(out.trim().to_owned())
}

pub fn help_index(name: &str) -> Result<Json, String> {
    let raw = if name.is_empty() {
        cli(".", &["control", "catalog"])?
    } else {
        if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') || name.starts_with('-') {
            return Err("Invalid agent name".into());
        }
        cli(".", &["control", "commands", name])?
    };
    Json::parse(&raw)
}

/// Execute only Pado's typed foreground lifecycle. The caller validates the worktree.
/// Prompts never pass through the terminal or shell.
pub fn foreground(
    cwd: &str,
    action: &str,
    id: &str,
    agent: &str,
    access: &str,
    message: &str,
) -> Result<Json, String> {
    if action == "list" {
        return Json::parse(&cli(cwd, &["control", "list"])?);
    }
    let valid = |s: &str| {
        !s.is_empty()
            && s.len() <= 100
            && !s.starts_with('-')
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
    };
    if !valid(id) {
        return Err("Invalid Pado task".into());
    }
    if action == "snapshot" {
        return crate::chat::work_snapshot(Path::new(cwd));
    }
    if action == "history" {
        let raw = cli(cwd, &["session", "history", id])?;
        let rows = raw.lines().map(|line| {
            let Json::Obj(mut row) = Json::parse(line)? else {
                return Err("Invalid Pado journal".to_string());
            };
            row.retain(|k, _| matches!(k.as_str(), "number" | "engine" | "request" | "reply" | "succeeded" | "review"));
            Ok(Json::Obj(row))
        }).collect::<Result<Vec<_>, String>>()?;
        return Ok(Json::Arr(rows));
    }
    if matches!(action, "status" | "evidence" | "stop") {
        return Json::parse(&cli(cwd, &["control", action, id])?);
    }
    let node = action == "verify-node";
    let action = if node { "verify" } else { action };
    if node && access != "read" {
        return Err("Review is read-only".into());
    }
    let mut cmd = Command::new(resolve_pado_bin());
    if !matches!(action, "start" | "resume" | "switch" | "verify")
        || !valid(agent)
        || !matches!(access, "read" | "write")
        || (action == "verify" && access == "write")
        || message.len() > 48000
    {
        return Err("Invalid Pado request".into());
    }
    cmd.args(["--cwd", cwd, "control", action, id, "--engine", agent]);
    if node {
        cmd.args(["--check", "node-test"]);
    }
    if access == "write" {
        cmd.arg("--write");
    }
    if action != "verify" {
        if message.trim().is_empty() {
            return Err("Empty request".into());
        }
        cmd.arg("-").stdin(Stdio::piped());
    } else {
        cmd.stdin(Stdio::null());
    }
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    hide_console_window(&mut cmd);
    let mut child = cmd.spawn().map_err(|_| FAILED)?;
    let message = message.to_owned();
    if let Some(mut stdin) = child.stdin.take() {
        std::thread::spawn(move || {
            let _ = stdin.write_all(message.as_bytes());
        });
    }
    let out = child.wait_with_output().map_err(|_| FAILED)?;
    let text = String::from_utf8_lossy(&out.stdout);
    if !out.status.success() {
        // Agent stderr may contain account details. Do not echo it to the renderer.
        let err = String::from_utf8_lossy(&out.stderr);
        if action == "verify" && !text.trim().is_empty() {
            return Err(text.chars().take(4000).collect());
        }
        return Err(if err.contains("turn stopped") {
            "Pado stopped this task. Check any partial changes."
        } else if err.contains("previous worker changed") {
            "Task changed. Refresh and select the worker again."
        } else if err.contains("session has a turn") {
            "A turn is already running for this task."
        } else if err.contains("no changes to verify") {
            "There are no changes to verify."
        } else {
            "Pado could not finish. Check the agent login, CLI version and file permissions."
        }
        .into());
    }
    Ok(Json::from(text.chars().take(64000).collect::<String>()))
}

#[cfg(test)]
mod foreground_tests {
    use super::*;
    #[test]
    fn rejects_shell_options_and_unrecognized_actions() {
        for (action, id, agent, access) in [
            ("stop", "../bad", "", ""),
            ("arbitrary", "work", "pi", "read"),
            ("start", "work", "--help", "read"),
            ("switch", "work", "pi", "unrestricted"),
            ("verify", "work", "codex", "write"),
        ] {
            assert!(foreground(".", action, id, agent, access, "test").is_err());
        }
    }
}
