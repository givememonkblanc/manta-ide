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

/// Removes a worktree. `branch_mode` controls its branch: `"none"` keeps it, `"safe"` deletes it only
/// if already merged into the base branch (checked *before* anything is removed), `"force"` deletes
/// it even with unmerged commits (recover with `git branch <name> <sha>`).
pub fn remove_worktree(
    repo_path: &str,
    wt_path: &str,
    force: bool,
    branch_mode: &str,
    before_remove: &dyn Fn(),
) -> Result<(), String> {
    if !matches!(branch_mode, "none" | "safe" | "force") {
        return Err(format!("Unknown branch mode: '{branch_mode}'"));
    }
    let (root, is_git) = resolve_workspace_path(repo_path)?;
    if !is_git {
        return Err("Not a Git repository".to_string());
    }
    let target = canonical_path(Path::new(wt_path));
    if target == root {
        return Err("Cannot remove primary repository worktree".to_string());
    }
    let target_s = target.to_string_lossy().to_string();

    // Preflight: decide whether the branch may be deleted before touching the worktree.
    let mut doomed_branch: Option<String> = None;
    if branch_mode != "none" {
        let branch = run_git(&target, &["rev-parse", "--abbrev-ref", "HEAD"])?.trim().to_string();
        if branch.is_empty() || branch == "HEAD" {
            return Err("Worktree is on a detached HEAD; there is no branch to delete".to_string());
        }
        let root_branch = run_git(&root, &["rev-parse", "--abbrev-ref", "HEAD"])?.trim().to_string();
        if branch == root_branch {
            return Err(format!("Refusing to delete '{branch}': it is the primary worktree's branch"));
        }
        if branch_mode == "safe" {
            let merged = run_git(&root, &["merge-base", "--is-ancestor", &branch, &root_branch]).is_ok();
            if !merged {
                return Err(format!(
                    "Branch '{branch}' has commits not merged into '{root_branch}'; merge it first or choose to delete it anyway"
                ));
            }
        }
        doomed_branch = Some(branch);
    }

    // Preflight passed: release terminals holding the directory (required on Windows).
    before_remove();
    if force {
        run_git(&root, &["worktree", "remove", "--force", &target_s])?;
    } else {
        run_git(&root, &["worktree", "remove", &target_s])?;
    }
    if let Some(branch) = doomed_branch {
        let flag = if branch_mode == "force" { "-D" } else { "-d" };
        run_git(&root, &["branch", flag, &branch])?;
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

/// Rejects option-like or unresolvable refs before they reach git.
fn verify_ref(cwd: &Path, base: &str) -> Result<String, String> {
    let clean = base.trim();
    if clean.is_empty() || clean.starts_with('-') {
        return Err(format!("Invalid base ref: '{base}'"));
    }
    run_git(cwd, &["rev-parse", "--verify", "--quiet", &format!("{clean}^{{commit}}")])
        .map_err(|_| format!("Unknown base ref: '{clean}'"))?;
    Ok(clean.to_string())
}

/// Default comparison base: the branch checked out in the primary worktree.
/// `None` for the primary worktree itself, detached HEADs, or non-Git folders.
pub fn detect_base_branch(wt: &str) -> Option<String> {
    let (root, is_git) = resolve_workspace_path(wt).ok()?;
    if !is_git {
        return None;
    }
    let root_branch = run_git(&root, &["rev-parse", "--abbrev-ref", "HEAD"]).ok()?.trim().to_string();
    let own_branch = run_git(Path::new(wt), &["rev-parse", "--abbrev-ref", "HEAD"]).ok()?.trim().to_string();
    if root_branch.is_empty() || root_branch == "HEAD" || root_branch == own_branch {
        return None;
    }
    Some(root_branch)
}

fn resolve_base(wt: &str, base: Option<&str>) -> Result<String, String> {
    let chosen = match base {
        Some(b) => b.to_string(),
        None => detect_base_branch(wt).ok_or("No base branch to compare against")?,
    };
    verify_ref(Path::new(wt), &chosen)
}

/// Ahead/behind and changed-file count of a worktree branch relative to its base (`Null` if none).
pub fn branch_summary(wt: &str, base: Option<&str>) -> Json {
    let root = Path::new(wt);
    let Ok(base) = resolve_base(wt, base) else {
        return Json::Null;
    };
    let range = format!("{base}...HEAD");
    let Ok(counts) = run_git(root, &["rev-list", "--left-right", "--count", &range]) else {
        return Json::Null;
    };
    let mut parts = counts.split_whitespace().map(|n| n.parse::<usize>().unwrap_or(0));
    let behind = parts.next().unwrap_or(0);
    let ahead = parts.next().unwrap_or(0);
    let files = run_git(root, &["diff", "--name-only", &range])
        .map(|s| s.lines().filter(|l| !l.trim().is_empty()).count())
        .unwrap_or(0);
    let mut m = Json::obj();
    m.insert("base".into(), Json::from(base));
    m.insert("ahead".into(), Json::from(ahead));
    m.insert("behind".into(), Json::from(behind));
    m.insert("files".into(), Json::from(files));
    Json::Obj(m)
}

/// Files changed on this branch since it diverged from `base` (committed changes only).
pub fn branch_changes(wt: &str, base: Option<&str>) -> Result<Json, String> {
    let base = resolve_base(wt, base)?;
    let range = format!("{base}...HEAD");
    let out = run_git(
        Path::new(wt),
        &["-c", "core.quotepath=false", "diff", "--name-status", "-M", &range],
    )?;
    let mut list = Vec::new();
    for line in out.lines() {
        if line.trim().is_empty() {
            continue;
        }
        let parts: Vec<&str> = line.split('\t').collect();
        let code = parts.first().and_then(|c| c.chars().next()).unwrap_or('M');
        let Some(file) = parts.last() else { continue };
        let status = if code == 'R' { 'M' } else { code };
        let mut m = Json::obj();
        m.insert("path".into(), Json::from(*file));
        m.insert("status".into(), Json::from(status.to_string()));
        list.push(Json::Obj(m));
    }
    Ok(Json::Arr(list))
}

/// Unified diff of committed branch changes against the merge-base with `base`.
pub fn branch_diff(wt: &str, rel: Option<&str>, base: Option<&str>) -> Result<String, String> {
    let root = Path::new(wt);
    let base = resolve_base(wt, base)?;
    let range = format!("{base}...HEAD");
    let mut args = vec!["-c", "core.quotepath=false", "diff", range.as_str()];
    if let Some(r) = rel.filter(|s| !s.is_empty()) {
        safe_resolve_inside(root, r)?;
        args.push("--");
        args.push(r);
    }
    run_git(root, &args)
}

/// Merges a worktree branch into its base branch (checked out in the primary worktree).
///
/// `strategy` is `"no-ff"` or `"squash"`. Refuses if either side has uncommitted changes or the
/// branch has nothing new. On conflict the merge is aborted so the repository is left untouched
/// and `{ merged: false, conflicts: [...] }` is returned. With `cleanup`, the worktree and its
/// branch are removed after a successful merge; `branchTip` allows recovering the branch.
pub fn merge_worktree(
    wt: &str,
    strategy: &str,
    message: Option<&str>,
    cleanup: bool,
    before_cleanup: &dyn Fn(),
) -> Result<Json, String> {
    if strategy != "no-ff" && strategy != "squash" {
        return Err(format!("Unknown merge strategy: '{strategy}'"));
    }
    let wt_path = Path::new(wt);
    let (root, is_git) = resolve_workspace_path(wt)?;
    if !is_git {
        return Err("Not a Git repository".to_string());
    }
    let base = detect_base_branch(wt).ok_or("This worktree has no base branch to merge into")?;
    let branch = run_git(wt_path, &["rev-parse", "--abbrev-ref", "HEAD"])?.trim().to_string();
    if branch.is_empty() || branch == "HEAD" {
        return Err("Cannot merge a detached HEAD".to_string());
    }
    if count_dirty(wt_path) > 0 {
        return Err("Commit or discard uncommitted changes in the worktree before merging".to_string());
    }
    if count_dirty(&root) > 0 {
        return Err(format!("The primary worktree ({base}) has uncommitted changes; clean it before merging"));
    }
    let ahead = branch_summary(wt, Some(&base)).get("ahead").and_then(Json::as_i64).unwrap_or(0);
    if ahead == 0 {
        return Err(format!("Nothing to merge: '{branch}' has no commits beyond '{base}'"));
    }

    let pre_merge_head = run_git(&root, &["rev-parse", "HEAD"])?.trim().to_string();
    let default_msg = format!("Merge branch '{branch}' into {base}");
    let msg = message.map(str::trim).filter(|m| !m.is_empty()).unwrap_or(&default_msg).to_string();
    let attempt = if strategy == "squash" {
        run_git(&root, &["merge", "--squash", &branch])
            .and_then(|_| run_git(&root, &["commit", "-m", &msg]))
    } else {
        run_git(&root, &["merge", "--no-ff", "-m", &msg, &branch])
    };

    let mut result = Json::obj();
    result.insert("base".into(), Json::from(base.as_str()));
    result.insert("branch".into(), Json::from(branch.as_str()));
    if let Err(err) = attempt {
        let conflicts: Vec<Json> = run_git(&root, &["diff", "--name-only", "--diff-filter=U"])
            .unwrap_or_default()
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(Json::from)
            .collect();
        // Leave the primary worktree exactly as it was.
        let _ = run_git(&root, &["merge", "--abort"]);
        let _ = run_git(&root, &["reset", "--merge"]);
        if conflicts.is_empty() {
            return Err(err);
        }
        result.insert("merged".into(), Json::from(false));
        result.insert("conflicts".into(), Json::Arr(conflicts));
        result.insert("cleaned".into(), Json::from(false));
        return Ok(Json::Obj(result));
    }

    result.insert("merged".into(), Json::from(true));
    result.insert("conflicts".into(), Json::Arr(Vec::new()));
    // What "undo" needs: where the primary checkout was, and where the merge left it.
    result.insert("repoPath".into(), Json::from(root.to_string_lossy().to_string()));
    result.insert("worktreePath".into(), Json::from(wt));
    result.insert("preMergeHead".into(), Json::from(pre_merge_head));
    result.insert(
        "mergedHead".into(),
        Json::from(run_git(&root, &["rev-parse", "HEAD"])?.trim().to_string()),
    );
    let tip = run_git(wt_path, &["rev-parse", "HEAD"]).map(|s| s.trim().to_string()).unwrap_or_default();
    let mut cleaned = false;
    if cleanup {
        let root_s = root.to_string_lossy().to_string();
        // Release terminals holding the directory (required on Windows) only once the merge landed.
        before_cleanup();
        remove_worktree(&root_s, wt, false, "none", &|| {})?;
        // `-D`: a squash merge leaves the branch unmerged by ancestry even though its content landed.
        run_git(&root, &["branch", "-D", &branch])?;
        cleaned = true;
        result.insert("branchTip".into(), Json::from(tip));
    }
    result.insert("cleaned".into(), Json::from(cleaned));
    Ok(Json::Obj(result))
}

fn is_commit_id(s: &str) -> bool {
    (7..=64).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Undoes a merge made by `merge_worktree`: resets the base branch to where it was before.
///
/// Only allowed while it is safe, so nothing newer can be lost: the primary checkout must still be
/// on `base` at exactly the commit the merge produced, with no uncommitted changes. If the merge
/// removed the worktree and branch, both are recreated from `branchTip`.
pub fn undo_merge(p: &Json) -> Result<Json, String> {
    let get = |k: &str| p.get(k).and_then(Json::as_str).filter(|v| !v.is_empty());
    let repo = get("repoPath").ok_or("Missing repoPath")?;
    let base = get("base").ok_or("Missing base")?;
    let branch = get("branch").ok_or("Missing branch")?;
    let pre = get("preMergeHead").ok_or("Missing preMergeHead")?;
    let merged = get("mergedHead").ok_or("Missing mergedHead")?;
    let tip = get("branchTip");
    if !is_commit_id(pre) || !is_commit_id(merged) || tip.is_some_and(|t| !is_commit_id(t)) {
        return Err("Invalid commit id".to_string());
    }
    if branch.starts_with('-') || branch.contains("..") || branch.contains(' ') {
        return Err(format!("Invalid branch name: {branch}"));
    }
    let (root, is_git) = resolve_workspace_path(repo)?;
    if !is_git {
        return Err("Not a Git repository".to_string());
    }
    let current = run_git(&root, &["rev-parse", "--abbrev-ref", "HEAD"])?.trim().to_string();
    if current != base {
        return Err(format!("The primary checkout is on '{current}', not '{base}'; switch back to '{base}' to undo the merge"));
    }
    let head = run_git(&root, &["rev-parse", "HEAD"])?.trim().to_string();
    if !head.starts_with(merged) && !merged.starts_with(&head) {
        return Err(format!(
            "'{base}' has new commits since this merge, so it cannot be undone automatically. Use `git revert -m 1 {merged}` instead."
        ));
    }
    if count_dirty(&root) > 0 {
        return Err(format!("The primary checkout ({base}) has uncommitted changes; clean it before undoing the merge"));
    }
    run_git(&root, &["reset", "--hard", pre])?;

    let mut restored: Option<String> = None;
    if let Some(tip) = tip {
        if run_git(&root, &["show-ref", "--verify", &format!("refs/heads/{branch}")]).is_err() {
            run_git(&root, &["branch", branch, tip])?;
        }
        if let Some(wt) = get("worktreePath") {
            if !Path::new(wt).exists() {
                run_git(&root, &["worktree", "add", wt, branch])?;
                restored = Some(wt.to_string());
            }
        }
    }
    let mut out = Json::obj();
    out.insert("undone".into(), Json::from(true));
    out.insert("restoredWorktreePath".into(), restored.map(Json::from).unwrap_or(Json::Null));
    Ok(Json::Obj(out))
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

        remove_worktree(&repo_s, &wt, true, "none", &|| {}).unwrap();
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn compares_branch_against_base_after_commit() {
        let base = std::env::temp_dir().join(format!("manta-native-branch-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let repo = base.join("demo");
        fs::create_dir_all(&repo).unwrap();
        let ident = ["-c", "user.name=Test", "-c", "user.email=test@example.org"];
        let commit = |dir: &Path, msg: &str| {
            let mut args = ident.to_vec();
            args.extend(["commit", "-qm", msg]);
            run_git(dir, &args).unwrap();
        };
        run_git(&repo, &["init", "-q", "-b", "main"]).unwrap();
        fs::write(repo.join("hello.txt"), "before\n").unwrap();
        run_git(&repo, &["add", "."]).unwrap();
        commit(&repo, "init");

        let repo_s = repo.to_string_lossy().to_string();
        let wt = create_worktree(&repo_s, "feat/cmp", None).unwrap();
        assert_eq!(detect_base_branch(&repo_s), None);
        assert!(matches!(branch_summary(&repo_s, None), Json::Null));
        assert_eq!(detect_base_branch(&wt).as_deref(), Some("main"));

        write_file_safe(&wt, "new.txt", "hi\n").unwrap();
        write_file_safe(&wt, "hello.txt", "before\nline3\n").unwrap();
        run_git(Path::new(&wt), &["add", "-A"]).unwrap();
        commit(Path::new(&wt), "agent work");

        // Uncommitted view is empty after the commit; the branch view still shows the work.
        assert!(git_status(&wt).as_arr().unwrap().is_empty());
        let sum = branch_summary(&wt, None);
        assert_eq!(sum.get("base").and_then(Json::as_str), Some("main"));
        assert_eq!(sum.get("ahead").and_then(Json::as_i64), Some(1));
        assert_eq!(sum.get("behind").and_then(Json::as_i64), Some(0));
        assert_eq!(sum.get("files").and_then(Json::as_i64), Some(2));
        let changes = branch_changes(&wt, None).unwrap();
        let mut seen: Vec<String> = changes
            .as_arr()
            .unwrap()
            .iter()
            .map(|c| {
                format!(
                    "{}:{}",
                    c.get("status").and_then(Json::as_str).unwrap(),
                    c.get("path").and_then(Json::as_str).unwrap()
                )
            })
            .collect();
        seen.sort();
        assert_eq!(seen, vec!["A:new.txt".to_string(), "M:hello.txt".to_string()]);
        assert!(branch_diff(&wt, Some("hello.txt"), None).unwrap().contains("+line3"));

        // Advancing main shows up as behind without leaking into the branch diff.
        fs::write(repo.join("main-only.txt"), "x\n").unwrap();
        run_git(&repo, &["add", "."]).unwrap();
        commit(&repo, "main moves");
        assert_eq!(branch_summary(&wt, None).get("behind").and_then(Json::as_i64), Some(1));
        let after = branch_changes(&wt, None).unwrap();
        assert!(!after
            .as_arr()
            .unwrap()
            .iter()
            .any(|c| c.get("path").and_then(Json::as_str) == Some("main-only.txt")));

        // Option-like refs, unknown refs, and path escapes are rejected.
        assert!(branch_diff(&wt, None, Some("--output=/tmp/x")).is_err());
        assert!(branch_changes(&wt, Some("no-such-ref")).is_err());
        assert!(branch_diff(&wt, Some("../escape.txt"), None).is_err());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn undoes_a_merge_only_while_it_is_safe_and_restores_the_worktree() {
        let base = std::env::temp_dir().join(format!("manta-native-undo-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let repo = base.join("demo");
        fs::create_dir_all(&repo).unwrap();
        run_git(&repo, &["init", "-q", "-b", "main"]).unwrap();
        run_git(&repo, &["config", "user.name", "Test"]).unwrap();
        run_git(&repo, &["config", "user.email", "test@example.org"]).unwrap();
        fs::write(repo.join("hello.txt"), "before\n").unwrap();
        run_git(&repo, &["add", "."]).unwrap();
        run_git(&repo, &["commit", "-qm", "init"]).unwrap();
        let repo_s = repo.to_string_lossy().to_string();
        let params = |res: &Json| {
            let mut m = Json::obj();
            m.insert("base".into(), Json::from("main"));
            for k in ["repoPath", "worktreePath", "preMergeHead", "mergedHead", "branch", "branchTip"] {
                if let Some(v) = res.get(k) {
                    m.insert(k.into(), v.clone());
                }
            }
            Json::Obj(m)
        };
        let commit_all = |dir: &Path, msg: &str| {
            run_git(dir, &["add", "-A"]).unwrap();
            run_git(dir, &["commit", "-qm", msg]).unwrap();
        };
        let init_head = run_git(&repo, &["rev-parse", "HEAD"]).unwrap();

        // Merge with cleanup, then undo: main is back, branch and worktree are restored.
        let wt = create_worktree(&repo_s, "feat/undo", None).unwrap();
        write_file_safe(&wt, "a.txt", "a\n").unwrap();
        commit_all(Path::new(&wt), "add a");
        let res = merge_worktree(&wt, "no-ff", None, true, &|| {}).unwrap();
        assert!(repo.join("a.txt").exists() && !Path::new(&wt).exists());
        let out = undo_merge(&params(&res)).unwrap();
        assert_eq!(run_git(&repo, &["rev-parse", "HEAD"]).unwrap(), init_head);
        assert!(!repo.join("a.txt").exists(), "merged file is gone from main");
        assert!(list_branches(&repo_s).contains(&"feat/undo".to_string()), "branch restored");
        assert!(Path::new(&wt).join("a.txt").exists(), "worktree restored with the agent's work");
        assert_eq!(out.get("restoredWorktreePath").and_then(Json::as_str), Some(wt.as_str()));

        // Squash merge without cleanup undoes too (single-parent commit).
        let res = merge_worktree(&wt, "squash", Some("Add a"), false, &|| {}).unwrap();
        undo_merge(&params(&res)).unwrap();
        assert_eq!(run_git(&repo, &["rev-parse", "HEAD"]).unwrap(), init_head);

        // New commits on main after the merge make an automatic undo unsafe: refuse, change nothing.
        let res = merge_worktree(&wt, "no-ff", None, false, &|| {}).unwrap();
        fs::write(repo.join("later.txt"), "later\n").unwrap();
        commit_all(&repo, "later work");
        let head_after = run_git(&repo, &["rev-parse", "HEAD"]).unwrap();
        let err = undo_merge(&params(&res)).unwrap_err();
        assert!(err.contains("new commits"), "{err}");
        assert_eq!(run_git(&repo, &["rev-parse", "HEAD"]).unwrap(), head_after);

        // Rejects ids that are not commit hashes (they would otherwise reach git as arguments).
        let mut bad = params(&res);
        if let Json::Obj(m) = &mut bad {
            m.insert("preMergeHead".into(), Json::from("--hard"));
        }
        assert!(undo_merge(&bad).unwrap_err().contains("Invalid commit id"));
        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn merges_worktree_branch_and_aborts_on_conflict() {
        let base = std::env::temp_dir().join(format!("manta-native-merge-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let repo = base.join("demo");
        fs::create_dir_all(&repo).unwrap();
        run_git(&repo, &["init", "-q", "-b", "main"]).unwrap();
        run_git(&repo, &["config", "user.name", "Test"]).unwrap();
        run_git(&repo, &["config", "user.email", "test@example.org"]).unwrap();
        fs::write(repo.join("hello.txt"), "before\n").unwrap();
        run_git(&repo, &["add", "."]).unwrap();
        run_git(&repo, &["commit", "-qm", "init"]).unwrap();
        let repo_s = repo.to_string_lossy().to_string();
        let commit_all = |dir: &Path, msg: &str| {
            run_git(dir, &["add", "-A"]).unwrap();
            run_git(dir, &["commit", "-qm", msg]).unwrap();
        };

        // Guards: primary worktree, nothing to merge, bad strategy, dirty worktree.
        assert!(merge_worktree(&repo_s, "no-ff", None, false, &|| {}).is_err());
        let wt = create_worktree(&repo_s, "feat/ok", None).unwrap();
        assert!(merge_worktree(&wt, "no-ff", None, false, &|| {}).unwrap_err().contains("Nothing to merge"));
        assert!(merge_worktree(&wt, "rebase", None, false, &|| {}).is_err());
        write_file_safe(&wt, "a.txt", "a\n").unwrap();
        assert!(merge_worktree(&wt, "no-ff", None, false, &|| {}).unwrap_err().contains("uncommitted"));
        commit_all(Path::new(&wt), "add a");

        // Successful --no-ff merge with cleanup removes worktree and branch, keeps a merge commit.
        let res = merge_worktree(&wt, "no-ff", None, true, &|| {}).unwrap();
        assert_eq!(res.get("merged").and_then(Json::as_bool), Some(true));
        assert_eq!(res.get("cleaned").and_then(Json::as_bool), Some(true));
        assert!(repo.join("a.txt").exists());
        assert!(!Path::new(&wt).exists());
        assert!(!list_branches(&repo_s).contains(&"feat/ok".to_string()));
        let parents = run_git(&repo, &["log", "-1", "--pretty=%P"]).unwrap();
        assert_eq!(parents.split_whitespace().count(), 2);
        let tip = res.get("branchTip").and_then(Json::as_str).unwrap().to_string();
        run_git(&repo, &["branch", "recovered", &tip]).unwrap();

        // Squash merge produces a single-parent commit with the given message.
        let wt2 = create_worktree(&repo_s, "feat/squash", None).unwrap();
        write_file_safe(&wt2, "b.txt", "1\n").unwrap();
        commit_all(Path::new(&wt2), "b1");
        write_file_safe(&wt2, "b.txt", "2\n").unwrap();
        commit_all(Path::new(&wt2), "b2");
        let res = merge_worktree(&wt2, "squash", Some("Add b"), false, &|| {}).unwrap();
        assert_eq!(res.get("merged").and_then(Json::as_bool), Some(true));
        assert_eq!(run_git(&repo, &["log", "-1", "--pretty=%s"]).unwrap().trim(), "Add b");
        assert_eq!(run_git(&repo, &["log", "-1", "--pretty=%P"]).unwrap().split_whitespace().count(), 1);
        assert!(Path::new(&wt2).exists(), "no cleanup requested");

        // Conflict: merge is aborted, conflicts reported, primary worktree left clean.
        let wt3 = create_worktree(&repo_s, "feat/conflict", None).unwrap();
        write_file_safe(&wt3, "hello.txt", "branch side\n").unwrap();
        commit_all(Path::new(&wt3), "branch edit");
        fs::write(repo.join("hello.txt"), "main side\n").unwrap();
        commit_all(&repo, "main edit");
        let head_before = run_git(&repo, &["rev-parse", "HEAD"]).unwrap();
        let res = merge_worktree(&wt3, "no-ff", None, true, &|| {}).unwrap();
        assert_eq!(res.get("merged").and_then(Json::as_bool), Some(false));
        let conflicts = res.get("conflicts").and_then(Json::as_arr).unwrap();
        assert_eq!(conflicts[0].as_str(), Some("hello.txt"));
        assert_eq!(count_dirty(&repo), 0);
        assert_eq!(run_git(&repo, &["rev-parse", "HEAD"]).unwrap(), head_before);
        assert!(Path::new(&wt3).exists(), "conflicting worktree must be kept");

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn removes_worktree_with_branch_cleanup_modes() {
        let base = std::env::temp_dir().join(format!("manta-native-rmbranch-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let repo = base.join("demo");
        fs::create_dir_all(&repo).unwrap();
        run_git(&repo, &["init", "-q", "-b", "main"]).unwrap();
        run_git(&repo, &["config", "user.name", "Test"]).unwrap();
        run_git(&repo, &["config", "user.email", "test@example.org"]).unwrap();
        fs::write(repo.join("hello.txt"), "x\n").unwrap();
        run_git(&repo, &["add", "."]).unwrap();
        run_git(&repo, &["commit", "-qm", "init"]).unwrap();
        let repo_s = repo.to_string_lossy().to_string();
        let branches = || list_branches(&repo_s);

        assert!(remove_worktree(&repo_s, &repo_s, false, "none", &|| {}).is_err(), "primary is protected");
        assert!(remove_worktree(&repo_s, &repo_s, false, "bogus", &|| {}).is_err());

        // Unmerged commit: safe mode refuses *before* removing anything; force deletes both.
        let wt = create_worktree(&repo_s, "feat/unmerged", None).unwrap();
        write_file_safe(&wt, "n.txt", "n\n").unwrap();
        run_git(Path::new(&wt), &["add", "-A"]).unwrap();
        run_git(Path::new(&wt), &["commit", "-qm", "work"]).unwrap();
        let tip = run_git(Path::new(&wt), &["rev-parse", "HEAD"]).unwrap().trim().to_string();
        let err = remove_worktree(&repo_s, &wt, false, "safe", &|| {}).unwrap_err();
        assert!(err.contains("not merged"), "{err}");
        assert!(Path::new(&wt).exists() && branches().contains(&"feat/unmerged".to_string()));
        remove_worktree(&repo_s, &wt, false, "none", &|| {}).unwrap();
        assert!(branches().contains(&"feat/unmerged".to_string()), "none keeps the branch");
        run_git(&repo, &["worktree", "prune"]).unwrap();
        let wt = create_worktree(&repo_s, "feat/unmerged", None).unwrap();
        remove_worktree(&repo_s, &wt, false, "force", &|| {}).unwrap();
        assert!(!branches().contains(&"feat/unmerged".to_string()));
        run_git(&repo, &["branch", "recovered", &tip]).unwrap();

        // Already merged: safe mode deletes the branch along with the worktree.
        let wt = create_worktree(&repo_s, "feat/merged", None).unwrap();
        remove_worktree(&repo_s, &wt, false, "safe", &|| {}).unwrap();
        assert!(!Path::new(&wt).exists());
        assert!(!branches().contains(&"feat/merged".to_string()));

        let _ = fs::remove_dir_all(&base);
    }
}
