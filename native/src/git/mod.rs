//! Native Rust Git worktrees, file inspector, diff/merge engine, and workspace store.

pub mod folder;
mod files;
mod merge;
mod ancestor;
pub use ancestor::merge_base_file;
mod store;

pub use files::*;
pub use merge::*;
pub use store::*;

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crate::json::Json;
use crate::security::{canonical_path, hide_console_window};

pub(super) fn run_git(cwd: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.args(args).current_dir(cwd).env("GIT_TERMINAL_PROMPT", "0");
    hide_console_window(&mut cmd);
    let out = cmd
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

pub(super) fn count_dirty(dir: &Path) -> usize {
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
            // (canonical path, HEAD, branch) for each worktree, in `git worktree list` order.
            let mut entries: Vec<(PathBuf, String, String)> = Vec::new();
            let mut cur: Option<(String, String, String)> = None;
            for line in raw.lines() {
                if let Some(rest) = line.strip_prefix("worktree ") {
                    if let Some((p, h, b)) = cur.take() {
                        entries.push((canonical_path(Path::new(&p)), h, b));
                    }
                    cur = Some((rest.trim().to_string(), String::new(), String::new()));
                } else if let Some(rest) = line.strip_prefix("HEAD ") {
                    if let Some(c) = cur.as_mut() {
                        c.1 = rest.trim().to_string();
                    }
                } else if let Some(rest) = line.strip_prefix("branch ") {
                    if let Some(c) = cur.as_mut() {
                        c.2 = rest.trim().trim_start_matches("refs/heads/").to_string();
                    }
                }
            }
            if let Some((p, h, b)) = cur.take() {
                entries.push((canonical_path(Path::new(&p)), h, b));
            }
            // `git status` is the slow part; run it for all worktrees at once.
            let dirty: Vec<usize> = std::thread::scope(|scope| {
                let handles: Vec<_> = entries
                    .iter()
                    .map(|(p, _, _)| scope.spawn(move || count_dirty(p)))
                    .collect();
                handles.into_iter().map(|h| h.join().unwrap_or(0)).collect()
            });
            for ((cp, h, b), dirty_count) in entries.iter().zip(dirty) {
                let mut m = Json::obj();
                m.insert("path".into(), Json::from(cp.to_string_lossy().to_string()));
                m.insert(
                    "branch".into(),
                    Json::from(if b.is_empty() { "(detached)" } else { b.as_str() }),
                );
                m.insert("head".into(), Json::from(h.chars().take(7).collect::<String>()));
                m.insert("isMain".into(), Json::from(*cp == root));
                m.insert("dirtyCount".into(), Json::from(dirty_count));
                worktrees.push(Json::Obj(m));
            }
        }
    }
    if worktrees.is_empty() {
        let mut m = Json::obj();
        m.insert("path".into(), Json::from(root_str.clone()));
        // A plain folder has no branch: label it with the folder's own name, not a placeholder.
        m.insert("branch".into(), Json::from(if is_git { "main" } else { name.as_str() }));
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

/// Commits on the current branch, newest first: `{hash, subject, author, date}`. `since` is an
/// ISO timestamp; with it only commits made after that moment are returned.
pub fn git_log(wt: &str, since: Option<&str>, limit: i64) -> Json {
    let limit = limit.clamp(1, 500).to_string();
    // Unit separator between fields: subjects can contain anything printable.
    let mut args = vec!["log", "--no-color", "-n", limit.as_str(), "--format=%h%x1f%s%x1f%an%x1f%cI"];
    let since_arg;
    if let Some(ts) = since.map(str::trim).filter(|t| !t.is_empty() && !t.starts_with('-')) {
        since_arg = format!("--since={ts}");
        args.push(since_arg.as_str());
    }
    let Ok(out) = run_git(Path::new(wt), &args) else {
        return Json::Arr(Vec::new());
    };
    let commits = out
        .lines()
        .filter_map(|line| {
            let mut parts = line.split('\u{1f}');
            let mut m = Json::obj();
            m.insert("hash".into(), Json::from(parts.next()?));
            m.insert("subject".into(), Json::from(parts.next()?));
            m.insert("author".into(), Json::from(parts.next()?));
            m.insert("date".into(), Json::from(parts.next()?));
            Some(Json::Obj(m))
        })
        .collect();
    Json::Arr(commits)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_log_lists_commits_newest_first_and_filters_by_time() {
        let repo = std::env::temp_dir().join(format!("manta-native-log-{}", std::process::id()));
        let _ = fs::remove_dir_all(&repo);
        fs::create_dir_all(&repo).unwrap();
        run_git(&repo, &["init", "-q", "-b", "main"]).unwrap();
        let commit = |name: &str, subject: &str, date: &str| {
            fs::write(repo.join(name), subject).unwrap();
            run_git(&repo, &["add", "."]).unwrap();
            let mut cmd = Command::new("git");
            cmd.current_dir(&repo)
                .env("GIT_AUTHOR_DATE", date)
                .env("GIT_COMMITTER_DATE", date)
                .args(["-c", "user.name=Agent X", "-c", "user.email=x@example.org", "commit", "-qm", subject]);
            assert!(cmd.status().unwrap().success());
        };
        commit("a.txt", "first: 한글 제목", "2026-12-01T10:00:00+00:00");
        commit("b.txt", "second | with separators", "2026-12-20T10:00:00+00:00");
        let repo_s = repo.to_string_lossy().to_string();

        let all = git_log(&repo_s, None, 50);
        let all = all.as_arr().unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].get("subject").and_then(Json::as_str), Some("second | with separators"));
        assert_eq!(all[1].get("subject").and_then(Json::as_str), Some("first: 한글 제목"));
        assert_eq!(all[0].get("author").and_then(Json::as_str), Some("Agent X"));
        assert!(all[0].get("hash").and_then(Json::as_str).is_some_and(|h| h.len() >= 7));

        let recent = git_log(&repo_s, Some("2026-12-10T00:00:00+00:00"), 50);
        assert_eq!(recent.as_arr().unwrap().len(), 1);
        assert_eq!(git_log(&repo_s, None, 1).as_arr().unwrap().len(), 1);
        // Not a repository, or an option smuggled in as a timestamp: empty, never an error.
        assert_eq!(git_log(&std::env::temp_dir().to_string_lossy(), None, 5).as_arr().map(|a| a.len()), Some(0));
        assert_eq!(git_log(&repo_s, Some("--output=/tmp/x"), 50).as_arr().unwrap().len(), 2);
        let _ = fs::remove_dir_all(&repo);
    }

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

        // Verify git_status reports staged/unstaged/untracked flags and expands untracked dirs.
        write_file_safe(&wt, "nested/newfile.txt", "fresh\n").unwrap();
        let st = git_status(&wt);
        let items = st.as_arr().unwrap();
        let hello = items.iter().find(|e| e.get("path").and_then(Json::as_str) == Some("hello.txt")).unwrap();
        assert_eq!(hello.get("staged").and_then(Json::as_bool), Some(false));
        assert_eq!(hello.get("unstaged").and_then(Json::as_bool), Some(true));
        assert_eq!(hello.get("untracked").and_then(Json::as_bool), Some(false));
        let nested = items.iter().find(|e| e.get("path").and_then(Json::as_str) == Some("nested/newfile.txt")).unwrap();
        assert_eq!(nested.get("staged").and_then(Json::as_bool), Some(false));
        assert_eq!(nested.get("unstaged").and_then(Json::as_bool), Some(false));
        assert_eq!(nested.get("untracked").and_then(Json::as_bool), Some(true));

        // Verify list_dir / search_files schema matches TypeScript renderer contract (`relPath`, `text`).
        let dir_entries = list_dir(&wt, "").unwrap();
        let hello_entry = dir_entries
            .as_arr()
            .unwrap()
            .iter()
            .find(|e| e.get("name").and_then(Json::as_str) == Some("hello.txt"))
            .unwrap();
        assert_eq!(hello_entry.get("relPath").and_then(Json::as_str), Some("hello.txt"));

        let hits = search_files(&wt, "fresh").unwrap();
        let hit = &hits.as_arr().unwrap()[0];
        assert_eq!(hit.get("relPath").and_then(Json::as_str), Some("nested/newfile.txt"));
        assert_eq!(hit.get("line").and_then(Json::as_i64), Some(1));
        assert_eq!(hit.get("text").and_then(Json::as_str), Some("fresh"));

        let korean = Path::new(&wt).join("nested/한글.ts");
        fs::write(&korean, "const title = '모델';").unwrap();
        let names = list_all_files(&wt, "한글").unwrap();
        assert_eq!(names.as_arr().unwrap()[0].as_str(), Some("nested/한글.ts"));
        let body = search_files(&wt, "모델").unwrap();
        assert_eq!(body.as_arr().unwrap()[0].get("relPath").unwrap().as_str(), Some("nested/한글.ts"));
        fs::write(&korean, [255,216,255,0]).unwrap();
        assert_eq!(read_file_safe(&wt,"nested/한글.ts").unwrap().get("content").unwrap().as_str(), Some("[Binary file: 4 bytes]"));
        assert_eq!(read_image(&wt,"nested/한글.ts").unwrap().as_str(),Some("data:image/jpeg;base64,/9j/AA=="));
        assert!(read_image(&wt,"../outside").is_err());

        // Verify git_discard blocks traversal and removes untracked files cleanly.
        assert!(git_discard(&wt, "../escape.txt").is_err());
        git_discard(&wt, "nested/newfile.txt").unwrap();
        assert!(!Path::new(&wt).join("nested/newfile.txt").exists());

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
