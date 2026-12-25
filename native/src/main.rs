//! Manta Desktop — scratch-built, zero-dependency native Rust shell for Manta IDE.
//! Replaces Electron (~142 MB) with a ~1 MB native Rust binary + OS WebView.

mod bridge_js;
mod chat;
mod check;
mod conpty;
mod env;
mod git;
mod http;
mod json;
mod pty;
mod security;
mod webview;

use std::path::PathBuf;

fn main() {
    pty::init_terminal_env();
    let args: Vec<String> = std::env::args().collect();
    let mut dist_dir: Option<PathBuf> = None;
    let mut config_dir: Option<PathBuf> = None;
    let mut port: u16 = 0;
    let mut headless = false;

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
            "--help" | "-h" => {
                println!("manta-desktop — zero-dependency native Rust shell for Manta IDE");
                println!("Usage: manta-desktop [--dist <renderer-dir>] [--config <dir>] [--port <n>] [--headless]");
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

    if headless {
        loop {
            std::thread::sleep(std::time::Duration::from_secs(3600));
        }
    }

    if let Err(e) = webview::open_native_window(&url, "Manta IDE", 1360, 840) {
        eprintln!("Native WebView unavailable ({e}). Open in browser: {url}");
        loop {
            std::thread::sleep(std::time::Duration::from_secs(3600));
        }
    }

    state.pty.close_all();
}

fn resolve_default_dist() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for rel in ["renderer", "../dist/renderer", "../../dist/renderer", "../../../dist/renderer"] {
                let p = dir.join(rel);
                if p.join("index.html").is_file() {
                    return p;
                }
            }
        }
    }
    PathBuf::from("dist/renderer")
}
