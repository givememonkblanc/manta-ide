//! A share is scoped to this desktop process. No PID files, persisted URLs or global reset.
use crate::json::Json;
use std::io::{BufRead, BufReader, Read};
use std::process::{Child, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};

#[derive(Default)]
pub struct Shares(Option<Running>);

struct Running {
    child: Child,
    ready: Receiver<String>,
    info: Json,
}

fn state(name: &str) -> Json {
    Json::Obj([("state".into(), Json::from(name))].into_iter().collect())
}

fn spawn(root: &str, provider: &str, target: &Json, ide_port: u16) -> Result<Running, String> {
    let port = target
        .get("port")
        .and_then(Json::as_str)
        .and_then(|v| v.parse::<u16>().ok())
        .filter(|p| *p >= 1024 && *p != ide_port)
        .ok_or("INVALID_PORT")?;
    if target.get("confirmed").and_then(Json::as_bool) != Some(true) {
        return Err("Approval required".into());
    }
    let mut command = Command::new(crate::terminal::resolve_manta_bin());
    command
        .current_dir(root)
        .args(["share", provider, "--port", &port.to_string(), "--confirm"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(email) = target.get("email").and_then(Json::as_str) {
        if email.is_empty() || email.starts_with('-') || email.len() > 200 {
            return Err("Invalid email".into());
        }
        command.args(["--email", email]);
    }
    crate::security::hide_console_window(&mut command);
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().unwrap();
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || {
        let mut line = String::new();
        if BufReader::new(stdout.take(4096))
            .read_line(&mut line)
            .is_ok()
        {
            let _ = tx.send(line);
        }
    });
    let mut info = Json::obj();
    info.insert("state".into(), Json::from("starting"));
    info.insert("provider".into(), Json::from(provider));
    info.insert("port".into(), Json::from(port as i64));
    info.insert(
        "restricted".into(),
        Json::Bool(target.get("email").and_then(Json::as_str).is_some()),
    );
    Ok(Running {
        child,
        ready: rx,
        info: Json::Obj(info),
    })
}

impl Shares {
    pub fn handle(
        &mut self,
        root: &str,
        op: &str,
        target: &Json,
        ide_port: u16,
    ) -> Result<Json, String> {
        if let Some(job) = self.0.as_mut() {
            if let Some(exit) = job.child.try_wait().map_err(|e| e.to_string())? {
                let mut err = String::new();
                if let Some(pipe) = job.child.stderr.take() {
                    let _ = pipe.take(500).read_to_string(&mut err);
                }
                self.0 = None;
                if !exit.success() && op == "status" {
                    return Err(if err.is_empty() {
                        "Share ended".into()
                    } else {
                        err
                    });
                }
            }
        }
        match op {
            "stop" => {
                if let Some(job) = self.0.as_mut() {
                    // Closing our pipe also signals shutdown when Windows or the user closes the IDE.
                    drop(job.child.stdin.take());
                    let start = Instant::now();
                    while job.child.try_wait().map_err(|e| e.to_string())?.is_none() {
                        if start.elapsed() > Duration::from_secs(6) {
                            return Err("Share is still stopping".into());
                        }
                        std::thread::sleep(Duration::from_millis(40));
                    }
                }
                self.0 = None;
            }
            "status" => {}
            "quick" | "private" => {
                if self.0.is_some() {
                    return Err("SHARE_BUSY".into());
                }
                self.0 = Some(spawn(root, op, target, ide_port)?);
            }
            _ => return Err("Unknown share action".into()),
        }
        if let Some(job) = self.0.as_mut() {
            if let Ok(line) = job.ready.try_recv() {
                if !line.is_empty() {
                    job.info = Json::parse(&line)?;
                }
            }
            return Ok(job.info.clone());
        }
        Ok(state("stopped"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn never_forward_the_ide_or_an_unconfirmed_port() {
        let mut shares = Shares::default();
        let mut request = Json::obj();
        request.insert("port".into(), Json::from("18181"));
        assert!(shares
            .handle(".", "quick", &Json::Obj(request.clone()), 9999)
            .is_err());
        request.insert("confirmed".into(), Json::Bool(true));
        assert!(shares
            .handle(".", "private", &Json::Obj(request), 18181)
            .is_err());
        assert_eq!(
            shares.handle(".", "status", &Json::Null, 0).unwrap(),
            state("stopped")
        );
    }
}
