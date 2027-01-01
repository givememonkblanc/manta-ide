//! Workspace file tree, cross-file search, safe read/write, and task discovery.

use std::fs;
use std::path::Path;

use crate::json::Json;
use crate::security::{canonical_path, safe_resolve_inside};

use super::run_git;

pub fn list_dir(wt: &str, rel: &str) -> Result<Json, String> {
    let root = Path::new(wt);
    let target = if rel.is_empty() {
        canonical_path(root)
    } else {
        safe_resolve_inside(root, rel)?
    };
    let mut entries = Vec::new();
    let rd = fs::read_dir(&target).map_err(|e| e.to_string())?;
    let mut items: Vec<_> = rd.flatten().collect();
    items.sort_by_key(|e| {
        let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
        (!is_dir, e.file_name().to_string_lossy().to_lowercase())
    });
    for entry in items {
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" || name == "node_modules" || name == "target" {
            continue;
        }
        let is_dir = entry.file_type().map(|t| t.is_dir()).unwrap_or(false);
        let entry_rel = if rel.is_empty() {
            name.clone()
        } else {
            format!("{}/{}", rel.trim_end_matches('/'), name)
        };
        let mut m = Json::obj();
        m.insert("name".into(), Json::from(name));
        m.insert("relPath".into(), Json::from(entry_rel));
        m.insert("isDir".into(), Json::from(is_dir));
        entries.push(Json::Obj(m));
    }
    Ok(Json::Arr(entries))
}

// Apply the limit to results, never to the first directory of a large dataset.
fn visit_files(root: &Path, mut visit: impl FnMut(&str) -> bool) -> Result<(), String> {
    if root.join(".git").exists() {
        if let Ok(out) = run_git(root, &["ls-files", "-z", "--cached", "--others", "--exclude-standard"]) {
            for rel in out.split('\0').filter(|s| !s.is_empty()) {
                if !visit(rel) { break; }
            }
            return Ok(());
        }
    }
    let mut dirs = vec![root.to_owned()];
    while let Some(dir) = dirs.pop() {
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if dir == root => return Err(e.to_string()),
            Err(_) => continue,
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else { continue };
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if entry.metadata().map_or(true, |m| m.file_attributes() & 0x400 != 0) { continue; }
            }
            let path = entry.path();
            if kind.is_dir() {
                if !matches!(entry.file_name().to_string_lossy().as_ref(), ".git" | "node_modules" | "target" | "dist") {
                    dirs.push(path);
                }
            } else if kind.is_file() {
                if let Ok(rel) = path.strip_prefix(root) {
                    if !visit(&rel.to_string_lossy().replace('\\', "/")) { return Ok(()); }
                }
            }
        }
    }
    Ok(())
}

pub fn list_all_files(wt: &str, query: &str) -> Result<Json, String> {
    let normalized = query.to_lowercase().replace('\\', "/");
    let tokens: Vec<_> = normalized.split_whitespace().collect();
    let mut files = Vec::new();
    visit_files(Path::new(wt), |rel| {
        let lower = rel.to_lowercase();
        if tokens.iter().all(|t| lower.contains(t)) { files.push(Json::from(rel)); }
        files.len() < 5000
    })?;
    Ok(Json::Arr(files))
}

const MAX_TEXT: usize = 512 * 1024;
fn read_limited(path: &Path, max: usize) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let mut bytes = Vec::new();
    fs::File::open(path).and_then(|f| f.take(max as u64 + 1).read_to_end(&mut bytes))
        .map_err(|e| e.to_string())?;
    Ok(bytes)
}

pub fn search_files(wt: &str, query: &str) -> Result<Json, String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() { return Ok(Json::Arr(Vec::new())); }
    let root = Path::new(wt);
    let mut matches = Vec::new();
    visit_files(root, |rel| {
        let ext = Path::new(rel).extension().unwrap_or_default().to_string_lossy().to_lowercase();
        if matches!(ext.as_str(), "jpg"|"jpeg"|"png"|"gif"|"webp"|"mp4"|"pdf"|"zip"|"exe"|"dll") { return true; }
        let Ok(full) = safe_resolve_inside(root, rel) else { return true };
        if !fs::metadata(&full).is_ok_and(|m| m.is_file() && m.len() <= MAX_TEXT as u64) { return true; }
        let Ok(bytes) = read_limited(&full, MAX_TEXT) else { return true };
        if bytes.contains(&0) { return true; }
        let Ok(text) = std::str::from_utf8(&bytes) else { return true };
        for (idx, line) in text.lines().enumerate() {
            if let Some(offset) = line.to_lowercase().find(&q) {
                let mut m = Json::obj();
                m.insert("relPath".into(), Json::from(rel));
                m.insert("line".into(), Json::from(idx + 1));
                let start = line.to_lowercase()[..offset].chars().count().saturating_sub(60);
                m.insert("text".into(), Json::from(line.chars().skip(start).take(180).collect::<String>()));
                matches.push(Json::Obj(m));
                if matches.len() >= 120 { return false; }
            }
        }
        true
    })?;
    Ok(Json::Arr(matches))
}

pub fn read_file_safe(wt: &str, rel: &str) -> Result<Json, String> {
    let path = safe_resolve_inside(Path::new(wt), rel)?;
    let bytes = read_limited(&path, MAX_TEXT)?;
    let truncated = bytes.len() > MAX_TEXT;
    let slice = &bytes[..bytes.len().min(MAX_TEXT)];
    let content = if slice.contains(&0) || std::str::from_utf8(slice).is_err_and(|e| !truncated || e.error_len().is_some()) {
        format!("[Binary file: {} bytes]", fs::metadata(path).map_err(|e|e.to_string())?.len())
    } else { String::from_utf8_lossy(slice).into_owned() };
    let mut m = Json::obj();
    m.insert("content".into(), Json::from(content));
    m.insert("truncated".into(), Json::from(truncated));
    Ok(Json::Obj(m))
}

pub fn read_image(wt: &str, rel: &str) -> Result<Json, String> {
    let path = safe_resolve_inside(Path::new(wt), rel)?;
    let limit = 8 * 1024 * 1024;
    let b = read_limited(&path, limit)?;
    if b.len() > limit { return Ok(Json::Null); }
    let kind = if b.starts_with(b"\x89PNG\r\n\x1a\n") { "png" }
        else if b.starts_with(&[255,216,255]) { "jpeg" }
        else if b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a") { "gif" }
        else if b.starts_with(b"RIFF") && b.get(8..12)==Some(b"WEBP") { "webp" }
        else { return Ok(Json::Null); };
    let mut data = format!("data:image/{kind};base64,");
    const TABLE: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    for x in b.chunks(3) {
        let bits = u32::from_be_bytes([0,x[0],*x.get(1).unwrap_or(&0),*x.get(2).unwrap_or(&0)]);
        for i in 0..4 {
            data.push(if i > x.len() { '=' } else { TABLE[((bits >> (18-6*i)) & 63) as usize] as char });
        }
    }
    Ok(Json::from(data))
}

pub fn write_file_safe(wt: &str, rel: &str, content: &str) -> Result<(), String> {
    let path = safe_resolve_inside(Path::new(wt), rel)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&path, content).map_err(|e| e.to_string())
}

fn package_runner(root: &Path, package: &Json, available: impl Fn(&str) -> bool) -> Option<&'static str> {
    let managers = ["npm", "bun", "pnpm", "yarn"];
    let declared = package.get("packageManager").and_then(Json::as_str)
        .and_then(|v| v.split_once('@')).map(|(name, _)| name);
    let pinned = managers.into_iter().find(|m| Some(*m) == declared).or_else(|| {
        [("bun.lock","bun"),("bun.lockb","bun"),("pnpm-lock.yaml","pnpm"),
         ("yarn.lock","yarn"),("package-lock.json","npm"),("npm-shrinkwrap.json","npm")]
            .into_iter().find(|(file,_)| root.join(file).is_file()).map(|(_,m)| m)
    });
    match pinned {
        Some(m) => available(m).then_some(m),
        // Do not opt an unpinned project into pnpm/yarn: some versions
        // install dependencies and write a lockfile before running a check.
        None => ["npm", "bun"].into_iter().find(|m| available(m)),
    }
}

// Only a literal, dependency-free Node check can bypass the package manager.
// Never expand shell syntax or silently skip lifecycle hooks.
fn node_check(package: &Json, name: &str, script: &str) -> bool {
    if !matches!(name, "test" | "check" | "build") { return false; }
    let Some(scripts) = package.get("scripts") else { return false };
    if ["pre", "post"].iter().any(|p| scripts.get(&format!("{p}{name}")).is_some()) {
        return false;
    }
    if script == "node --test" { return true; }
    let Some(file) = script.strip_prefix("node --test ").or_else(|| script.strip_prefix("node --check ")) else {
        return false;
    };
    file.starts_with(|c: char| c.is_ascii_alphanumeric())
        && file.bytes().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        && [".js",".cjs",".mjs"].iter().any(|ext| file.ends_with(ext))
}

pub fn list_tasks(wt: &str) -> Json {
    let root = Path::new(wt);
    let mut tasks = Vec::new();
    let path = std::env::var("PATH").unwrap_or_default();
    let available = |name: &str| crate::env::find_in_path(name, &path).is_some();
    if let Ok(raw) = fs::read_to_string(root.join("manta.json")) {
        if let Ok(parsed) = Json::parse(&raw) {
            if let Some(arr) = parsed.get("tasks").and_then(Json::as_arr) {
                for item in arr {
                    if let (Some(name), Some(cmd)) = (
                        item.get("name").and_then(Json::as_str),
                        item.get("command").and_then(Json::as_str),
                    ) {
                        let mut m = Json::obj();
                        m.insert("name".into(), Json::from(name));
                        m.insert("command".into(), Json::from(cmd));
                        m.insert("source".into(), Json::from("manta"));
                        tasks.push(Json::Obj(m));
                    }
                }
            }
        }
    }
    if let Ok(raw) = fs::read_to_string(root.join("package.json")) {
        if let Ok(parsed) = Json::parse(&raw) {
            if let Some(scripts) = parsed.get("scripts").and_then(Json::as_obj) {
                let runner = package_runner(root, &parsed, available);
                let node = runner.is_none() && available("node");
                for (name, val) in scripts {
                    if let Some(cmd) = val.as_str() {
                        let mut m = Json::obj();
                        m.insert("name".into(), Json::from(name.as_str()));
                        if name.is_empty() || name.starts_with('-') || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b":._-".contains(&b)) {
                            continue;
                        }
                        let command = match runner {
                            Some(tool) => format!("{tool} run {name}"),
                            None if node && node_check(&parsed, name, cmd) => cmd.to_owned(),
                            None => continue,
                        };
                        m.insert("resolved".into(), Json::Bool(true));
                        m.insert("command".into(), Json::from(command));
                        m.insert("source".into(), Json::from("package.json"));
                        m.insert("detail".into(), Json::from(cmd));
                        tasks.push(Json::Obj(m));
                    }
                }
            }
        }
    }
    if root.join("Cargo.toml").exists() && available("cargo") {
        for (name, cmd) in [("cargo check", "cargo check"), ("cargo test", "cargo test"), ("cargo build", "cargo build --release")] {
            let mut m = Json::obj();
            m.insert("name".into(), Json::from(name));
            m.insert("command".into(), Json::from(cmd));
            m.insert("source".into(), Json::from("cargo"));
            tasks.push(Json::Obj(m));
        }
    }
    Json::Arr(tasks)
}

#[cfg(test)]
mod runner_tests {
    use super::*;

    #[test]
    fn respects_project_manager_and_does_not_require_npm() {
        let pkg = Json::parse(r#"{"packageManager":"pnpm@10"}"#).unwrap();
        let root = Path::new("no-such-package-dir");
        assert_eq!(package_runner(root, &pkg, |s| s=="bun"),None);
        assert_eq!(package_runner(root, &pkg, |_| true),Some("pnpm"));
        assert_eq!(package_runner(root, &Json::Null, |s| s=="bun"),Some("bun"));
        assert_eq!(package_runner(root, &Json::Null, |_| false),None);
        assert_eq!(package_runner(root, &Json::Null, |s| s=="pnpm"),None);
    }

    #[test]
    fn standalone_node_check_preserves_hooks_and_rejects_shell_input() {
        let pkg = Json::parse(r#"{"scripts":{"test":"node --test","prebuild":"echo before"}}"#).unwrap();
        assert!(node_check(&pkg,"test","node --test board.test.cjs"));
        assert!(!node_check(&pkg,"build","node --check board.cjs"));
        assert!(!node_check(&pkg,"test","node --test a.js & echo file.js"));
        assert!(!node_check(&pkg,"test","node --test ../other.js"));
    }
}
