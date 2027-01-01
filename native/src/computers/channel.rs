//! A single ordered request stream per visible desktop. No VNC port or guest listener.
use super::Json;
use std::io::{BufRead, BufReader, Read, Write};
use std::process::{Child, Stdio};
use std::sync::mpsc::{sync_channel, Receiver};
use std::time::Duration;

pub struct Channel {
    child: Child,
    frames: Receiver<String>,
}
impl Drop for Channel {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

impl Channel {
    pub fn open(mut docker: std::process::Command, id: &str) -> Result<Self, String> {
        let mut child = docker
            .args([
                "exec",
                "-i",
                id,
                "python3",
                "-u",
                "-c",
                super::WORKER,
                "serve",
            ])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| e.to_string())?;
        let mut reader = BufReader::new(child.stdout.take().unwrap());
        let (tx, frames) = sync_channel(1);
        std::thread::spawn(move || loop {
            let mut line = String::new();
            if reader
                .by_ref()
                .take(3_000_000)
                .read_line(&mut line)
                .is_err()
                || !line.ends_with('\n')
                || tx.send(line).is_err()
            {
                break;
            }
        });
        Ok(Self { child, frames })
    }

    pub fn send(&mut self, request: &Json) -> Result<Json, String> {
        writeln!(
            self.child.stdin.as_mut().unwrap(),
            "{}",
            request.stringify()
        )
        .map_err(|e| e.to_string())?;
        let line = self
            .frames
            .recv_timeout(Duration::from_secs(8))
            .map_err(|_| "Desktop not ready")?;
        let reply = Json::parse(&line)?;
        if let Some(err) = reply.get("error").and_then(Json::as_str) {
            return Err(err.to_string());
        }
        reply
            .get("data")
            .cloned()
            .ok_or_else(|| "Invalid worker response".into())
    }
}
