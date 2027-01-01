# Changelog

All notable changes are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/) once it leaves preview.

## [Unreleased]

## [0.5.3]

- Add private Tailscale Serve, online device discovery and temporary Cloudflare links with optional email verification.
- Dry-run and approve static Workers deployments with the Rust CLI. Keep AWS under Advanced settings.
- Bundle checked cloudflared binaries and the license in Windows x64 packages.

## [0.5.2]

- Connect an AWS CLI profile and review public HTTPS releases with the Rust CLI.
- Add private EC2 hosting, optional DNS and certificate provisioning, boot recovery and PostgreSQL snapshot operations.
- Keep local and SSH deployments available alongside the opt-in AWS flow.

## [0.5.1]

- Suggest an environment from project files, check an existing Linux SSH destination and approve a specific bundle.
- Monitor HTTP services independently of the IDE with bounded restarts, previous-release recovery and a server event log.
- Bundle the Python runtime for local trials in Windows x64 packages.

## [0.5.0]

- Connect a brief, isolated implementation, five verification gates, one bounded repair, approved deployment and health checks in the existing workspace.
- Add Manta CLI 0.3.3 project plans, source drift detection, delivery receipts and a local rollback exercise.

## [0.4.3]

- Install the matching Manta CLI and Pado with the IDE and check compatibility on startup.
- Verify published CLI revisions before packaging and propose tested CLI updates automatically.

## [0.4.2]

- Connect trusted PCs and servers via Docker over SSH. Choose the destination before copying a project and manage all desktops in one Live grid.
- Keep live streams, review, reconnect and lifecycle actions scoped to the selected device. Three desktops fit side by side on wide windows.

## [0.4.1]

- Live opens the selected project's desktops directly and shares one fleet snapshot with the overview. Running counts, per-computer changed files and review actions update without reopening the app.
- Start Docker Desktop from the disconnected state. Restart requires a separate confirmation.
- Native task discovery checks the host PATH and respects the project package manager. Simple standalone Node tests and syntax checks can run without npm.

## [0.4.0]

- Basic mode now opens on My work, Live and History. Assign a shared task and optional roles directly to available agents. Each starts from a committed Git snapshot in a separate worktree.
- Review, verify and apply locally, then restore from History while the original is unchanged. File comparison opens on the relevant edits and suggests a project check.
- Bundles Manta CLI 0.3.2 for project-scoped acceptance history. Docker remains optional for local agents.

## [0.3.0]

### Changed

- Pin Manta and Pado to one tested source revision on Windows, Linux and macOS. Test their interface with Desktop on each change.
- Keep My Work open when Pado connects. On devices without session support, Basic mode keeps Pado under Tools until an item needs attention. Hide empty agent tabs and duplicate navigation.
- Keep the Pado dashboard usable when the system cannot report disk space.

### Added

- **Pado is available from the side rail.** A menu on the left switches between Home (what waits for you, what reached the main line today, disk left), Orders, Approvals, Who is in, and the folders view the IDE had before. The pages show what the bundled `pado` command keeps in its private store; nothing is written into a project. The Pado executable is bundled beside the Manta CLI.
- **Orders instead of sessions.** On a computer that can hold sessions (Linux, macOS, WSL — tmux), agent work starts with *New order*: the project, what, why, when it is done, what may be changed, the engine and the permission mode. Pado assigns a session, the order's page shows its live screen — you answer a permission question by typing there — and when the work is on the main line the session is closed. At most seven sessions are open at once; further orders wait. An order without a project, a reason or a done-when is refused in the form.
- **Approvals.** Requests agents file with `pado approval request` are decided in the IDE, with a comment.

### Changed

- **Where orders can be given, the folders view no longer starts agents.** The toolbar, the empty terminal page, the command palette and the new-agent shortcut open only a shell there and offer *New order* instead; the chat stage is hidden. On a computer without tmux (Windows) nothing changes: agents start as before, and the Pado pages are read-only apart from approvals.

## [0.2.0-preview.10] - 2026-12-29

### Changed

- **The Linux bundle builds the Manta CLI from source, like the Windows bundle.** In v0.2.0-preview.9 the Linux bundle still carried the older released CLI, so `manta task`, `submit`, `drift`, `tidy` and `hook` were only in the Windows bundle. (The macOS bundle still uses the released CLI.)

### Fixed

- **Bundled Manta CLI (0.3.0), from the Windows check of preview.9.** `manta tidy` no longer decides between a name like `…_최종_수정` and a higher version number: such documents are flagged with both candidates and left alone unless `--all`. Hooks written by `manta hook install` call the CLI by its full path, so they run when `manta` is not on the PATH (ZIP installs). `manta task start` reports a dependency folder it could not link and falls back to a junction on Windows. `manta submit --done` says so when the task folder could not be deleted because a shell is standing in it (`manta task gc` removes it). `manta tidy --undo` removes the archive folders it emptied. Paths are shown without the `\\?\` prefix. `manta --version` now reports 0.3.0.

## [0.2.0-preview.9] - 2026-12-29

### Added

- **Bundled Manta CLI: work that survives sessions (Windows bundles pick these up at build time).** Run from a terminal in the project; none of it needs the IDE yet.
  - `manta task start --title "..."` gives a session its own folder and branch cut from the main line (`.manta-work/<id>`, hidden from Git); `manta task list` shows what is still open and where; `manta task log` is the ledger of what reached the main line, written by the CLI rather than by the agent.
  - `manta submit` hands finished work back: it refuses a stale base (`--rebase` re-applies), runs the checks, and moves the main line forward; `--done` closes the task and removes its folder; `--hold "<reason>"` records why work must wait.
  - `manta drift` shows where a project has drifted apart — unmerged branches, work Git does not hold, name-only variants (`_v2`, `-fix`), stray worktrees, repositories nested inside — and works in plain document folders too.
  - `manta tidy` puts superseded document versions (`_v01` … `_v17`) into the archive folder beside the current one; it shows the plan unless `--apply`, never deletes or overwrites, and `--undo` restores.
  - `manta hook install` registers two checks with Claude Code, Codex, Antigravity and OpenCode: the rules are given to every session at start, and a turn does not end while the session leaves its own commits off the main line or its own changes uncommitted. This writes to the agents' configuration files in your home folder; `--dry-run` prints what would change.

- **Project tab.** One place to see what agents maintain through `manta`: rule changes they proposed and that wait for you (approve or reject with a click; the tab shows a count), what other sessions are working on in this project — including uncommitted work found in another folder of the same repository by a session that never declared it — the agreed rules with their reasons, and the thought-record timeline. A notice appears when another session turns up on the project. Needs a Manta CLI with `manta rules status`.

- **Thought records (prototype).** A session can write down what was wanted, what was decided, what was reversed and what is still open ("Save thought record" in the chat); commits made during the session are attached. The new **Records** tab shows them as a timeline with reversals marked. A new chat, in any engine, can start from the recent records instead of an old transcript. Records are **never written into the project**: they describe intent and decisions, which a code repository must not carry, so they are kept in Manta's private documents store (`manta docs`), keyed by the project. This needs a Manta CLI that has `manta docs`.

- **Permission mode is part of the session.** Each chat is created as `PLAN · read only`, `BUILD · may edit` or `YOLO · no approval`. The mode is chosen before the first message, shown on the session, and cannot be changed afterwards. YOLO maps to each tool's own switch (Claude Code `--dangerously-skip-permissions`, Codex `--dangerously-bypass-approvals-and-sandbox`), asks for confirmation when selected, is marked in red, and is never inherited by a new chat. Native shell only.
- **Conversations continue after a restart.** The agent's own conversation id is saved with the history. Claude Code and Codex resume it on the next message; Antigravity, OpenCode and Manta are reopened through ACP `session/load` when the agent supports it. If a conversation cannot be reopened, or reopens but cannot answer, a new one is started and the reply says so.

### Changed

- **Idle agent processes are shut down.** An ACP agent process (Antigravity, OpenCode, Manta) that has not been used for 10 minutes is stopped and reopened on the next message, instead of every open conversation keeping a process alive. Agents that cannot reopen a conversation are left running so they do not lose their memory.

## [0.2.0-preview.8] - 2026-12-28

### Added

- **Chat directly with Claude Code, Codex, Antigravity and OpenCode.** The engine picker now has two groups: *Through Manta* (`manta·native`, `manta·agy`, `manta·codex`) and *Agents, directly*. Direct engines run the agent's own CLI with no Manta wrapper: Claude Code through `claude -p --output-format stream-json`, Codex through `codex exec --json`, Antigravity and OpenCode over ACP (`agy acp`, `opencode acp`). Conversations keep their context across turns, tool activity shows as collapsed cards, PLAN maps to each CLI's read-only mode, and each engine shows whether it is installed. Native shell only.
- **Engine status next to the chat engine picker.** Shows what the selected engine will use (`Connected · chatgpt (OAuth)`, `Codex CLI · signed in`, …). When Manta native has no model but Codex is already signed in on the machine, the setup card offers a one-click switch to `manta·codex`.
- **"Measure Terminal Input Latency" command (Ctrl+K).** Times typed character → painted echo inside the app (median, max, missed) plus a local request round trip, so real input lag can be told apart from screen-capture or remote-desktop delay.
- **Claude Code and OpenCode terminal presets.** `claude` and `opencode` join `codex` and `agy` in the terminal launcher, toolbar, command palette and fan-out, with the same sidebar status tracking, and are listed in the environment check with install hints. On Windows their npm `.cmd` wrappers are resolved like the other CLIs.

### Changed

- **Preset descriptions say what differs.** `manta (…)` presets are the Manta interface run by different accounts; `agy`, `codex`, `claude`, `opencode` are those CLIs in their own interface; `shell` has no agent.

### Fixed

- **Picking another engine before the first message was ignored.** An empty conversation kept the engine it was created with, so a chat shown as Antigravity was answered by Codex. The first message now starts the conversation with the engine that is selected, and tabs and reply labels name the engine unambiguously (`manta·codex` vs `Codex`).
- **Bundled `manta` TUI (Windows bundles pick these up at build time).** The prompt box scrolls to keep the cursor visible and shows `row N/M` when the input is taller than the box; a paste that arrives in several chunks is gathered into one `[Pasted #N (… lines)]` entry; Ctrl+U clears the text being typed.
- **Enter did not send in the chat box right after Korean input.** While a Hangul syllable is still being composed the browser reports Enter as an IME key, which the composer ignored. One Enter now commits the syllable and sends; Enter that confirms a Japanese or Chinese conversion still only confirms.
- **Command output flooded the `manta·codex` chat.** Tool activity printed by the CLI is now shown as collapsed tool cards, so the answer is not buried under screens of output.
- **Typed terminal input could arrive late or out of order.** Input is sent one request at a time per terminal with pending keystrokes merged, and the background Git/file refreshes no longer start a new run while the previous one is still going (or while the window is hidden), so they cannot crowd out input on the WebView's limited connections.

## [0.2.0-preview.7] - 2026-12-28

### Fixed

- **Pasting several lines into the bundled `manta` TUI on Windows no longer submits after the first line.** Windows consoles have no bracketed paste, so each line break was handled as Enter. The Manta CLI now folds a burst of pasted key events into a single paste that stays in the prompt; Windows bundles pick it up at build time. Ordinary typing followed by Enter, including a Korean IME commit, still submits.

## [0.2.0-preview.6] - 2026-12-28

### Fixed

- **Terminal paste no longer triggers a WebView permission prompt.** Copy and paste go through the OS clipboard in the native shell (Win32 clipboard API; `pbpaste`/`pbcopy`; `wl-clipboard`, `xclip` or `xsel`) instead of `navigator.clipboard`, which made WebView2 ask "127.0.0.1 wants to see text copied to the clipboard". On Windows, plain Ctrl+V now pastes, as in Windows Terminal.
- **Laggy typing and late terminal updates.** The loopback sockets now disable Nagle's algorithm, so each keystroke and output chunk is sent immediately instead of waiting on a delayed ACK.
- **Doubled characters in the bundled `manta` TUI on Windows** (`안녕` → `안안녕녕`) are fixed in the Manta CLI, which now ignores key-release events; Windows bundles pick it up at build time.

## [0.2.0-preview.5] - 2026-12-28

### Added

- **Model setup help in chat.** When Manta native chat has no API key, saved sign-in or local model server, the chat pane now says so and offers a one-click Manta terminal for `/login`, instead of an unexplained failure on the first message. Backed by a new `checkModelConnection` RPC that reports only source names, never secrets.

### Changed

- **The whole UI follows the language toggle.** Every renderer string — worktree, merge, fan-out and environment dialogs, the Changes/Files/Preview panels, terminal launcher, command palette, notifications — now has English and Korean text. Language is a shared store (`useStrings()`), so components no longer thread a `lang` prop.
- **Native shell is the default `bun run start`.** Electron-only scripts moved to `legacy:electron:*` (`setup`, `build`, `start`, `dev`, `ctl`); `check` still builds the frozen Electron main bundle so it keeps compiling.
- **Removing a project is clearly not a delete.** The sidebar button is an ✕ labelled "Remove from this list (files on disk are not deleted)" and confirms with a notice.
- **Plain folders show their own name** instead of the `folder / folder` placeholder.
- **Clearer progress.** The Open Folder button distinguishes waiting on the OS dialog from reading Git state, and the worktree dialog explains the checkout wait.

### Fixed

- **Folder picker no longer opens in an unrelated directory.** It starts next to the most recent project, or in the home folder on first use, instead of Windows' per-executable "last used folder". The dialog title follows the UI language.
- **`codex` and `agy` presets failed on Windows with "file not found".** npm installs these CLIs as `.cmd` wrappers, which `CreateProcess` does not find by bare name. The terminal and chat now resolve the wrapper on `PATH` and run it through `cmd.exe`; a failed start names what was looked for.
- **`codex`, `npm` and other npm-installed commands were blocked in the IDE's PowerShell** (`UnauthorizedAccess` on `name.ps1`). Terminal tabs and tasks now start PowerShell with `-ExecutionPolicy RemoteSigned` for that process only: local scripts run, downloaded unsigned scripts stay blocked, no system setting is changed, and Group Policy still takes precedence.
- **Sidebar refresh no longer waits on each repository in turn.** Projects and their worktrees are inspected in parallel.
- **Korean toolbar labels wrapped one character per line** when the terminal preset strip squeezed the toolbar.

## [0.2.0-preview.4] - 2026-12-26

### Added

- **End-to-end `MANTA_TRACE_ID` propagation & bundled Manta CLI with Docker sandbox.** Native ACP/Codex chat threads propagate `MANTA_TRACE_ID=ide-<threadId>` through Manta CLI → Remora → Reef, and Windows releases bundle the latest Manta CLI (`--sandbox docker`, `MANTA_SANDBOX`, opt-in redacted trajectory logging).
- **Full Manta AI Infrastructure Ecosystem docs.** Linked all 5 open-source Rust components (`manta-ide`, `manta`, `remora`, `fin`, `manta-lab`) in both English and Korean READMEs.

### Fixed

- **Native shell persistent multi-turn ACP chat & tool cards.** Kept one long-lived `manta acp` process and `sessionId` per chat thread across turns, streamed and persisted `tool_call` / `tool_call_update` cards, enforced read/search-only approvals in `PLAN` mode, and set `MANTA_REMORA_CLIENT=ide` for native PTY sessions too.

## [0.2.0-preview.3] - 2026-12-25

### Added

- **Native Win32 Explorer folder picker (zero PowerShell).** Windows `pickRepoFolder` now calls COM `IFileOpenDialog` (`FOS_PICKFOLDERS`) directly inside the process with no console flash.
- **Safe atomic rollback installers (`install.ps1` / `install.sh`).** Detects running Manta IDE instances, stages downloads cleanly, swaps with `.bak` backup, and restores the previous installation automatically on any failure.
- **Korean / English UI toggle & first-run onboarding.** Auto-detects system language (`ko` / `en`), provides a 3-step onboarding card, responsive layout for narrower screens, and bundles Manta CLI `v0.2.0`.

## [0.2.0-preview.2] - 2026-12-25

### Fixed

- **Windows console window flashing (`CREATE_NO_WINDOW`).** Background `git`, `gh`, `powershell`, `manta`, and `taskkill` invocations now set `CREATE_NO_WINDOW` on Windows so GUI builds never flash black console windows during polling or actions.
- **Files tab & `Ctrl+Shift+F` search in the native Rust shell.** Fixed JSON field names (`relPath` in `listDir` / `searchFiles`, `text` in `searchFiles`) to match the renderer contract.
- **Changes tab Stage/Discard buttons & untracked nested files.** `gitStatus` now runs `--porcelain=v1 -uall` and returns `staged`, `unstaged`, and `untracked` booleans.
- **Worktree Push/Pull/Discard parity.** Native `gitPush` now runs `git push -u origin HEAD`, `gitPull` uses `--ff-only`, and `gitStage` / `gitUnstage` / `gitDiscard` validate paths inside the worktree before invoking git.
- **Windows Check timeout cleanup.** `runCheck` now terminates the full Windows process tree via `taskkill /T /F /PID` on timeout so grandchildren cannot hold pipes open.
- **Detached HEAD & chat polish.** Standardized detached worktree label to `(detached)`, emitted `thread-deleted` on `chatDelete`, normalized Cargo task source to `cargo`, and removed stale phone-sync copy from empty chat state.

## [0.2.0-preview.1] - 2026-12-25

### Added

- **Zero-dependency Rust native releases (no Electron).** Official Windows, Linux, and macOS packages now ship the ~650 KB zero-crate Rust desktop shell (`native/`) with the bundled `manta` CLI instead of Electron, slashing downloads by **17–25×**: Windows installer `142 MB → 7.4 MB`, Windows ZIP `163 MB → 6.4 MB`, Linux tarball `126 MB → 7.2 MB`, and macOS arm64 `6.6 MB`.
- **Embedded Win32 WebView2 host.** Native Windows builds now embed Microsoft Edge WebView2 directly inside a DPI-aware, dark-titlebar Win32 window with the embedded Manta icon and no console window flash (using `WebView2Loader.dll` via raw COM vtable FFI, with automatic fallback to Edge `--app`).
- **End-to-end native window CI smoke tests.** `--smoke-test` verifies real Win32 WebView2 (`windows-latest`) and Xvfb WebKitGTK (`ubuntu-latest`) page load + authenticated RPC handshake on every push and release.

- **Chat history survives restarts.** Conversations are saved to `chat.json` in the config folder (up to 50 threads, 500 messages each, tool output trimmed, images over ~200 KB left out) and come back when you reopen the app. A reply that was still being written when the app closed is marked as interrupted. The agent process is new, so restored threads show a note that it does not remember the conversation. Threads whose worktree no longer exists are dropped. Both shells.
- **Undo merge.** After a merge, a bar offers *Undo merge*. It resets the base branch to where it was and, if the merge had removed the worktree and branch, brings them back with the agent's work. It is only allowed while nothing newer could be lost: the primary checkout must still be on the base branch at exactly the merge commit with no uncommitted changes; otherwise it explains why and suggests `git revert -m 1`. Works in both shells.
- **Checks in the compare view.** Run a command (tests, build, lint) in every fan-out attempt's worktree, one after another, and see Passed / Failed / Timed out with duration and the end of the output next to each diff. The command is guessed from `package.json`, `Cargo.toml`, `go.mod` or `pyproject.toml`, can be edited, and is remembered per repository. A failed attempt's button reads "Merge anyway". Output is capped, and a timeout (10 min) kills the whole process tree. Works in both the Electron and native shells.
- **Environment check.** On first launch (and from the command palette) Manta IDE reports whether `git`, the Manta CLI, Codex and agy are installed, with a link or copyable command for each missing one. It opens by itself only once, and only when git or every agent CLI is missing. Available in both the Electron and native shells.

### Changed

- **Fan-out prompt delivery.** Terminal agents now get their prompt once they have printed something and gone quiet (0.8 s), instead of after a fixed 2.5 s, so slow-starting TUIs are no longer typed into half-started. Falls back to typing after 20 s if the agent never prints, and to the old fixed delay on hosts that cannot report terminal output.

### Fixed

- Native shell: a command that printed and exited immediately (for example a missing agent CLI's error) could lose its output, and its session stayed "running" forever, because the terminal session was registered after the process started. Sessions are now registered before any output can arrive.
- Release workflow: the publish job now checks out the repo so release notes can be generated.

## [0.1.0-preview.4] - 2026-12-25

### Added
- **Fan out a task.** Send one prompt to several agents (chat or terminal), each in its own `fanout/<group>/<agent>` worktree, then **compare** their results side by side, merge the best one and discard the rest. Groups are recognized from branch names, so they survive restarts.
- **Merge worktrees back.** A **Merge** action in **Changes** merges a worktree branch into its base branch with a merge commit or a squash. It refuses on uncommitted changes, aborts cleanly on conflict and leaves the primary checkout untouched. Optionally removes the worktree and branch afterwards. Also available as `POST /v1/worktrees/merge` on the local control API.
- **Review committed work.** **Changes** now switches between *Uncommitted* and *vs base*, with ahead/behind and file counts, so an agent's commits stay reviewable.
- **Ask the agent to resolve conflicts** directly from the merge dialog.
- **Delete a worktree's branch** together with the worktree. Branches with unmerged commits need an explicit choice and show a recovery command.
- **Worktree status board.** Each worktree shows *working*, *needs you*, *failed* or *done*, with a sidebar summary and desktop notifications for worktrees you are not looking at.
- **Windows ConPTY** in the native Rust shell (`CreatePseudoConsole`), so full-screen terminal programs can run there.
- Keyboard focus rings on all controls and subtle motion (disabled by `prefers-reduced-motion`).

### Changed
- Controls the native Rust shell does not provide yet (Mobile, Devices, Embedded, image attach) are hidden instead of doing nothing.
- Terminal sessions are closed only after a worktree removal or merge has passed its safety checks.
- Native terminals decode UTF-8 correctly across read boundaries.

### Fixed
- Native shell: `createWorktree` ignored the selected base branch (it read `baseBranch` while the UI sends `baseRef`) and never ran the setup script.
- Native shell: opening a terminal could deadlock because the child process modified the environment between `fork` and `exec`.
- Native shell: the Changes tab could fail to refresh because newer RPC methods were missing from the injected bridge. A test now guards against this.

## [0.1.0-preview.3] - 2026-12-25

### Added
- Bundled Manta CLI in release builds and clearer errors when it is missing.
- One-line installers (`install.ps1`, `install.sh`) with SHA-256 verification and a Scoop bucket.
- Experimental zero-dependency Rust desktop shell in [`native/`](native/README.md).

## [0.1.0-preview.2] - 2026-12-24

### Added
- Windows x64 `.exe` installer (per-user, no administrator rights) and Linux x64 bundle.
- Unscripted worktree demo and first-run feedback forms.

## [0.1.0-preview.1] - 2026-12-24

### Added
- First public preview: Git worktree per agent, terminals with split panes, chat, diff review with line comments, local control API and optional mobile access.

[Unreleased]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.10...HEAD
[0.2.0-preview.10]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.9...v0.2.0-preview.10
[0.2.0-preview.9]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.8...v0.2.0-preview.9
[0.2.0-preview.8]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.7...v0.2.0-preview.8
[0.2.0-preview.7]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.6...v0.2.0-preview.7
[0.2.0-preview.6]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.5...v0.2.0-preview.6
[0.2.0-preview.5]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.4...v0.2.0-preview.5
[0.2.0-preview.4]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.3...v0.2.0-preview.4
[0.2.0-preview.3]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.2...v0.2.0-preview.3
[0.2.0-preview.2]: https://github.com/givememonkblanc/manta-ide/compare/v0.2.0-preview.1...v0.2.0-preview.2
[0.2.0-preview.1]: https://github.com/givememonkblanc/manta-ide/compare/v0.1.0-preview.4...v0.2.0-preview.1
[0.1.0-preview.4]: https://github.com/givememonkblanc/manta-ide/compare/v0.1.0-preview.3...v0.1.0-preview.4
[0.1.0-preview.3]: https://github.com/givememonkblanc/manta-ide/releases/tag/v0.1.0-preview.3
