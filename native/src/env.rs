//! "Is everything installed?" report for the first-run screen. Looks tools up on PATH without
//! running them, so it is instant and has no side effects.

use crate::json::Json;
use std::path::{Path, PathBuf};

/// (id, label, what to run to install it)
const TOOLS: &[(&str, &str, &str)] = &[
    ("git", "Git", "https://git-scm.com/downloads"),
    ("manta", "Manta CLI", "https://github.com/givememonkblanc/manta"),
    ("codex", "Codex CLI", "npm i -g @openai/codex"),
    ("agy", "Antigravity (agy)", "https://antigravity.google"),
];

/// Searches `path_var` (an OS PATH string) for an executable called `name`.
pub fn find_in_path(name: &str, path_var: &str) -> Option<PathBuf> {
    let exts: &[&str] = if cfg!(windows) { &[".exe", ".cmd", ".bat"] } else { &[""] };
    for dir in std::env::split_paths(path_var) {
        if !dir.is_absolute() {
            continue;
        }
        for ext in exts {
            let candidate = dir.join(format!("{name}{ext}"));
            if is_executable(&candidate) {
                return Some(candidate);
            }
        }
    }
    None
}

fn is_executable(p: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(p) else { return false };
    if !meta.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }
    #[cfg(not(unix))]
    {
        true
    }
}

fn locate(id: &str, path_var: &str) -> Option<PathBuf> {
    if id == "manta" {
        // The same resolution the terminal uses, including a CLI bundled next to the app.
        let resolved = crate::terminal::resolve_manta_bin();
        let p = PathBuf::from(&resolved);
        if p.is_absolute() && p.is_file() {
            return Some(p);
        }
    }
    find_in_path(id, path_var)
}

pub fn check_environment() -> Json {
    let path_var = std::env::var("PATH").unwrap_or_default();
    let tools = TOOLS
        .iter()
        .map(|(id, label, install)| {
            let found = locate(id, &path_var);
            let mut m = Json::obj();
            m.insert("id".into(), Json::from(*id));
            m.insert("label".into(), Json::from(*label));
            m.insert("found".into(), Json::from(found.is_some()));
            m.insert(
                "path".into(),
                found.map(|p| Json::from(p.to_string_lossy().to_string())).unwrap_or(Json::Null),
            );
            m.insert("install".into(), Json::from(*install));
            Json::Obj(m)
        })
        .collect::<Vec<_>>();
    let mut out = Json::obj();
    out.insert("tools".into(), Json::from(tools));
    Json::Obj(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_executables_only_and_skips_relative_dirs() {
        let dir = std::env::temp_dir().join(format!("manta-env-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let name = if cfg!(windows) { "faketool.exe" } else { "faketool" };
        let tool = dir.join(name);
        std::fs::write(&tool, "x").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tool, std::fs::Permissions::from_mode(0o755)).unwrap();
            std::fs::write(dir.join("notexec"), "x").unwrap();
            assert!(find_in_path("notexec", dir.to_str().unwrap()).is_none(), "non-executable file");
        }
        assert_eq!(find_in_path("faketool", dir.to_str().unwrap()), Some(tool));
        assert!(find_in_path("faketool", "relative/dir").is_none());
        assert!(find_in_path("nope", dir.to_str().unwrap()).is_none());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn report_lists_every_tool_with_install_hint() {
        let Json::Obj(m) = check_environment() else { panic!("object") };
        let Some(Json::Arr(tools)) = m.get("tools") else { panic!("tools") };
        assert_eq!(tools.len(), TOOLS.len());
        for t in tools {
            let Json::Obj(t) = t else { panic!() };
            for key in ["id", "label", "found", "path", "install"] {
                assert!(t.contains_key(key), "missing {key}");
            }
        }
    }
}
