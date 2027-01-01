//! "Is everything installed?" report for the first-run screen. Only the packaged CLI pair is executed.

use crate::json::Json;
use std::path::{Path, PathBuf};

/// (id, label, what to run to install it)
const TOOLS: &[(&str, &str, &str)] = &[
    ("git", "Git", "https://git-scm.com/downloads"),
    ("manta", "Manta CLI", "https://github.com/givememonkblanc/manta"),
    ("codex", "Codex CLI", "npm i -g @openai/codex"),
    ("agy", "Antigravity (agy)", "https://antigravity.google"),
    ("claude", "Claude Code", "npm i -g @anthropic-ai/claude-code"),
    ("opencode", "OpenCode", "npm i -g opencode-ai"),
];

// Start-menu launches do not inherit a developer shell's PATH. Only append
// known per-user installations, never search the project for executables.
#[cfg(windows)]
pub fn add_desktop_tools() {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let mut dirs: Vec<_> = std::env::split_paths(&path).collect();
    let mut add = |file: PathBuf| {
        if file.is_absolute() && file.is_file() {
            if let Some(dir) = file.parent() {
                if !dirs.iter().any(|d| d == dir) { dirs.push(dir.to_owned()); }
            }
        }
    };
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        if let Ok(bins) = std::fs::read_dir(local.join("OpenAI/Codex/bin")) {
            // The desktop runtime installs ripgrep separately. OpenCode's
            // file search uses it too, even when launched outside a shell.
            let bins: Vec<_> = bins.flatten().map(|e| e.path()).collect();
            for name in ["codex.exe", "rg.exe"] {
                if let Some(exe) = bins.iter().map(|dir| dir.join(name))
                    .filter(|p| p.is_file()).max_by_key(|p| p.metadata().and_then(|m| m.modified()).ok()) {
                    add(exe);
                }
            }
        }
        add(local.join("agy/bin/agy.exe"));
        add(local.join("Programs/Antigravity/bin/agy.cmd"));
        add(local.join("Programs/Git/cmd/git.exe"));
    }
    if let Some(home) = std::env::var_os("USERPROFILE").map(PathBuf::from) {
        for tool in ["claude.exe","agy.exe","opencode.exe"] {
            add(home.join(".local/bin").join(tool));
        }
        add(home.join(".antigravity/antigravity/bin/agy.exe"));
        let runtime = home.join(".cache/codex-runtimes/codex-primary-runtime/dependencies");
        add(runtime.join("native/git/cmd/git.exe"));
        add(runtime.join("node/bin/node.exe"));
    }
    if let Ok(joined) = std::env::join_paths(dirs) { std::env::set_var("PATH", joined); }
}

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
    if crate::compatibility::packaged() {
        match crate::compatibility::check() {
            Ok(version) => out.insert("cliVersion".into(), Json::from(version)),
            Err(error) => out.insert("cliError".into(), Json::from(error)),
        };
    }
    Json::Obj(out)
}

/// API-key environment variables the Manta CLI reads (`apps/cli/src/runtime/env.rs`).
const MODEL_KEY_ENV: &[&str] = &[
    "OPENAI_API_KEY",
    "OPENROUTER_API_KEY",
    "ANTHROPIC_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
];

/// The Manta CLI's config folder, resolved the way the CLI does it (`manta`, or legacy `rustcode`
/// when only that exists).
fn manta_cli_config_dir(env: &dyn Fn(&str) -> Option<String>) -> PathBuf {
    let non_empty = |key: &str| env(key).filter(|v| !v.trim().is_empty()).map(PathBuf::from);
    let home = non_empty("HOME").or_else(|| non_empty("USERPROFILE")).unwrap_or_else(|| PathBuf::from("."));
    let base = if cfg!(windows) {
        non_empty("XDG_CONFIG_HOME")
            .or_else(|| non_empty("APPDATA"))
            .unwrap_or_else(|| home.join("AppData").join("Roaming"))
    } else {
        non_empty("XDG_CONFIG_HOME")
            .filter(|p| p.is_absolute())
            .unwrap_or_else(|| home.join(".config"))
    };
    let (manta, legacy) = (base.join("manta"), base.join("rustcode"));
    if !manta.exists() && legacy.exists() {
        legacy
    } else {
        manta
    }
}

/// Names of saved sign-ins in the CLI's `credentials.json` (API keys and OAuth tokens that are
/// actually filled in). Only names are returned, never the secrets.
fn saved_credential_names(raw: &str) -> Vec<String> {
    let Ok(parsed) = Json::parse(raw) else { return Vec::new() };
    let mut names = Vec::new();
    if let Some(keys) = parsed.get("api_keys").and_then(Json::as_obj) {
        for (name, val) in keys {
            if val.as_str().is_some_and(|v| !v.trim().is_empty()) {
                names.push(name.clone());
            }
        }
    }
    if let Some(tokens) = parsed.get("oauth_tokens").and_then(Json::as_obj) {
        for (name, tok) in tokens {
            let filled = |k: &str| tok.get(k).and_then(Json::as_str).is_some_and(|v| !v.trim().is_empty());
            if filled("access_token") || filled("refresh_token") {
                names.push(format!("{name} (OAuth)"));
            }
        }
    }
    names
}

fn local_port_open(port: u16) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    std::net::TcpStream::connect_timeout(&addr, std::time::Duration::from_millis(250)).is_ok()
}

/// "Can native Manta chat reach a model?" — true when an API key is in the environment, a sign-in
/// is saved by the CLI, or a local model server (Ollama, Remora) is listening. Used to show setup
/// help in the chat pane instead of letting the first message fail.
pub fn check_model_connection() -> Json {
    let env = |k: &str| std::env::var(k).ok();
    let mut sources: Vec<Json> = MODEL_KEY_ENV
        .iter()
        .filter(|k| env(k).is_some_and(|v| !v.trim().is_empty()))
        .map(|k| Json::from(format!("env:{k}")))
        .collect();

    let config_dir = manta_cli_config_dir(&env);
    let credentials = config_dir.join("credentials.json");
    if let Ok(raw) = std::fs::read_to_string(&credentials) {
        sources.extend(saved_credential_names(&raw).into_iter().map(|n| Json::from(format!("saved:{n}"))));
    }
    if local_port_open(11434) {
        sources.push(Json::from("local:ollama"));
    }
    if local_port_open(8343) && config_dir.with_file_name("remora").join("router.json").is_file() {
        sources.push(Json::from("local:remora"));
    }

    // Other engines the chat can use, so the UI can point at one that already works instead of
    // leaving a first-time user stuck on the default.
    let path_var = std::env::var("PATH").unwrap_or_default();
    let home = env("HOME").or_else(|| env("USERPROFILE")).filter(|v| !v.trim().is_empty());
    let codex_signed_in = env("CODEX_HOME").filter(|v| !v.is_empty()).map(PathBuf::from)
        .or_else(|| home.map(|h| PathBuf::from(h).join(".codex")))
        .is_some_and(|dir| dir.join("auth.json").is_file());
    let mut engines = Json::obj();
    engines.insert("codexInstalled".into(), Json::from(find_in_path("codex", &path_var).is_some()));
    engines.insert("codexSignedIn".into(), Json::from(codex_signed_in));
    engines.insert("agyInstalled".into(), Json::from(find_in_path("agy", &path_var).is_some()));
    engines.insert("claudeInstalled".into(), Json::from(find_in_path("claude", &path_var).is_some()));
    engines.insert("opencodeInstalled".into(), Json::from(find_in_path("opencode", &path_var).is_some()));

    let mut out = Json::obj();
    out.insert("engines".into(), Json::Obj(engines));
    out.insert("connected".into(), Json::from(!sources.is_empty()));
    out.insert("sources".into(), Json::from(sources));
    out.insert("configDir".into(), Json::from(config_dir.to_string_lossy().to_string()));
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

    #[test]
    fn saved_credentials_count_only_filled_entries_and_never_leak_secrets() {
        let raw = r#"{"api_keys":{"openai":"sk-secret","gemini":"  "},
                      "oauth_tokens":{"chatgpt":{"access_token":"","refresh_token":"r-secret"},
                                      "empty":{"access_token":"","refresh_token":""}}}"#;
        let mut names = saved_credential_names(raw);
        names.sort();
        assert_eq!(names, vec!["chatgpt (OAuth)".to_string(), "openai".to_string()]);
        assert!(saved_credential_names("not json").is_empty());
        assert!(saved_credential_names("{}").is_empty());
    }

    #[test]
    fn cli_config_dir_follows_xdg_then_home() {
        let env = |k: &str| match k {
            "HOME" => Some("/nonexistent-home".to_string()),
            _ => None,
        };
        let dir = manta_cli_config_dir(&env);
        assert!(dir.ends_with("manta"), "{dir:?}");
        if !cfg!(windows) {
            assert_eq!(dir, PathBuf::from("/nonexistent-home/.config/manta"));
        }
    }

    #[test]
    fn model_connection_report_has_stable_shape() {
        let Json::Obj(m) = check_model_connection() else { panic!("object") };
        for key in ["connected", "sources", "configDir", "engines"] {
            assert!(m.contains_key(key), "missing {key}");
        }
    }
}
