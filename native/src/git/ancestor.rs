use super::{resolve_workspace_path, run_git};
use crate::{json::Json, security::safe_resolve_inside};
use std::path::Path;

/// null is reserved for a path absent from a valid, unique common ancestor.
pub fn merge_base_file(source: &str, target: &str, file: &str) -> Result<Json, String> {
    let (root, is_git) = resolve_workspace_path(source)?;
    if !is_git || resolve_workspace_path(target)? != (root, true) {
        return Err("Select two worktrees of the same repository".into());
    }
    let cwd = Path::new(source);
    if file.is_empty()
        || file.contains(['\\', ':'])
        || file
            .split('/')
            .any(|p| matches!(p, "" | "." | "..") || p.eq_ignore_ascii_case(".git"))
    {
        return Err("Invalid file path".into());
    }
    safe_resolve_inside(cwd, file)?;
    let other = run_git(Path::new(target), &["rev-parse", "--verify", "HEAD"])?;
    let ancestor = run_git(cwd, &["merge-base", "--all", "HEAD", other.trim()])?;
    let sha = ancestor.trim();
    if !matches!(sha.len(), 40 | 64) || !sha.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("No unique merge base".into());
    }
    let row = run_git(
        cwd,
        &[
            "--literal-pathspecs",
            "ls-tree",
            "-lz",
            "--full-tree",
            sha,
            "--",
            file,
        ],
    )?;
    if row.is_empty() {
        return Ok(Json::Null);
    }
    let (info, name) = row
        .trim_end_matches('\0')
        .split_once('\t')
        .ok_or("Invalid Git entry")?;
    let fields: Vec<_> = info.split_whitespace().collect();
    if name != file
        || fields.len() != 4
        || !matches!(fields[0], "100644" | "100755")
        || fields[1] != "blob"
        || fields[3].parse::<usize>().unwrap_or(usize::MAX) > 262144
    {
        return Err("Expected a regular base file up to 256 KiB".into());
    }
    let text = run_git(cwd, &["cat-file", "blob", fields[2]])?;
    if text.contains(['\0', '\u{fffd}']) {
        return Err("Unsupported base file encoding".into());
    }
    Ok(Json::Str(text))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reads_ancestor_not_current_head() {
        let dir = std::env::temp_dir().join(crate::security::generate_token());
        let repo = dir.join("repo");
        let other = dir.join("agent");
        std::fs::create_dir_all(&repo).unwrap();
        let git = |cwd: &Path, args: &[&str]| {
            run_git(
                cwd,
                &[
                    &[
                        "-c",
                        "user.name=QA",
                        "-c",
                        "user.email=qa@localhost",
                        "-c",
                        "core.autocrlf=false",
                    ][..],
                    args,
                ]
                .concat(),
            )
            .unwrap()
        };
        git(&repo, &["init", "-b", "main"]);
        std::fs::write(repo.join("a[1].txt"), "base\n").unwrap();
        git(&repo, &["add", "-A"]);
        git(&repo, &["commit", "-m", "base"]);
        let a = repo.to_str().unwrap();
        let b = other.to_str().unwrap();
        git(&repo, &["worktree", "add", "-b", "agent", b]);
        for p in [&repo, &other] {
            std::fs::write(p.join("a[1].txt"), p.to_string_lossy().as_bytes()).unwrap();
            git(p, &["commit", "-am", "update"]);
        }
        assert_eq!(
            merge_base_file(a, b, "a[1].txt").unwrap().as_str(),
            Some("base\n")
        );
        assert_eq!(merge_base_file(a, b, "new").unwrap(), Json::Null);
        assert!(merge_base_file(a, b, "../a").is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
}
