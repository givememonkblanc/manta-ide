//! Verify the installed pair without running an arbitrary program on PATH.
use crate::{json::Json, security::hide_console_window};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

fn bin_dir() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let rel = if cfg!(target_os = "macos") { "../Resources/bin" } else { "resources/bin" };
    Some(dir.join(rel))
}

pub fn packaged() -> bool {
    bin_dir().is_some_and(|dir| dir.is_dir())
        || std::env::current_exe().ok().is_some_and(|p| {
            matches!(p.file_stem().and_then(|s| s.to_str()), Some("Manta IDE" | "manta-ide"))
        })
}

fn probe(file: &Path, arg: &str) -> Result<String, String> {
    let mut command = Command::new(file);
    let mut child = hide_console_window(&mut command)
        .arg(arg)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("{}: {e}", file.display()))?;
    // Contract responses are a few hundred bytes. A blocked / noisy process also times out.
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => break,
            Ok(Some(_)) => return Err(format!("{} {arg} failed", file.display())),
            Ok(None) if Instant::now() < deadline => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{} {arg} timed out", file.display()));
            }
        }
    }
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_owned())
}

fn validate(lock: &Json, info: &Json, cli: &str, pado: &str) -> Result<String, String> {
    let expected = lock.get("version").and_then(Json::as_str).ok_or("Missing CLI version")?;
    if info.get("version").and_then(Json::as_str) != Some(expected)
        || cli != format!("manta {expected}") || pado != format!("pado {expected}") {
        return Err(format!("Expected Manta + Pado {expected}, found {cli} / {pado}"));
    }
    if info.get("protocol") != lock.get("protocol") {
        return Err("Incompatible IDE protocol".into());
    }
    let caps = info.get("capabilities").and_then(Json::as_arr).ok_or("Missing capabilities")?;
    for name in ["acp", "docs", "rules", "codex", "task", "history", "delivery", "cloud", "aws", "share", "pado-control-v1", "pado-harnesses-v1", "pado-proof-v1"] {
        if !caps.iter().any(|c| c.as_str() == Some(name)) {
            return Err(format!("Missing CLI capability: {name}"));
        }
    }
    Ok(expected.to_owned())
}

pub fn check() -> Result<String, String> {
    let dir = bin_dir().ok_or("Cannot locate IDE")?;
    let lock = Json::parse(include_str!("../../manta-cli.lock.json"))?;
    let installed = std::fs::read_to_string(dir.join("manta-cli.lock.json"))
        .map_err(|_| "Missing manta-cli.lock.json")?;
    if lock != Json::parse(&installed)? {
        return Err("CLI lock differs from IDE build".into());
    }
    let manta = dir.join(format!("manta{}", std::env::consts::EXE_SUFFIX));
    let pado = dir.join(format!("pado{}", std::env::consts::EXE_SUFFIX));
    if Path::new(&crate::terminal::resolve_manta_bin()) != manta
        || Path::new(&crate::pado::resolve_pado_bin()) != pado {
        return Err("Bundled Manta or Pado is missing or shadowed".into());
    }
    let info = Json::parse(&probe(&manta, "ide-info")?)?;
    validate(&lock, &info, &probe(&manta, "--version")?, &probe(&pado, "--version")?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_drift_in_either_binary_protocol_or_capabilities() {
        let raw = r#"{"version":"1.0.0","protocol":1,"capabilities":["acp","docs","rules","codex","task","history","delivery","cloud","aws","share","pado-control-v1", "pado-harnesses-v1", "pado-proof-v1"]}"#;
        let lock = Json::parse(raw).unwrap();
        let check = |s: &str| validate(&lock, &Json::parse(s).unwrap(), "manta 1.0.0", "pado 1.0.0");
        assert!(check(raw).is_ok());
        assert!(check(&raw.replace("1.0.0", "1.0.1")).is_err());
        assert!(check(&raw.replace(":1,", ":2,")).is_err());
        assert!(check(&raw.replace("docs", "other")).is_err());
        assert!(validate(&lock, &lock, "manta 1.0.0", "pado 0.1.0").is_err());
        assert!(validate(&lock, &lock, "manta 0.1.0", "pado 1.0.0").is_err());
    }
}
