//! Zero-dependency build script: embeds `../assets/manta-icon.ico` into the Windows executable
//! so Explorer, Taskbar, Alt-Tab, and the Win32 WebView2 window show the Manta icon natively.

fn main() {
    println!("cargo:rerun-if-changed=../assets/manta-icon.ico");
    println!("cargo:rerun-if-changed=build.rs");

    if std::env::var("CARGO_CFG_WINDOWS").is_err() {
        return;
    }

    let manifest_dir = std::path::PathBuf::from(std::env::var("CARGO_MANIFEST_DIR").unwrap());
    let ico = manifest_dir.join("../assets/manta-icon.ico");
    if !ico.is_file() {
        return;
    }
    let out_dir = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let rc_path = out_dir.join("manta-icon.rc");
    let res_path = out_dir.join("manta-icon.res");

    let ico_abs = std::fs::canonicalize(&ico).unwrap_or(ico);
    let ico_escaped = ico_abs
        .to_string_lossy()
        .trim_start_matches(r"\\?\")
        .replace('\\', "\\\\");
    if std::fs::write(&rc_path, format!("1 ICON \"{ico_escaped}\"\n")).is_err() {
        return;
    }

    let target_env = std::env::var("CARGO_CFG_TARGET_ENV").unwrap_or_default();
    if target_env == "msvc" {
        if let Some(rc_bin) = find_rc_exe() {
            let status = std::process::Command::new(rc_bin)
                .args(["/nologo", "/fo"])
                .arg(&res_path)
                .arg(&rc_path)
                .status();
            if let Ok(s) = status {
                if s.success() && res_path.is_file() {
                    println!("cargo:rustc-link-arg={}", res_path.display());
                    return;
                }
            }
        }
    } else {
        for tool in ["windres", "x86_64-w64-mingw32-windres"] {
            let status = std::process::Command::new(tool)
                .arg(&rc_path)
                .args(["-O", "coff", "-o"])
                .arg(&res_path)
                .status();
            if let Ok(s) = status {
                if s.success() && res_path.is_file() {
                    println!("cargo:rustc-link-arg={}", res_path.display());
                    return;
                }
            }
        }
    }
}

fn find_rc_exe() -> Option<std::path::PathBuf> {
    if std::process::Command::new("rc.exe")
        .arg("/?")
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .is_ok()
    {
        return Some(std::path::PathBuf::from("rc.exe"));
    }
    let kits = std::path::Path::new(r"C:\Program Files (x86)\Windows Kits\10\bin");
    let entries = std::fs::read_dir(kits).ok()?;
    let mut candidates: Vec<std::path::PathBuf> = entries
        .flatten()
        .map(|e| e.path().join("x64").join("rc.exe"))
        .filter(|p| p.is_file())
        .collect();
    candidates.sort();
    candidates.pop()
}
