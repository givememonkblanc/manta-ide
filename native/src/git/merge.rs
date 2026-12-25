//! Git status, diffs, branch comparison, safe merge/undo, and commit/PR actions.

use std::fs;
use std::path::Path;
use std::process::Command;

use crate::json::Json;
use crate::security::{hide_console_window, safe_resolve_inside};

use super::{count_dirty, remove_worktree, resolve_workspace_path, run_git};

pub fn git_status(wt: &str) -> Json {
    let root = Path::new(wt);
    let Ok(out) = run_git(root, &["-c", "core.quotepath=false", "status", "--porcelain=v1", "-uall"]) else {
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
        let untracked = x == '?' && y == '?';
        let staged = !untracked && x != ' ';
        let unstaged = !untracked && y != ' ';
        let status = if untracked {
            "?".to_string()
        } else if y != ' ' {
            y.to_string()
        } else {
            x.to_string()
        };
        let mut m = Json::obj();
        m.insert("path".into(), Json::from(file_path));
        m.insert("status".into(), Json::from(status));
        m.insert("staged".into(), Json::from(staged));
        m.insert("unstaged".into(), Json::from(unstaged));
        m.insert("untracked".into(), Json::from(untracked));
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
        Some(r) => {
            safe_resolve_inside(root, r)?;
            run_git(root, &["add", "--", r]).map(|_| ())
        }
        None => run_git(root, &["add", "-A"]).map(|_| ()),
    }
}

pub fn git_unstage(wt: &str, rel: Option<&str>) -> Result<(), String> {
    let root = Path::new(wt);
    match rel.filter(|s| !s.is_empty()) {
        Some(r) => {
            safe_resolve_inside(root, r)?;
            run_git(root, &["reset", "HEAD", "--", r]).map(|_| ())
        }
        None => run_git(root, &["reset", "HEAD"]).map(|_| ()),
    }
}

pub fn git_discard(wt: &str, rel: &str) -> Result<(), String> {
    let root = Path::new(wt);
    let p = safe_resolve_inside(root, rel)?;
    if run_git(root, &["ls-files", "--error-unmatch", "--", rel]).is_ok() {
        run_git(root, &["checkout", "--", rel]).map(|_| ())
    } else if p.is_file() {
        fs::remove_file(p).map_err(|e| e.to_string())
    } else {
        Ok(())
    }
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
    let out = run_git(Path::new(wt), &["push", "-u", "origin", "HEAD"])?;
    let t = out.trim();
    Ok(if t.is_empty() { "Pushed to origin".to_string() } else { t.to_string() })
}

pub fn git_pull(wt: &str) -> Result<String, String> {
    let out = run_git(Path::new(wt), &["pull", "--ff-only"])?;
    let t = out.trim();
    Ok(if t.is_empty() { "Already up to date".to_string() } else { t.to_string() })
}

pub fn git_create_pr(wt: &str, title: &str, body: &str) -> Result<String, String> {
    let clean_title = title.trim();
    if clean_title.is_empty() {
        return Err("PR title cannot be empty".to_string());
    }
    let body_text = if body.trim().is_empty() { "Created from Manta IDE" } else { body.trim() };
    let mut cmd = Command::new("gh");
    cmd.args(["pr", "create", "--title", clean_title, "--body", body_text])
        .current_dir(wt)
        .env("GIT_TERMINAL_PROMPT", "0");
    hide_console_window(&mut cmd);
    let out = cmd
        .output()
        .map_err(|e| format!("GitHub CLI (gh) unavailable: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}
