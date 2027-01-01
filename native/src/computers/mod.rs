//! Linux agent desktops. Only Git archives go into guests. No host mounts, port
//! publishing, credential forwarding or host-side command strings.
mod channel;
use crate::{
    git,
    json::Json,
    security::{generate_token, hide_console_window, write_private_file},
};
use channel::Channel;
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::PathBuf,
    process::{Command, Stdio},
    sync::{Arc, Mutex},
};

const IMAGE: &str = "manta-desktop:1";
const WORKER: &str = include_str!("desktop.py");
const BUILD: &str = include_str!("Dockerfile");
type ResultJ = Result<Json, String>;

fn docker() -> Command {
    let mut cmd =
        Command::new(std::env::var_os("MANTA_DOCKER_BIN").unwrap_or_else(|| "docker".into()));
    hide_console_window(&mut cmd);
    cmd
}

fn call(args: &[&str], data: Option<&str>) -> Result<String, String> {
    let mut child = docker()
        .args(args)
        .stdin(if data.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Docker: {e}"))?;
    let write = data.map(|s| child.stdin.take().unwrap().write_all(s.as_bytes()));
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if !out.status.success() {
        let msg = if out.stderr.is_empty() {
            out.stdout
        } else {
            out.stderr
        };
        return Err(
            String::from_utf8_lossy(&msg[msg.len().saturating_sub(1400)..])
                .trim()
                .into(),
        );
    }
    write.transpose().map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&out.stdout).trim().into())
}
fn field<'a>(q: &'a Json, k: &str) -> &'a str {
    q.get(k).and_then(Json::as_str).unwrap_or("")
}
fn number(q: &Json, k: &str) -> i64 {
    q.get(k).and_then(Json::as_i64).unwrap_or(0)
}
fn valid_id(id: &str) -> bool {
    id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit())
}

fn validate(q: &Json) -> Result<(), String> {
    let name = field(q, "name");
    if name.trim().is_empty()
        || name.chars().count() > 40
        || name.chars().any(char::is_control)
        || !matches!(
            field(q, "agent"),
            "shell" | "editor" | "browser" | "claude" | "codex" | "opencode"
        )
        || !(1..=8).contains(&number(q, "cpu"))
        || !(512..=16384).contains(&number(q, "memory"))
    {
        return Err("Invalid desktop configuration".into());
    }
    Ok(())
}

fn seed(id: &str, path: &str, sha: &str, task: &str) -> Result<(), String> {
    call(
        &["exec", "-i", id, "tee", "/home/node/.desktop.py"],
        Some(WORKER),
    )?;
    if !task.trim().is_empty() {
        call(
            &["exec", "-i", id, "tee", "/home/node/.assignment"],
            Some(task),
        )?;
    }
    let mut git = Command::new("git");
    hide_console_window(&mut git);
    let mut archive = git
        .current_dir(path)
        .args(["archive", "--format=tar", sha])
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let result = docker()
        .args([
            "exec",
            "-i",
            id,
            "python3",
            "/home/node/.desktop.py",
            "init",
        ])
        .stdin(archive.stdout.take().unwrap())
        .output();
    let status = archive.wait().map_err(|e| e.to_string())?;
    let out = result.map_err(|e| e.to_string())?;
    if !out.status.success() || !status.success() {
        return Err(format!(
            "Could not copy Git snapshot. {}",
            String::from_utf8_lossy(&out.stderr)
        ));
    }
    Ok(())
}

// Never unpack an archive or apply a guest-generated patch on the host.
fn transfer(root: &str, rel: &str, q: &Json) -> ResultJ {
    if rel.contains(['\\', ':'])
        || rel.chars().any(char::is_control)
        || rel.split('/').any(|s| {
            s.is_empty() || s.ends_with(['.', ' ']) || s.eq_ignore_ascii_case(".git") || {
                let name = s
                    .split('.')
                    .next()
                    .unwrap_or("")
                    .trim_end()
                    .to_ascii_uppercase();
                matches!(name.as_str(), "CON" | "AUX" | "PRN" | "NUL" | "GIT~1")
                    || (name.len() == 4
                        && (name.starts_with("COM") || name.starts_with("LPT"))
                        && name.as_bytes()[3].is_ascii_digit())
            }
        })
    {
        return Err("Unsafe file name".into());
    }
    let path = crate::security::safe_resolve_inside(root.as_ref(), rel)?;
    let mut check = PathBuf::from(root);
    for part in rel.split('/') {
        check.push(part);
        if fs::symlink_metadata(&check).is_ok_and(|m| m.is_symlink()) {
            return Err("Link blocked".into());
        }
    }
    let before = match fs::metadata(&path) {
        Ok(m) if m.is_file() && m.len() <= 262144 => {
            let data = fs::read_to_string(&path).map_err(|e| e.to_string())?;
            if data.contains('\0') {
                return Err("Binary file".into());
            }
            Json::Str(data)
        }
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Json::Null,
        _ => return Err("Expected a small UTF-8 file".into()),
    };
    if field(q, "op") == "local" {
        return Ok(before);
    }
    if q.get("before") != Some(&before) {
        return Err("Host file changed. Compare again.".into());
    }
    let text = q.get("text").and_then(Json::as_str).ok_or("Missing text")?;
    if text.len() > 262144 || text.contains('\0') {
        return Err("Unsupported text".into());
    }
    if before == Json::Null {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(path)
            .and_then(|mut f| f.write_all(text.as_bytes()))
            .map_err(|e| e.to_string())?;
    } else {
        git::write_file_safe(root, rel, text)?;
    }
    Ok(Json::Bool(true))
}

type Stream = Arc<Mutex<Option<Channel>>>;
pub struct Computers {
    dir: PathBuf,
    // Only ids returned by Docker for this app profile may be managed.
    known: Mutex<BTreeMap<String, Json>>,
    streams: Mutex<BTreeMap<String, Stream>>,
    lifecycle: Mutex<()>,
}
impl Computers {
    pub fn new(dir: PathBuf) -> Self {
        Self {
            dir,
            known: Mutex::default(),
            streams: Mutex::default(),
            lifecycle: Mutex::default(),
        }
    }

    fn owner(&self) -> Result<String, String> {
        let file = self.dir.join("computers-id");
        let id = if file.exists() {
            fs::read_to_string(file).map_err(|e| e.to_string())?
        } else {
            let id = generate_token();
            write_private_file(&file, &id)?;
            id
        };
        if !valid_id(&id) {
            return Err("Invalid desktop profile".into());
        }
        Ok(format!("io.manta.owner={id}"))
    }

    fn list(&self) -> ResultJ {
        let rows = call(
            &[
                "ps",
                "-a",
                "--no-trunc",
                "--filter",
                &format!("label={}", self.owner()?),
                "--format",
                r#"{{.ID}} {{.State}} {{.Label "io.manta.spec"}}"#,
            ],
            None,
        )?;
        let mut known = BTreeMap::new();
        for row in rows.lines() {
            let mut fields = row.splitn(3, ' ');
            let (Some(id), Some(state), Some(spec)) = (fields.next(), fields.next(), fields.next())
            else {
                continue;
            };
            let Ok(Json::Obj(mut meta)) = Json::parse(spec) else {
                continue;
            };
            if !valid_id(id) {
                continue;
            }
            meta.insert("id".into(), Json::from(id));
            meta.insert("state".into(), Json::from(state));
            known.insert(id.to_owned(), Json::Obj(meta));
        }
        self.streams.lock().unwrap().retain(|id, _| {
            known
                .get(id)
                .is_some_and(|m| field(m, "state") == "running")
        });
        let mut reply = Json::obj();
        reply.insert(
            "machines".into(),
            Json::Arr(known.values().cloned().collect()),
        );
        *self.known.lock().unwrap() = known;
        let installed = call(&["image", "ls", "-q", IMAGE], None)?;
        reply.insert("ready".into(), Json::Bool(!installed.is_empty()));
        Ok(Json::Obj(reply))
    }

    fn launch(&self, spec: &Json, image: &str, copy: bool, task: &str) -> ResultJ {
        validate(spec)?;
        let cap = number(spec, "memory");
        let limit = format!("{cap}m");
        let network = if spec.get("online").and_then(Json::as_bool) == Some(true) {
            "bridge"
        } else {
            "none"
        };
        let id = call(
            &[
                "create",
                "--init",
                "--name",
                &format!("manta-{}", &generate_token()[..12]),
                "--label",
                &self.owner()?,
                "--label",
                &format!("io.manta.spec={}", spec.stringify()),
                "--network",
                network,
                "--cap-drop=ALL",
                "--security-opt=no-new-privileges",
                "--user",
                "1000:1000",
                "--pids-limit",
                "384",
                "--memory",
                &limit,
                "--memory-swap",
                &limit,
                "--cpus",
                &number(spec, "cpu").to_string(),
                "--shm-size",
                "192m",
                "--tmpfs",
                "/tmp:rw,nosuid,nodev,size=192m,mode=1777",
                "-e",
                &format!("MANTA_NAME={}", field(spec, "name")),
                "-e",
                &format!("MANTA_AGENT={}", field(spec, "agent")),
                "--entrypoint",
                "python3",
                image,
                "-c",
                WORKER,
                "start",
            ],
            None,
        )?;
        if !valid_id(&id) {
            return Err("Unexpected Docker response".into());
        }
        if !copy {
            let setup = call(&["start", &id], None)
                .and_then(|_| seed(&id, field(spec, "path"), field(spec, "head"), task));
            if let Err(e) = setup {
                let _ = call(&["rm", "-f", &id], None);
                return Err(e);
            }
        }
        Ok(Json::from(id))
    }

    fn stream(&self, id: &str, q: &Json) -> ResultJ {
        let slot = self
            .streams
            .lock()
            .unwrap()
            .entry(id.to_owned())
            .or_default()
            .clone();
        let mut guard = slot.lock().unwrap();
        if guard.is_none() {
            *guard = Some(Channel::open(id)?);
        }
        let res = guard.as_mut().unwrap().send(q);
        if res.is_err() {
            *guard = None;
        }
        res
    }

    pub fn handle(&self, q: &Json, repos: &[String]) -> ResultJ {
        let op = field(q, "op");
        let id = field(q, "id");
        if matches!(
            op,
            "frame" | "open" | "input" | "files" | "read" | "snapshot" | "detach"
        ) {
            if op == "detach" {
                self.streams.lock().unwrap().remove(id);
                return Ok(Json::Null);
            }
            if !self
                .known
                .lock()
                .unwrap()
                .get(id)
                .is_some_and(|m| field(m, "state") == "running")
            {
                return Err("Desktop is not running".into());
            }
            if q.stringify().len() > 65536 {
                return Err("Input too long".into());
            }
            return self.stream(id, q);
        }
        let _lock = self.lifecycle.lock().unwrap();
        match op {
            "list" => return self.list(),
            // Only on explicit user action. Never restart a daemon from a poll.
            "startDocker" | "restartDocker" => {
                if op == "restartDocker" && call(&["info", "--format", "{{.ServerVersion}}"], None).is_ok() {
                    return self.list();
                }
                let action = if op == "startDocker" { "start" } else { "restart" };
                // Docker Desktop outlives its CLI. Piped output inherited by
                // the GUI can keep wait_with_output waiting after the CLI exits.
                let mut child = docker().args(["desktop", action, "--timeout", "85"])
                    .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
                    .spawn().map_err(|e| format!("Docker Desktop: {e}"))?;
                let deadline = std::time::Instant::now() + std::time::Duration::from_secs(90);
                loop {
                    if child.try_wait().map_err(|e| e.to_string())?.is_some() {
                        break;
                    }
                    if std::time::Instant::now() >= deadline {
                        let _ = child.kill();
                        let _ = child.wait();
                        return Err("Docker Desktop startup timed out".into());
                    }
                    std::thread::sleep(std::time::Duration::from_millis(250));
                }
                return self.list();
            }
            "prepare" => {
                call(&["build", "-t", IMAGE, "-"], Some(BUILD))?;
                return self.list();
            }
            "create" => {
                validate(q)?;
                let path = field(q, "path");
                let (root, is_git) = git::resolve_workspace_path(path)?;
                if !is_git
                    || !repos
                        .iter()
                        .any(|p| crate::security::canonical_path(p.as_ref()) == root)
                    || !git::list_repo_state(&root.to_string_lossy()).is_some_and(|r| {
                        r.get("worktrees")
                            .and_then(Json::as_arr)
                            .is_some_and(|trees| trees.iter().any(|t| field(t, "path") == path))
                    })
                {
                    return Err("Choose a Git worktree in this workspace".into());
                }
                let head = git::run_git(path.as_ref(), &["rev-parse", "--verify", "HEAD"])?;
                let mut meta = Json::obj();
                for key in ["name", "agent", "cpu", "memory", "online", "path"] {
                    if let Some(v) = q.get(key) {
                        meta.insert(key.to_string(), v.clone());
                    }
                }
                meta.insert("head".into(), Json::from(head.trim()));
                let task = field(q, "task");
                if task.len() > 16384 || task.contains('\0') {
                    return Err("Invalid assignment".into());
                }
                return self.launch(&Json::Obj(meta), IMAGE, false, task);
            }
            _ => {}
        }
        let spec = self
            .known
            .lock()
            .unwrap()
            .get(id)
            .cloned()
            .ok_or("Unknown desktop")?;
        if matches!(op, "local" | "save") {
            let path = field(&spec, "path");
            let (root, is_git) = git::resolve_workspace_path(path)?;
            if !is_git
                || !repos
                    .iter()
                    .any(|p| crate::security::canonical_path(p.as_ref()) == root)
            {
                return Err("Project is no longer open".into());
            }
            let rel = field(q, "file");
            return transfer(path, rel, q);
        }
        self.streams.lock().unwrap().remove(id);
        match op {
            "pause" | "unpause" | "start" => {
                call(&[op, id], None)?;
            }
            "stop" => {
                call(&["stop", "-t", "3", id], None)?;
            }
            "remove" => {
                let image = call(&["inspect", "--format", "{{.Config.Image}}", id], None)?;
                call(&["rm", id], None)?;
                if image.strip_prefix("manta-copy:").is_some_and(|tag| {
                    tag.len() == 16 && tag.bytes().all(|b| b.is_ascii_hexdigit())
                }) {
                    call(&["image", "rm", &image], None)?;
                }
            }
            "clone" => {
                if !matches!(field(&spec, "state"), "exited" | "created") {
                    return Err("Stop before copying".into());
                }
                let mut next = spec.as_obj().unwrap().clone();
                next.remove("id");
                next.remove("state");
                next.insert("name".into(), Json::from(field(q, "name")));
                let meta = Json::Obj(next);
                validate(&meta)?;
                let tag = format!("manta-copy:{}", &generate_token()[..16]);
                call(&["commit", id, &tag], None)?;
                let result = self.launch(&meta, &tag, true, "");
                if result.is_err() {
                    let _ = call(&["image", "rm", &tag], None);
                }
                return result;
            }
            _ => return Err("Unknown computer operation".into()),
        }
        Ok(Json::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn review_checks_paths_and_host_snapshot() {
        let root = std::env::temp_dir().join(generate_token());
        std::fs::create_dir(&root).unwrap();
        let dir = root.to_str().unwrap();
        let read = Json::parse(r#"{"op":"local"}"#).unwrap();
        for rel in [
            "../escape",
            "C:/escape",
            ".git/config",
            "x/.GIT/info",
            "a\\b",
            "AUX.txt",
            "x/NUL",
            "a.",
        ] {
            assert!(transfer(dir, rel, &read).is_err(), "{rel}");
        }
        let file = "src/test.txt";
        let create = Json::parse(r#"{"op":"save","before":null,"text":"first"}"#).unwrap();
        assert!(transfer(dir, file, &create).is_ok());
        assert!(transfer(dir, file, &create).is_err());
        let save = Json::parse(r#"{"op":"save","before":"first","text":"second"}"#).unwrap();
        assert!(transfer(dir, file, &save).is_ok());
        assert!(transfer(dir, file, &save).is_err());
        assert_eq!(transfer(dir, file, &read).unwrap().as_str(), Some("second"));
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn rejects_foreign_ids_and_untrusted_specs() {
        let manager = Computers::new(PathBuf::new());
        for op in [
            "stop", "start", "pause", "clone", "remove", "input", "read", "frame",
        ] {
            let mut q = Json::obj();
            q.insert("op".into(), Json::from(op));
            q.insert("id".into(), Json::from("not-owned"));
            assert!(manager.handle(&Json::Obj(q), &[]).is_err());
        }
        let ok = r#"{"name":"Alpha","agent":"codex","memory":1024,"cpu":2}"#;
        assert!(validate(&Json::parse(ok).unwrap()).is_ok());
        for bad in [
            ok.replace("codex", "sh -c"),
            ok.replace("1024", "32"),
            ok.replace("Alpha", ""),
        ] {
            assert!(validate(&Json::parse(&bad).unwrap()).is_err())
        }
    }
}
