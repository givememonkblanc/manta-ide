# Architecture

Manta IDE gives each coding agent its own Git worktree and keeps terminals, chat and diff review beside it. One React renderer runs inside two interchangeable desktop shells.

```
                   ┌────────────────────────────── src/renderer (React) ─────────────────────────────┐
                   │ sidebar · chat · terminals · inspector (Changes / Files / Preview / ...)        │
                   └───────────────────────────────┬─────────────────────────────────────────────────┘
                                                   │  window.ide  (IdeApi, src/shared/api.ts)
                         ┌─────────────────────────┴──────────────────────────┐
                         │                                                    │
        Electron shell (src/main)                           Native Rust shell (native/)
        preload + ipcMain handlers                          injected bridge JS + localhost HTTP/SSE RPC
        Git · PTY (node-pty) · chat · hub · remote          Git · PTY (openpty / ConPTY) · chat, no crates
```

## The `window.ide` contract

`src/shared/api.ts` defines `IdeApi`, the only surface the renderer uses to reach the host. Both shells implement it:

| Shell | Transport | Entry points |
| --- | --- | --- |
| Electron | `ipcRenderer.invoke` / events | `src/main/preload.ts` → `src/main/ipc/*` |
| Native | `fetch` + Server-Sent Events to `127.0.0.1` with a bearer token | `native/src/bridge_js.rs` → `native/src/http.rs` |

`IdeApi.capabilities` tells the renderer what the host provides (`remote`, `hub`, `embedded`, `imagePicker`). The native shell reports `false` for what it has not implemented, and the UI hides those controls.

**Adding a host method** means touching all of: `src/shared/api.ts`, `src/main/preload.ts` plus its IPC handler, `native/src/bridge_js.rs` and the dispatch table in `native/src/http.rs`. A Rust test fails if the bridge calls a method the server does not handle.

## Source layout

| Path | Responsibility |
| --- | --- |
| `src/main/git` | Worktrees, status/diff, branch comparison (`branch.ts`), merge (`merge.ts`), file access with path-escape checks |
| `src/main/pty` | Terminal sessions |
| `src/main/chat` | Agent chat over ACP |
| `src/main/control` | Local control API (`manta-ctl`), bearer-token protected, loopback only |
| `src/renderer/hooks` | Workspace, chat and per-worktree status state |
| `src/shared` | Types and pure logic shared by both shells, e.g. `worktreeStatus.ts` |
| `native/src` | The Rust shell. `git.rs`, `pty.rs`, `conpty.rs`, `http.rs`, `webview.rs`, `security.rs`, `json.rs` |

## Worktree model

Each task is a `git worktree` on its own branch, created next to the repository (`.<repo>-worktrees/<branch>`). The primary checkout stays on its branch and is the **base** for comparison and merging.

- *Changes → Uncommitted* shows `git diff HEAD`. *vs base* shows `git diff <base>...HEAD`, so an agent's commits remain reviewable.
- *Merge* runs in the primary checkout (`--no-ff` or `--squash`). It refuses when either side is dirty, aborts the merge on conflict and returns the conflicting files, so a failed merge never leaves the repository half-merged.
- Removing a worktree can also delete its branch. Branches with unmerged commits are only deleted on explicit request.

## Fan-out

`src/shared/fanout.ts` names worktrees `fanout/<group>/<agent>` and finds groups from branch names, so no extra state is stored. `runFanout` (renderer) creates the worktrees one at a time, then starts each agent: chat agents get the prompt through `chatSend`; terminal agents have it typed in after a short delay (a heuristic, since TUIs expose no "ready" signal). The compare view polls each worktree and reuses the branch comparison and merge APIs, so it works in both shells.

## Worktree status

`src/shared/worktreeStatus.ts` derives `failed > waiting > working > done > idle` from terminal sessions and chat threads. "Waiting" for a terminal agent is a silence heuristic (no output for 8 s), not a protocol signal.

## Security boundaries

- All file operations resolve paths inside the worktree and reject escapes (`resolveSafePath` / `safe_resolve_inside`).
- Refs from the UI are validated before reaching `git`, and options cannot be injected through them.
- The control API and the native RPC server bind to loopback and require a random bearer token. See [SECURITY.md](../SECURITY.md).

## Native shell notes

- Zero crates: only `std` and direct OS FFI (`openpty`/`fork` on Unix, `CreatePseudoConsole` on Windows, `dlopen` for GTK/WebKit on Linux).
- After `fork`, the child may only call async-signal-safe functions. Environment variables for children are set once at startup (`pty::init_terminal_env`).
- Remaining parity items: native image picker, OS notifications, embedded Windows WebView2.
- All forward backend work targets `native/`; `src/main/` (Electron) is frozen for maintenance fixes only.
