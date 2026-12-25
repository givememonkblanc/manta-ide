# Manta Desktop (`native/`) — Zero-Dependency Scratch-Built Rust Shell

Default release shell for Manta IDE `v0.2.0+`, replacing Electron (~142 MB installer / Chromium + Node.js) with a **single ~650 KB Rust binary** built with **zero external Cargo dependencies** (`[dependencies]` is empty).

## How It Works (No Electron, No Tauri, No Node.js)

| Layer | Legacy Electron (`v0.1.0-preview.4`) | Scratch-Built `manta-desktop` (`v0.2.0+`) |
| --- | --- | --- |
| **Desktop window** | Bundled Chromium (~120 MB) | Embedded Win32 WebView2 (`WebView2Loader.dll` COM FFI + dark titlebar + DPI awareness, Edge `--app` fallback) on Windows; `dlopen` GTK3 + WebKit2GTK on Linux |
| **IPC & UI hosting** | Electron preload + Node main | Zero-dep Rust HTTP/1.1 + SSE localhost server (`127.0.0.1:0`, 256-bit Bearer token, CSP-safe `/__manta_bridge.js`) |
| **PTY terminals** | `node-pty` / Python bridge | Direct Unix `openpty`/`fork`/`TIOCSWINSZ` C-ABI FFI; Windows `CreatePseudoConsole` (ConPTY) FFI |
| **Git worktrees, diff, search, ACP chat** | TypeScript / Node.js | Pure Rust `std` (`src/git/`, `src/chat.rs`, `src/security.rs`) |
| **Release package size (incl. bundled `manta` CLI)** | 142 MB `.exe` / 163 MB ZIP / 126 MB Linux | **7.4 MB `.exe`** / **6.4 MB ZIP** / **7.2 MB Linux** / **6.6 MB macOS** |
| **Desktop shell binary alone** | ~120 MB Electron | **~650 KB** (`manta-desktop`) + ~700 KB static React bundle |
| **Idle backend RSS** | ~180–260 MB | **~2.6 MB** (Rust server) + OS WebView process |

## Build & Run

```sh
# 1. Build the static React renderer once from repository root
bun run build:renderer

# 2. Build and test the zero-dependency Rust shell
cd native
cargo test
cargo build --release

# 3. Launch (zero Electron!)
./target/release/manta-desktop --dist ../dist/renderer
```

Use `--headless` to run the authenticated localhost RPC/SSE server without opening a window.
