//! Native Rust Git worktree, file inspector, search, task discovery, and workspace persistence.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::json::Json;
use crate::security::{canonical_path, config_dir, safe_resolve_inside, write_private_file};

fn run_git(cwd: &Path, args: &[&str]) -> Result<String, String> {
    let out = Command::new("git")
        .args(args)
        .current_dir(cwd)
        .env("GIT_TERMINAL_PROMPT", "0")
        .output()
        .map_err(|e| format!("Failed to run git: {e}"))?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        let msg = if err.is_empty() {
            String::from_utf8_lossy(&out.stdout).trim().to_string()
        } else {
            err
        };
        return Err(if msg.is_empty() {
            format!("git {} failed", args.first().copied().unwrap_or(""))
        } else {
            msg
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).to_string())
}

pub fn resolve_workspace_path(input: &str) -> Result<(PathBuf, bool), String> {
    let p = PathBuf::from(input);
    if !p.exists() {
        return Err(format!("Directory does not exist: {input}"));
    }
    let resolved = canonical_path(&p);
    if let Ok(common) = run_git(&resolved, &["rev-parse", "--git-common-dir"]) {
        let abs_common = resolved.join(common.trim());
        if abs_common.file_name().and_then(|s| s.to_str()) == Some(".git") {
            if let Some(parent) = abs_common.parent() {
                return Ok((canonical_path(parent), true));
            }
        }
        if let Ok(top) = run_git(&resolved, &["rev-parse", "--show-toplevel"]) {
            return Ok((canonical_path(Path::new(top.trim())), true));
        }
    }
    Ok((resolved, false))
}

fn count_dirty(dir: &Path) -> usize {
    run_git(dir, &["status", "--porcelain"])
        .map(|s| s.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0)
}

pub fn list_repo_state(repo_path: &str) -> Option<Json> {
    let (root, is_git) = resolve_workspace_path(repo_path).ok()?;
    let root_str = root.to_string_lossy().to_string();
    let name = root
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("workspace")
        .to_string();

    let mut worktrees = Vec::new();
    if is_git {
        if let Ok(raw) = run_git(&root, &["worktree", "list", "--porcelain"]) {
            let mut cur_path = String::new();
            let mut cur_head = String::new();
            let mut cur_branch = String::new();
            let flush = |p: &str, h: &str, b: &str, list: &mut Vec<Json>| {
                if p.is_empty() {
                    return;
                }
                let cp = canonical_path(Path::new(p));
                let cps = cp.to_string_lossy().to_string();
                let is_main = cp == root;
                let mut m = Json::obj();
                m.insert("path".into(), Json::from(cps));
                m.insert(
                    "branch".into(),
                    Json::from(if b.is_empty() { "detached" } else { b }),
                );
                m.insert("head".into(), Json::from(h.chars().take(7).collect::<String>()));
                m.insert("isMain".into(), Json::from(is_main));
                m.insert("dirtyCount".into(), Json::from(count_dirty(&cp)));
                list.push(Json::Obj(m));
            };
            for line in raw.lines() {
                if let Some(rest) = line.strip_prefix("worktree ") {
                    flush(&cur_path, &cur_head, &cur_branch, &mut worktrees);
                    cur_path = rest.trim().to_string();
                    cur_head.clear();
                    cur_branch.clear();
                } else if let Some(rest) = line.strip_prefix("HEAD ") {
                    cur_head = rest.trim().to_string();
                } else if let Some(rest) = line.strip_prefix("branch ") {
                    cur_branch = rest.trim().trim_start_matches("refs/heads/").to_string();
                }
            }
            flush(&cur_path, &cur_head, &cur_branch, &mut worktrees);
        }
    }
    if worktrees.is_empty() {
        let mut m = Json::obj();
        m.insert("path".into(), Json::from(root_str.clone()));
        m.insert("branch".into(), Json::from(if is_git { "main" } else { "folder" }));
        m.insert("head".into(), Json::from(""));
        m.insert("isMain".into(), Json::from(true));
        m.insert("dirtyCount".into(), Json::from(0usize));
        worktrees.push(Json::Obj(m));
    }

    let mut repo = Json::obj();
    repo.insert("path".into(), Json::from(root_str));
    repo.insert("name".into(), Json::from(name));
    repo.insert("isGit".into(), Json::from(is_git));
    repo.insert("worktrees".into(), Json::Arr(worktrees));
    Some(Json::Obj(repo))
}

pub fn create_worktree(
    repo_path: &str,
    branch_name: &str,
    base_branch: Option<&str>,
) -> Result<String, String> {
    let (root, is_git) = resolve_workspace_path(repo_path)?;
    if !is_git {
        return Err("Not a Git repository".to_string());
    }
    let clean = branch_name.trim();
    if clean.is_empty()
        || clean.contains("..")
        || clean.starts_with('-')
        || clean.contains('\\')
        || clean.contains(' ')
    {
        return Err(format!("Invalid branch name: {clean}"));
    }
    let repo_name = root.file_name().and_then(|s| s.to_str()).unwrap_or("repo");
    let wt_parent = root
        .parent()
        .unwrap_or(&root)
        .join(format!(".{repo_name}-worktrees"));
    fs::create_dir_all(&wt_parent).map_err(|e| e.to_string())?;
    let slug = clean.replace('/', "-");
    let target = wt_parent.join(slug);
    let target_s = target.to_string_lossy().to_string();

    let exists = run_git(&root, &["show-ref", "--verify", &format!("refs/heads/{clean}")]).is_ok();
    if exists {
        run_git(&root, &["worktree", "add", &target_s, clean])?;
    } else if let Some(base) = base_branch.filter(|b| !b.trim().is_empty()) {
        run_git(&root, &["worktree", "add", "-b", clean, &target_s, base.trim()])?;
    } else {
        run_git(&root, &["worktree", "add", "-b", clean, &target_s])?;
    }
    Ok(canonical_path(&target).to_string_lossy().to_string())
}

pub fn remove_worktree(repo_path: &str, wt_path: &str, force: bool) -> Result<(), String> {
    let (root, is_git) = resolve_workspace_path(repo_path)?;
    if !is_git {
        return Err("Not a Git repository".to_string());
    }
    let target = canonical_path(Path::new(wt_path));
    if target == root {
        return Err("Cannot remove primary repository worktree".to_string());
    }
    let target_s = target.to_string_lossy().to_string();
    if force {
        run_git(&root, &["worktree", "remove", "--force", &target_s])?;
    } else {
        run_git(&root, &["worktree", "remove", &target_s])?;
    }
    Ok(())
}

pub fn list_branches(repo_path: &str) -> Vec<String> {
    let Ok((root, true)) = resolve_workspace_path(repo_path) else {
        return Vec::new();
    };
    run_git(&root, &["for-each-ref", "--format=%(refname:short)", "refs/heads"])
        .map(|s| s.lines().map(str::trim).filter(|l| !l.is_empty()).map(String::from).collect())
        .unwrap_or_default()
}

pub fn detect_setup_script(repo_path: &str) -> Option<String> {
    let (root, _) = resolve_workspace_path(repo_path).ok()?;
    let manta_json = root.join("manta.json");
    if let Ok(raw) = fs::read_to_string(&manta_json) {
        if let Ok(parsed) = Json::parse(&raw) {
            if let Some(s) = parsed.get("setup").and_then(Json::as_str) {
                if !s.trim().is_empty() {
                    return Some(s.trim().to_string());
                }
            }
        }
    }
    let setup_sh = root.join(".manta").join("setup.sh");
    if setup_sh.exists() {
        return Some(format!("bash \"{}\"", setup_sh.to_string_lossy()));
    }
    None
}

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
        m.insert("path".into(), Json::from(entry_rel));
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
                m.insert("path".into(), Json::from(rel.clone()));
                m.insert("line".into(), Json::from(idx + 1));
                m.insert(
                    "preview".into(),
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

pub fn git_status(wt: &str) -> Json {
    let root = Path::new(wt);
    let Ok(out) = run_git(root, &["-c", "core.quotepath=false", "status", "--porcelain"]) else {
        return Json::Arr(Vec::new());
    };
    let mut list = Vec::new();
    for line in out.lines() {
        if line.len() < 4 {
            continue;
        }
        let code = &line[0..2];
        let mut file_path = line[3..].trim().to_string();
        if let Some((_, rhs)) = file_path.split_once(" -> ") {
            file_path = rhs.to_string();
        }
        let file_path = file_path.trim_matches('"').to_string();
        let x = code.as_bytes()[0] as char;
        let y = code.as_bytes()[1] as char;
        let staged = x != ' ' && x != '?';
        let status = match (x, y) {
            ('?', '?') => "?",
            ('A', _) | (_, 'A') => "A",
            ('D', _) | (_, 'D') => "D",
            ('R', _) => "R",
            _ => "M",
        };
        let mut m = Json::obj();
        m.insert("path".into(), Json::from(file_path));
        m.insert("status".into(), Json::from(status));
        m.insert("staged".into(), Json::from(staged));
        list.push(Json::Obj(m));
    }
    Json::Arr(list)
}

pub fn git_diff(wt: &str, rel: Option<&str>) -> String {
    let root = Path::new(wt);
    let mut args = vec!["-c", "core.quotepath=false", "diff", "HEAD"];
    if let Some(r) = rel.filter(|s| !s.is_empty()) {
        args.push("--");
        args.push(r);
    }
    if let Ok(d) = run_git(root, &args) {
        if !d.trim().is_empty() {
            return d;
        }
    }
    // Fallback for untracked files or initial commits without HEAD.
    let mut fb = vec!["-c", "core.quotepath=false", "diff"];
    if let Some(r) = rel.filter(|s| !s.is_empty()) {
        fb.push("--");
        fb.push(r);
    }
    if let Ok(d) = run_git(root, &fb) {
        if !d.trim().is_empty() {
            return d;
        }
    }
    if let Some(r) = rel.filter(|s| !s.is_empty()) {
        if let Ok(path) = safe_resolve_inside(root, r) {
            if let Ok(text) = fs::read_to_string(&path) {
                let mut synth = format!("--- /dev/null\n+++ b/{r}\n@@ -0,0 +1,{} @@\n", text.lines().count());
                for l in text.lines().take(400) {
                    synth.push('+');
                    synth.push_str(l);
                    synth.push('\n');
                }
                return synth;
            }
        }
    }
    String::new()
}

pub fn git_stage(wt: &str, rel: Option<&str>) -> Result<(), String> {
    let root = Path::new(wt);
    match rel.filter(|s| !s.is_empty()) {
        Some(r) => run_git(root, &["add", "--", r]).map(|_| ()),
        None => run_git(root, &["add", "-A"]).map(|_| ()),
    }
}

pub fn git_unstage(wt: &str, rel: Option<&str>) -> Result<(), String> {
    let root = Path::new(wt);
    match rel.filter(|s| !s.is_empty()) {
        Some(r) => run_git(root, &["reset", "HEAD", "--", r]).map(|_| ()),
        None => run_git(root, &["reset", "HEAD"]).map(|_| ()),
    }
}

pub fn git_discard(wt: &str, rel: &str) -> Result<(), String> {
    let root = Path::new(wt);
    if run_git(root, &["checkout", "--", rel]).is_err() {
        let p = safe_resolve_inside(root, rel)?;
        if p.exists() {
            fs::remove_file(p).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

pub fn git_commit(wt: &str, message: &str) -> Result<String, String> {
    let msg = message.trim();
    if msg.is_empty() {
        return Err("Commit message cannot be empty".to_string());
    }
    let root = Path::new(wt);
    let staged = run_git(root, &["diff", "--cached", "--name-only"]).unwrap_or_default();
    if staged.trim().is_empty() {
        run_git(root, &["add", "-A"])?;
    }
    run_git(root, &["commit", "-m", msg])
}

pub fn git_push(wt: &str) -> Result<String, String> {
    run_git(Path::new(wt), &["push"])
}

pub fn git_pull(wt: &str) -> Result<String, String> {
    run_git(Path::new(wt), &["pull"])
}

pub fn git_create_pr(wt: &str, title: &str, body: &str) -> Result<String, String> {
    let out = Command::new("gh")
        .args(["pr", "create", "--title", title, "--body", body])
        .current_dir(wt)
        .output()
        .map_err(|e| format!("GitHub CLI (gh) unavailable: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

pub fn list_tasks(wt: &str) -> Json {
    let root = Path::new(wt);
    let mut tasks = Vec::new();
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
            m.insert("source".into(), Json::from("Cargo.toml"));
            tasks.push(Json::Obj(m));
        }
    }
    Json::Arr(tasks)
}

/// Persisted workspace state compatible with Electron Manta IDE's `state.json`.
pub struct WorkspaceStore {
    state_file: PathBuf,
    pub repo_paths: Vec<String>,
    pub layout: BTreeMap<String, Json>,
}

impl WorkspaceStore {
    pub fn load(custom_config: Option<PathBuf>) -> Self {
        let dir = custom_config.unwrap_or_else(|| config_dir("manta-ide"));
        let state_file = dir.join("state.json");
        let mut store = Self {
            state_file,
            repo_paths: Vec::new(),
            layout: default_layout(),
        };
        if let Ok(raw) = fs::read_to_string(&store.state_file) {
            if let Ok(parsed) = Json::parse(&raw) {
                if let Some(arr) = parsed.get("repoPaths").and_then(Json::as_arr) {
                    store.repo_paths = arr
                        .iter()
                        .filter_map(Json::as_str)
                        .map(String::from)
                        .collect();
                }
                if let Some(lay) = parsed.get("layout").and_then(Json::as_obj) {
                    for (k, v) in lay {
                        store.layout.insert(k.clone(), v.clone());
                    }
                }
            }
        }
        store
    }

    pub fn save(&self) {
        let mut root = Json::obj();
        root.insert(
            "repoPaths".into(),
            Json::Arr(self.repo_paths.iter().cloned().map(Json::Str).collect()),
        );
        root.insert("layout".into(), Json::Obj(self.layout.clone()));
        let _ = write_private_file(&self.state_file, &Json::Obj(root).stringify());
    }

    pub fn list_repos(&self) -> Json {
        let items: Vec<Json> = self
            .repo_paths
            .iter()
            .filter_map(|p| list_repo_state(p))
            .collect();
        Json::Arr(items)
    }

    pub fn add_repo(&mut self, input: &str) -> Result<Json, String> {
        let (root, _) = resolve_workspace_path(input)?;
        let root_s = root.to_string_lossy().to_string();
        if !self.repo_paths.iter().any(|p| p == &root_s) {
            self.repo_paths.push(root_s);
            self.save();
        }
        Ok(self.list_repos())
    }

    pub fn remove_repo(&mut self, input: &str) -> Json {
        let target = canonical_path(Path::new(input)).to_string_lossy().to_string();
        self.repo_paths.retain(|p| p != input && p != &target);
        self.save();
        self.list_repos()
    }
}

fn default_layout() -> BTreeMap<String, Json> {
    let mut m = Json::obj();
    m.insert("sidebarWidth".into(), Json::from(240i64));
    m.insert("inspectorWidth".into(), Json::from(440i64));
    m.insert("inspectorTab".into(), Json::from("changes"));
    m
}

pub fn pick_folder_dialog() -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        if let Ok(out) = Command::new("zenity")
            .args(["--file-selection", "--directory", "--title=Open Folder or Git Repository"])
            .output()
        {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !s.is_empty() {
                    return Some(s);
                }
            }
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("osascript")
            .args(["-e", "POSIX path of (choose folder with prompt \"Open Folder or Git Repository\")"])
            .output()
        {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !s.is_empty() {
                    return Some(s);
                }
            }
        }
    }
    #[cfg(windows)]
    {
        let ps = "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; if ($d.ShowDialog() -eq 'OK') { Write-Output $d.SelectedPath }";
        if let Ok(out) = Command::new("powershell")
            .args(["-NoProfile", "-STA", "-Command", ps])
            .output()
        {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !s.is_empty() {
                    return Some(s);
                }
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_lists_and_removes_git_worktree() {
        let base = std::env::temp_dir().join(format!("manta-native-git-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let repo = base.join("demo");
        fs::create_dir_all(&repo).unwrap();
        run_git(&repo, &["init", "-q", "-b", "main"]).unwrap();
        fs::write(repo.join("hello.txt"), "before\n").unwrap();
        run_git(&repo, &["add", "."]).unwrap();
        run_git(
            &repo,
            &["-c", "user.name=Test", "-c", "user.email=test@example.org", "commit", "-qm", "init"],
        )
        .unwrap();

        let repo_s = repo.to_string_lossy().to_string();
        let wt = create_worktree(&repo_s, "feat/native", None).unwrap();
        let state = list_repo_state(&repo_s).unwrap();
        let wts = state.get("worktrees").and_then(Json::as_arr).unwrap();
        assert_eq!(wts.len(), 2);

        write_file_safe(&wt, "hello.txt", "after\n").unwrap();
        assert!(git_diff(&wt, Some("hello.txt")).contains("+after"));
        assert!(git_status(&repo_s).as_arr().unwrap().is_empty());

        remove_worktree(&repo_s, &wt, true).unwrap();
        let _ = fs::remove_dir_all(&base);
    }
}
