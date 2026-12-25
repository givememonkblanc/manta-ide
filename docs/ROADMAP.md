# Roadmap

Priorities follow **one loop only**: **create a worktree → run agents in parallel → review diff → merge or discard**.

## Architecture Policy (Single-Engine Consolidation)
- **Forward backend**: [`native/`](../native/README.md) (zero-dependency Rust shell, ~600 KB binary + OS WebView + native ConPTY/openpty).
- **Frozen legacy backend**: `src/main/` (Electron) is in **maintenance-only freeze** (critical bug fixes only; no new features duplicated in TypeScript).
- **Scope discipline**: Side subsystems outside the core Git-worktree loop (PlatformIO Embedded, `manta-hub` Devices, Mobile Remote) have been removed so `native/` has 100% parity with the UI and the codebase stays small.
- **Feature freeze**: New features are paused until real users validate install, first task, and merge flows on Windows/Linux/macOS.

## Done
- Git worktree per agent, split terminals, persistent chat history, diff review with line comments
- Branch compare, safe merge (merge commit / squash) with conflict abort, undo merge, and branch cleanup
- Fan-out to multiple agents in parallel worktrees, per-attempt check results, and side-by-side compare
- Per-worktree live status (`working` / `needs you` / `failed` / `done`)
- Zero-dependency Rust native shell (`native/`) with Windows ConPTY, Unix `openpty`, and modular `git/{mod,files,merge,store}.rs`

## Next (Cutover & Distribution Only — No Feature Bloat)
1. **Native shell as default release**: Embed Windows WebView2 cleanly in `native/` and cut over Windows/Linux/macOS releases from 142 MB Electron to the ~1 MB Rust binary.
2. **Code signing & trusted install**: Complete SignPath Foundation OSS signing to eliminate Windows SmartScreen warnings, plus `winget` / Homebrew.
3. **Real-user fixes only**: Address issues reported via [first-run](https://github.com/givememonkblanc/manta-ide/issues/new?template=first-run.yml) and [Discussions](https://github.com/givememonkblanc/manta-ide/discussions).
