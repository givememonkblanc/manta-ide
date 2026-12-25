# Manta Desktop (`native/`) — Zero-Dependency Scratch-Built Rust Shell

Experimental native desktop shell replacing Electron (~142 MB installer / Chromium + Node.js) with a **single ~590 KB Rust binary** built with **zero external Cargo dependencies** (`[dependencies]` is empty).

## How It Works (No Electron, No Tauri, No Node.js)

| Layer | Electron Build | Scratch-Built `manta-desktop` |
| --- | --- | --- |
| **Desktop window** | Bundled Chromium (~120 MB) | OS WebView (`dlopen` GTK3 + WebKit2GTK on Linux, Edge `--app` on Windows, system WebView on macOS) |
| **IPC & UI hosting** | Electron preload + Node main | Zero-dep Rust HTTP/1.1 + SSE localhost server (`127.0.0.1:0`, 256-bit Bearer token, CSP-safe `/__manta_bridge.js`) |
| **PTY terminals** | `node-pty` / Python bridge | Direct Unix `openpty`/`fork`/`TIOCSWINSZ` C-ABI FFI; Windows `CreatePseudoConsole` (ConPTY) FFI, exercised by the `windows-latest` CI tests |
| **Git worktrees, diff, search, ACP chat** | TypeScript / Node.js | Pure Rust `std` (`src/git.rs`, `src/chat.rs`, `src/security.rs`) |
| **Release binary size** | ~142 MB installer / ~163 MB ZIP | **~590 KB** (`manta-desktop`) + ~700 KB static React bundle (`dist/renderer/`) |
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
