//! Agent documents (thought records) live in Manta's private store, never in the project.
//!
//! They describe what a person intended and decided. A code repository — especially a public
//! one — must not carry them, so the IDE does not write them into the worktree. The store's
//! location is owned by the Manta CLI (`manta docs path`), which keys it by the project's Git
//! remote; the IDE asks the CLI where it is and reads and writes files there.

use std::path::PathBuf;
use std::process::Command;

use crate::json::Json;
use crate::security::hide_console_window;

fn manta(worktree: &str, args: &[&str]) -> Result<String, String> {
    let bin = crate::terminal::resolve_manta_bin();
    let mut cmd = Command::new(&bin);
    cmd.args(args).current_dir(worktree);
    hide_console_window(&mut cmd);
    let out = cmd.output().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            "Thought records need the Manta CLI (`manta`), which keeps them in a private store outside the project. It was not found."
                .to_string()
        } else {
            format!("Could not run manta: {e}")
        }
    })?;
    if !out.status.success() {
        let err = String::from_utf8_lossy(&out.stderr).trim().to_string();
        // An older CLI has no `docs` command.
        return Err(if err.contains("unrecognized subcommand") || err.contains("unexpected argument") {
            "This Manta CLI is too old to keep thought records privately. Update Manta.".to_string()
        } else if err.is_empty() {
            "manta docs failed".to_string()
        } else {
            err.chars().take(300).collect()
        });
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

/// The private folder for the project that `worktree` belongs to.
pub fn docs_dir(worktree: &str) -> Result<PathBuf, String> {
    let path = manta(worktree, &["docs", "path"])?;
    if path.is_empty() {
        return Err("manta docs path returned nothing".to_string());
    }
    Ok(PathBuf::from(path))
}

pub fn list(worktree: &str, rel: &str) -> Result<Json, String> {
    let dir = docs_dir(worktree)?;
    if !dir.join(rel).is_dir() {
        return Ok(Json::Arr(Vec::new())); // nothing recorded yet
    }
    crate::git::list_dir(&dir.to_string_lossy(), rel)
}

pub fn read(worktree: &str, rel: &str) -> Result<Json, String> {
    crate::git::read_file_safe(&docs_dir(worktree)?.to_string_lossy(), rel)
}

pub fn write(worktree: &str, rel: &str, content: &str) -> Result<(), String> {
    let dir = docs_dir(worktree)?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    crate::git::write_file_safe(&dir.to_string_lossy(), rel, content)?;
    // Recording the change in the store's history is a bonus; the file is already written.
    let _ = manta(worktree, &["docs", "commit", "--message", &format!("ide: {rel}")]);
    Ok(())
}
