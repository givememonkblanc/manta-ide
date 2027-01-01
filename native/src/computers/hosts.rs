//! One Docker client per saved SSH destination. Never switch global contexts.
use super::*;
use std::{
    io::Read,
    process::{Child, Output},
    time::Duration,
};

pub(super) fn finish(mut child: Child, data: Option<&str>, seconds: u64) -> Result<Output, String> {
    // Read both pipes while the client is alive. A dead SSH peer must not
    // indefinitely block the host lock, even during stdin upload.
    let mut stdout = child.stdout.take().unwrap();
    let mut stderr = child.stderr.take().unwrap();
    let output = std::thread::spawn(move || {
        let mut buf = vec![];
        stdout.read_to_end(&mut buf)?;
        Ok::<_, std::io::Error>(buf)
    });
    let errors = std::thread::spawn(move || {
        let mut buf = vec![];
        stderr.read_to_end(&mut buf)?;
        Ok::<_, std::io::Error>(buf)
    });
    let writer = data.map(|s| {
        let mut stdin = child.stdin.take().unwrap();
        let bytes = s.to_owned();
        std::thread::spawn(move || stdin.write_all(bytes.as_bytes()))
    });
    let deadline = std::time::Instant::now() + Duration::from_secs(seconds);
    let status = loop {
        if let Some(s) = child.try_wait().map_err(|e| e.to_string())? {
            break s;
        }
        if std::time::Instant::now() >= deadline {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Docker connection timed out".into());
        }
        std::thread::sleep(Duration::from_millis(25));
    };
    if let Some(w) = writer {
        let result = w.join().map_err(|_| "Docker write failed")?;
        if status.success() {
            result.map_err(|e| e.to_string())?;
        }
    }
    let stdout = output
        .join()
        .map_err(|_| "Docker read failed")?
        .map_err(|e| e.to_string())?;
    let stderr = errors
        .join()
        .map_err(|_| "Docker read failed")?
        .map_err(|e| e.to_string())?;
    Ok(Output {
        status,
        stdout,
        stderr,
    })
}

fn alias_ok(alias: &str) -> bool {
    alias.len() <= 128
        && alias
            .as_bytes()
            .first()
            .is_some_and(|c| c.is_ascii_alphanumeric())
        && alias
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}

fn settings(q: &Json) -> Result<Json, String> {
    let alias = field(q, "alias");
    let name = field(q, "name").trim();
    if !alias_ok(alias)
        || name.is_empty()
        || name.chars().count() > 40
        || name.chars().any(char::is_control)
        || !matches!(field(q, "kind"), "pc" | "server")
    {
        return Err("Expected a device name and an SSH host alias".into());
    }
    let mut row = Json::obj();
    row.insert("name".into(), Json::from(name));
    row.insert("alias".into(), Json::from(alias));
    row.insert("kind".into(), Json::from(field(q, "kind")));
    Ok(Json::Obj(row))
}

struct Host {
    engine: Arc<Engine>,
    info: Json,
    enabled: bool,
}
impl Host {
    fn persist(&self, enabled: bool) -> Result<(), String> {
        let mut data = self.info.as_obj().unwrap().clone();
        data.insert("enabled".into(), Json::Bool(enabled));
        write_private_file(
            &self.engine.dir.join("host.json"),
            &Json::Obj(data).stringify(),
        )
    }
}

pub struct Computers {
    local: Engine,
    hosts: Mutex<BTreeMap<String, Host>>,
}
impl Computers {
    pub fn new(dir: PathBuf) -> Self {
        let mut hosts = BTreeMap::new();
        if let Ok(entries) = fs::read_dir(dir.join("live-hosts")) {
            for entry in entries.flatten() {
                let id = entry.file_name().to_string_lossy().to_string();
                if !valid_id(&id) || !entry.file_type().is_ok_and(|t| t.is_dir()) {
                    continue;
                }
                let Ok(s) = fs::read_to_string(entry.path().join("host.json")) else {
                    continue;
                };
                let Ok(q) = Json::parse(&s) else { continue };
                let Ok(info) = settings(&q) else { continue };
                let enabled = q.get("enabled").and_then(Json::as_bool) == Some(true);
                let engine = Arc::new(Engine::new(entry.path(), field(&info, "alias").into()));
                hosts.insert(
                    id,
                    Host {
                        engine,
                        info,
                        enabled,
                    },
                );
            }
        }
        Self {
            local: Engine::new(dir, String::new()),
            hosts: Mutex::new(hosts),
        }
    }

    fn register(&self, q: &Json) -> ResultJ {
        let info = settings(q)?;
        let alias = field(&info, "alias");
        let key = generate_token();
        let dir = self.local.dir.join("live-hosts").join(&key);
        let engine = Arc::new(Engine::new(dir, alias.into()));
        if engine.call(&["info", "--format", "{{.OSType}}"], None)? != "linux" {
            return Err("Select a Linux Docker engine on this host".into());
        }
        let mut hosts = self.hosts.lock().unwrap();
        if hosts.len() >= 12 {
            return Err("Up to 12 SSH connections".into());
        }
        if hosts
            .values()
            .any(|h| h.engine.alias.eq_ignore_ascii_case(alias))
        {
            return Err("SSH host already registered".into());
        }
        let host = Host {
            info,
            engine,
            enabled: true,
        };
        host.persist(true)?;
        hosts.insert(key.clone(), host);
        Ok(Json::from(key))
    }

    pub fn handle(&self, q: &Json, repos: &[String]) -> ResultJ {
        let op = field(q, "op");
        if op == "addHost" {
            return self.register(q);
        }
        if op == "hosts" {
            let hosts = self.hosts.lock().unwrap();
            return Ok(Json::Arr(
                hosts
                    .iter()
                    .map(|(key, h)| {
                        let mut item = h.info.as_obj().unwrap().clone();
                        item.insert("key".into(), Json::from(key.as_str()));
                        item.insert("enabled".into(), Json::Bool(h.enabled));
                        Json::Obj(item)
                    })
                    .collect(),
            ));
        }
        let host = field(q, "host");
        let id = field(q, "id");
        if matches!(op, "connectHost" | "disconnectHost" | "forgetHost") {
            let mut hosts = self.hosts.lock().unwrap();
            let h = hosts.get_mut(host).ok_or("Unknown SSH host")?;
            if op == "forgetHost" {
                let _guard = h
                    .engine
                    .lifecycle
                    .try_lock()
                    .map_err(|_| "Host busy, try again")?;
                if h.enabled
                    || fs::read_dir(&h.engine.dir)
                        .map_err(|e| e.to_string())?
                        .flatten()
                        .any(|e| valid_id(&e.file_name().to_string_lossy()))
                {
                    return Err("Remove its desktops before forgetting this host".into());
                }
                fs::remove_file(h.engine.dir.join("host.json")).map_err(|e| e.to_string())?;
                drop(_guard);
                hosts.remove(host);
            } else {
                let enabled = op == "connectHost";
                h.persist(enabled)?;
                h.enabled = enabled;
                h.engine.disconnected.store(!enabled, Ordering::Release);
                if !enabled {
                    h.engine.known.lock().unwrap().clear();
                    h.engine.streams.lock().unwrap().clear();
                }
            }
            return Ok(Json::Null);
        }
        let (key, raw) = if let Some((key, raw)) = id.split_once(':') {
            if !valid_id(key) || !valid_id(raw) || (!host.is_empty() && host != key) {
                return Err("Invalid desktop route".into());
            }
            (key, raw)
        } else {
            if !host.is_empty() && !id.is_empty() {
                return Err("Expected a scoped desktop ID".into());
            }
            (host, id)
        };
        if key.is_empty() {
            return self.local.handle(q, repos);
        }
        if matches!(op, "startDocker" | "restartDocker") {
            return Err("Docker Desktop controls are local only".into());
        }
        let engine = self
            .hosts
            .lock()
            .unwrap()
            .get(key)
            .filter(|h| h.enabled)
            .map(|h| h.engine.clone())
            .ok_or("Unknown or disconnected SSH host")?;
        let mut request = q.as_obj().ok_or("Missing request")?.clone();
        request.insert("id".into(), Json::from(raw));
        let mut reply = engine.handle(&Json::Obj(request), repos)?;
        let prefix = |id: &str| Json::from(format!("{key}:{id}"));
        if matches!(op, "list" | "prepare") {
            if let Json::Obj(ref mut data) = reply {
                if let Some(Json::Arr(rows)) = data.get_mut("machines") {
                    for row in rows {
                        let id = prefix(field(row, "id"));
                        if let Json::Obj(meta) = row {
                            meta.insert("id".into(), id);
                        }
                    }
                }
            }
        } else if matches!(op, "create" | "clone") {
            return Ok(prefix(reply.as_str().ok_or("Invalid desktop ID")?));
        }
        Ok(reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_plain_ssh_host_names_are_accepted() {
        for alias in [
            "-oProxyCommand=x",
            "ssh://other",
            "me@box",
            "foo:2222",
            "a/b",
            "a b",
            "a\nx",
            "",
            "a;whoami",
            "$(x)",
        ] {
            assert!(!alias_ok(alias), "{alias}");
        }
        assert!(alias_ok("dev-PC.local"));
    }
    #[test]
    fn remote_ids_cannot_fall_back_to_local_or_another_destination() {
        let dir = std::env::temp_dir().join(generate_token());
        let a = generate_token();
        let id = generate_token();
        let path = dir.join("live-hosts").join(&a);
        let h = Host {
            engine: Arc::new(Engine::new(path, "dev".into())),
            info: Json::parse(r#"{"kind":"pc","alias":"dev","name":"Office"}"#).unwrap(),
            enabled: true,
        };
        h.persist(true).unwrap();
        let manager = Computers::new(dir.clone());
        let send = |op: &str, host: &str, desktop: &str| {
            let q = Json::parse(&format!(
                r#"{{"op":"{op}","host":"{host}","id":"{desktop}"}}"#
            ))
            .unwrap();
            manager.handle(&q, &[])
        };
        assert_eq!(send("hosts", "", "").unwrap().as_arr().unwrap().len(), 1);
        assert!(send("restartDocker", &a, "").is_err());
        assert!(send("stop", &a, &id).is_err());
        assert!(send("stop", &a, &format!("{}:{id}", generate_token())).is_err());
        assert!(send("forgetHost", &a, "").is_err());
        send("disconnectHost", &a, "").unwrap();
        assert!(send("list", &a, "").is_err());
        assert!(send("frame", "", &format!("{a}:{id}")).is_err());
        assert!(Computers::new(dir.clone())
            .hosts
            .lock()
            .unwrap()
            .values()
            .all(|h| !h.enabled));
        send("forgetHost", &a, "").unwrap();
        assert!(Computers::new(dir.clone()).hosts.lock().unwrap().is_empty());
        let _ = fs::remove_dir_all(dir);
    }
}
