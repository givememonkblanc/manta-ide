//! Manta Desktop — scratch-built, zero-dependency native Rust shell for Manta IDE.
//! Replaces Electron (~142 MB) with a ~1 MB native Rust binary + OS WebView.
#![cfg_attr(all(windows, not(debug_assertions)), windows_subsystem = "windows")]

mod bridge_js;
mod chat;
mod check;
mod clipboard;
mod compatibility;
mod computers;
mod docs;
mod env;
mod git;
mod http;
mod json;
mod pado;
mod security;
mod sharing;
mod terminal;
mod webview;

use std::path::PathBuf;
use std::sync::atomic::Ordering;

fn main() {
    #[cfg(windows)]
    env::add_desktop_tools();
    terminal::init_terminal_env();
    webview::init_platform_env();
    let args: Vec<String> = std::env::args().collect();
    let mut dist_dir: Option<PathBuf> = None;
    let mut config_dir: Option<PathBuf> = None;
    let mut port: u16 = 0;
    let mut headless = false;
    let mut smoke_test = false;

    if args.iter().any(|a| matches!(a.as_str(), "--help" | "-h" | "--headless" | "--smoke-test" | "--check-cli" | "--version")) {
        attach_parent_console();
    }

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--dist" if i + 1 < args.len() => {
                dist_dir = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--config" if i + 1 < args.len() => {
                config_dir = Some(PathBuf::from(&args[i + 1]));
                i += 2;
            }
            "--port" if i + 1 < args.len() => {
                port = args[i + 1].parse().unwrap_or(0);
                i += 2;
            }
            "--headless" => {
                headless = true;
                i += 1;
            }
            "--smoke-test" => {
                smoke_test = true;
                i += 1;
            }
            "--version" => {
                println!("manta-ide {}", env!("CARGO_PKG_VERSION"));
                return;
            }
            "--check-cli" => {
                match compatibility::check() {
                    Ok(version) => println!("Manta IDE {} + Manta/Pado {version} OK", env!("CARGO_PKG_VERSION")),
                    Err(error) => {
                        eprintln!("{error}");
                        std::process::exit(1);
                    }
                }
                return;
            }
            "--help" | "-h" => {
                println!("manta-desktop — zero-dependency native Rust shell for Manta IDE");
                println!("Usage: manta-desktop [--dist <renderer-dir>] [--config <dir>] [--port <n>] [--headless] [--smoke-test] [--check-cli] [--version]");
                return;
            }
            _ => i += 1,
        }
    }

    let dist = dist_dir.unwrap_or_else(resolve_default_dist);
    let token = security::generate_token();
    let state = http::AppState::new(token, dist, config_dir);
    let (bound_port, _srv) = match http::start_server(state.clone(), port) {
        Ok(v) => v,
        Err(e) => {
            eprintln!("Failed to start Manta Desktop local server: {e}");
            std::process::exit(1);
        }
    };

    let url = format!("http://127.0.0.1:{bound_port}/");
    println!("MANTA_DESKTOP_URL={url}");
    println!("MANTA_DESKTOP_TOKEN={}", state.token);
    let _ = std::io::Write::flush(&mut std::io::stdout());

    if headless {
        loop {
            std::thread::sleep(std::time::Duration::from_secs(3600));
        }
    }

    if smoke_test {
        let booted = state.renderer_booted.clone();
        let pty = state.pty.clone();
        let chat = state.chat.clone();
        std::thread::spawn(move || {
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(30);
            while std::time::Instant::now() < deadline {
                if booted.load(Ordering::Acquire) {
                    std::thread::sleep(std::time::Duration::from_millis(500));
                    println!("MANTA_SMOKE_OK");
                    let _ = std::io::Write::flush(&mut std::io::stdout());
                    chat.close_all();
                    pty.close_all();
                    fast_exit(0);
                }
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            eprintln!("MANTA_SMOKE_TIMEOUT: renderer never completed authenticated RPC handshake");
            let _ = std::io::Write::flush(&mut std::io::stderr());
            chat.close_all();
            pty.close_all();
            fast_exit(1);
        });
    }

    if let Err(e) = webview::open_native_window(&url, "Manta IDE", 1360, 840) {
        eprintln!("Native WebView unavailable ({e}). Open in browser: {url}");
        if smoke_test {
            state.chat.close_all();
            state.pty.close_all();
            std::process::exit(1);
        }
        loop {
            std::thread::sleep(std::time::Duration::from_secs(3600));
        }
    }

    state.chat.close_all();
    state.pty.close_all();
}

#[cfg(windows)]
fn attach_parent_console() {
    use std::ffi::c_void;
    #[link(name = "kernel32")]
    extern "system" {
        fn GetStdHandle(std_handle: u32) -> *mut c_void;
        fn AttachConsole(process_id: u32) -> i32;
    }
    const STD_OUTPUT_HANDLE: u32 = 0xFFFF_FFF5; // -11i32 as u32
    const ATTACH_PARENT_PROCESS: u32 = 0xFFFF_FFFF;
    unsafe {
        let h = GetStdHandle(STD_OUTPUT_HANDLE);
        if h.is_null() || h == (-1isize as *mut c_void) {
            let _ = AttachConsole(ATTACH_PARENT_PROCESS);
        }
    }
}

#[cfg(not(windows))]
fn attach_parent_console() {}

/// Exits from the smoke-test watchdog without running C++ `atexit` destructors while the main
/// thread is still inside GTK/WebKitGTK (which can race and SIGSEGV on Linux).
fn fast_exit(code: i32) -> ! {
    #[cfg(unix)]
    unsafe {
        extern "C" {
            fn _exit(status: i32) -> !;
        }
        _exit(code)
    }
    #[cfg(not(unix))]
    {
        std::process::exit(code)
    }
}

fn resolve_default_dist() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for rel in [
                "renderer",
                "../Resources/renderer",
                "../dist/renderer",
                "../../dist/renderer",
                "../../../dist/renderer",
            ] {
                let p = dir.join(rel);
                if p.join("index.html").is_file() {
                    return p;
                }
            }
        }
    }
    PathBuf::from("dist/renderer")
}
