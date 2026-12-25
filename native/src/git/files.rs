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

pub fn list_all_files(wt: &str) -> Vec<String> {
    let root = Path::new(wt);
    if let Ok(out) = run_git(root, &["ls-files", "--cached", "--others", "--exclude-standard"]) {
        return out
            .lines()
            .filter(|l| !l.is_empty())
            .take(5000)
            .map(String::from)
            .collect();
    }
    let mut files = Vec::new();
    collect_files_walk(root, root, &mut files, 3000);
    files
}

fn collect_files_walk(root: &Path, dir: &Path, out: &mut Vec<String>, limit: usize) {
    if out.len() >= limit {
        return;
    }
    let Ok(rd) = fs::read_dir(dir) else { return };
    for entry in rd.flatten() {
        if out.len() >= limit {
            break;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if matches!(name.as_str(), ".git" | "node_modules" | "target" | "dist") {
            continue;
        }
        let p = entry.path();
        if p.is_dir() {
            collect_files_walk(root, &p, out, limit);
        } else if let Ok(rel) = p.strip_prefix(root) {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
}

pub fn search_files(wt: &str, query: &str) -> Json {
    let q = query.trim();
    if q.is_empty() {
        return Json::Arr(Vec::new());
    }
    let q_low = q.to_lowercase();
    let root = Path::new(wt);
    let mut matches = Vec::new();
    for rel in list_all_files(wt) {
        if matches.len() >= 120 {
            break;
        }
        let full = root.join(&rel);
        let Ok(meta) = fs::metadata(&full) else { continue };
        if meta.len() > 512_000 {
            continue;
        }
        let Ok(text) = fs::read_to_string(&full) else { continue };
        for (idx, line) in text.lines().enumerate() {
            if line.to_lowercase().contains(&q_low) {
                let mut m = Json::obj();
                m.insert("relPath".into(), Json::from(rel.clone()));
                m.insert("line".into(), Json::from(idx + 1));
                m.insert(
                    "text".into(),
                    Json::from(line.trim().chars().take(180).collect::<String>()),
                );
                matches.push(Json::Obj(m));
                if matches.len() >= 120 {
                    break;
                }
            }
        }
    }
    Json::Arr(matches)
}

pub fn read_file_safe(wt: &str, rel: &str) -> Result<Json, String> {
    let path = safe_resolve_inside(Path::new(wt), rel)?;
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let max = 512 * 1024;
    let truncated = bytes.len() > max;
    let slice = if truncated { &bytes[..max] } else { &bytes };
    let content = String::from_utf8_lossy(slice).to_string();
    let mut m = Json::obj();
    m.insert("content".into(), Json::from(content));
    m.insert("truncated".into(), Json::from(truncated));
    Ok(Json::Obj(m))
}

pub fn write_file_safe(wt: &str, rel: &str, content: &str) -> Result<(), String> {
    let path = safe_resolve_inside(Path::new(wt), rel)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&path, content).map_err(|e| e.to_string())
}

pub fn list_tasks(wt: &str) -> Json {
    let root = Path::new(wt);
    let mut tasks = Vec::new();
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
                for (name, val) in scripts {
                    if let Some(cmd) = val.as_str() {
                        let mut m = Json::obj();
                        m.insert("name".into(), Json::from(name.as_str()));
                        m.insert("command".into(), Json::from(format!("bun run {name}")));
                        m.insert("source".into(), Json::from("package.json"));
                        m.insert("detail".into(), Json::from(cmd));
                        tasks.push(Json::Obj(m));
                    }
                }
            }
        }
    }
    if root.join("Cargo.toml").exists() {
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
