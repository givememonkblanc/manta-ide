//! Cryptographic token generation, constant-time compare, and path-escape protection.

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Generates a 256-bit (64-hex-char) random Bearer token using OS entropy.
pub fn generate_token() -> String {
    let mut bytes = [0u8; 32];
    if !fill_os_random(&mut bytes) {
        // Fallback mixer only if OS CSPRNG is unavailable.
        let mut seed = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(0x9e37_79b9_7f4a_7c15)
            ^ (std::process::id() as u64).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        for chunk in bytes.chunks_exact_mut(8) {
            seed ^= seed >> 12;
            seed ^= seed << 25;
            seed ^= seed >> 27;
            let v = seed.wrapping_mul(0x2545_f491_4f6c_dd1d);
            chunk.copy_from_slice(&v.to_le_bytes());
        }
    }
    let mut hex = String::with_capacity(64);
    for b in bytes {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

#[cfg(unix)]
fn fill_os_random(buf: &mut [u8]) -> bool {
    use std::io::Read;
    if let Ok(mut f) = fs::File::open("/dev/urandom") {
        return f.read_exact(buf).is_ok();
    }
    false
}

#[cfg(windows)]
fn fill_os_random(buf: &mut [u8]) -> bool {
    #[link(name = "bcrypt")]
    extern "system" {
        fn BCryptGenRandom(
            h_algorithm: *mut core::ffi::c_void,
            pb_buffer: *mut u8,
            cb_buffer: u32,
            dw_flags: u32,
        ) -> i32;
    }
    // BCRYPT_USE_SYSTEM_PREFERRED_RNG = 0x00000002
    unsafe { BCryptGenRandom(core::ptr::null_mut(), buf.as_mut_ptr(), buf.len() as u32, 2) == 0 }
}

pub fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn canonical_path(input: &Path) -> PathBuf {
    let p = fs::canonicalize(input).unwrap_or_else(|_| input.to_path_buf());
    #[cfg(windows)]
    {
        if let Some(s) = p.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
            return PathBuf::from(s);
        }
    }
    p
}

/// Resolves `rel` strictly inside `root`, blocking `..` traversal and symlink escapes
/// (including non-existent leaf paths under symlinked parents).
pub fn safe_resolve_inside(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let real_root = fs::canonicalize(root).map_err(|e| format!("Invalid workspace root: {e}"))?;
    let rel_path = Path::new(rel);
    if rel_path.is_absolute() {
        return Err("Absolute path is not allowed".to_string());
    }
    let mut clean = PathBuf::new();
    for comp in rel_path.components() {
        match comp {
            Component::CurDir => {}
            Component::Normal(p) => clean.push(p),
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err("Path traversal blocked".to_string());
            }
        }
    }
    let candidate = real_root.join(&clean);
    // Reject dangling or escaping symlinks on the leaf itself (exists() follows symlinks and returns false for dangling ones!).
    if let Ok(meta) = fs::symlink_metadata(&candidate) {
        if meta.file_type().is_symlink() {
            let real_cand = fs::canonicalize(&candidate)
                .map_err(|_| "Dangling symlink blocked".to_string())?;
            if !real_cand.starts_with(&real_root) {
                return Err("Symlink escape blocked".to_string());
            }
            return Ok(real_cand);
        }
        let real_cand = fs::canonicalize(&candidate).map_err(|e| e.to_string())?;
        if !real_cand.starts_with(&real_root) {
            return Err("Symlink escape blocked".to_string());
        }
        return Ok(real_cand);
    }
    // Walk up to nearest existing ancestor to catch symlinked parent dirs.
    let mut anc = candidate.parent();
    while let Some(dir) = anc {
        if fs::symlink_metadata(dir).is_ok() {
            let real_dir = fs::canonicalize(dir)
                .map_err(|_| "Dangling symlink parent blocked".to_string())?;
            if !real_dir.starts_with(&real_root) {
                return Err("Symlink parent escape blocked".to_string());
            }
            break;
        }
        anc = dir.parent();
    }
    Ok(candidate)
}

pub fn config_dir(app_name: &str) -> PathBuf {
    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            if !appdata.trim().is_empty() {
                return PathBuf::from(appdata).join(app_name);
            }
        }
        let home = std::env::var("USERPROFILE").unwrap_or_else(|_| ".".to_string());
        return PathBuf::from(home).join("AppData").join("Roaming").join(app_name);
    }
    #[cfg(not(windows))]
    {
        if let Ok(xdg) = std::env::var("XDG_CONFIG_HOME") {
            if !xdg.trim().is_empty() {
                return PathBuf::from(xdg).join(app_name);
            }
        }
        let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
        PathBuf::from(home).join(".config").join(app_name)
    }
}

/// Prevents Windows GUI-subsystem apps from flashing a console window when spawning
/// background CLI tools (`git`, `gh`, `powershell`, `manta`, `taskkill`). No-op on Unix.
pub fn hide_console_window(cmd: &mut std::process::Command) -> &mut std::process::Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

pub fn write_private_file(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut f = fs::OpenOptions::new()
            .create(true)
            .truncate(true)
            .write(true)
            .mode(0o600)
            .open(path)
            .map_err(|e| e.to_string())?;
        f.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
    }
    #[cfg(not(unix))]
    {
        fs::write(path, content).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_traversal_and_verifies_tokens() {
        let tok = generate_token();
        assert_eq!(tok.len(), 64);
        assert!(constant_time_eq(&tok, &tok));
        assert!(!constant_time_eq(&tok, "wrong"));

        let tmp = std::env::temp_dir().join(format!("manta-sec-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        assert!(safe_resolve_inside(&tmp, "../etc/passwd").is_err());
        assert!(safe_resolve_inside(&tmp, "ok/file.txt").is_ok());
        #[cfg(unix)]
        {
            let dangling = tmp.join("dangling_escape");
            std::os::unix::fs::symlink("/tmp/nonexistent-manta-escape-target-99999", &dangling)
                .unwrap();
            assert!(
                safe_resolve_inside(&tmp, "dangling_escape").is_err(),
                "dangling symlink escaping workspace must be blocked"
            );
        }
        let _ = fs::remove_dir_all(&tmp);
    }
}
