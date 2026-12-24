# Manta IDE

[한국어](README.ko.md) · [Getting started](#getting-started) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

Manta IDE is a desktop workspace for the [Manta coding agent](https://github.com/givememonkblanc/manta). Give each task a Git worktree, run an agent or a shell there, and review its changes alongside the conversation.

![Manta IDE with four Git worktrees, a chat about a new palette, and the resulting diff](docs/workspace.png)

*The screenshot uses a scripted local agent in a sample repository. The file edit, tests and Git diff ran locally.*

## Getting started

**Windows x64 preview** — Extract the whole ZIP and open `Start-Manta-IDE.cmd` (small download) or `Manta IDE.exe` (offline bundle). The small package downloads Electron once and checks its SHA-256. See [Windows setup](docs/windows.md). Neither package requires Node.js or Bun.

### Run from source

Use Node.js 22.13 or later, Bun 1.5.0 and Git. Linux and macOS use Python 3 for terminal sessions. Linux also needs a graphical session, Electron's system libraries and, on some older CPUs, `unzip`. Windows 10 22H2 and Windows 11 x64 use PowerShell with ConPTY.

From the repository root, run these commands. The first setup downloads the Electron runtime.

```sh
bun install --frozen-lockfile
bun run setup:electron
bun run start
```

On Windows, you can instead run the following command in PowerShell. The installer builds from this checkout, adds `manta-ide` and `manta-ctl` to the user PATH, and creates shortcuts. Keep the checkout in place.

```powershell
powershell -File .\scripts\install-win.ps1
```

### Your first workspace

1. Click **Add** and select a trusted Git repository or a plain folder. You can browse files and use a shell before configuring a model.
2. For a Git repository, use **New Git Worktree** next to the repository name to try a change on its own branch. Read any proposed setup command before creating the worktree.
3. For native chat, configure the [Manta CLI](https://github.com/givememonkblanc/manta). Install it separately when running from source. Make sure `manta --help` works in your terminal. Select **Chat** to send a task or **Terminal** for an interactive session.
4. Open **Changes** and select a file to inspect its diff. Click a line to send a review comment to the agent. Check the staged files before committing. When nothing is staged, **Commit** stages all changes.

**BUILD** can approve tool requests automatically. **PLAN** limits approvals, but it is not a sandbox. Use a disposable checkout for unfamiliar projects. See [security and private data](SECURITY.md) before enabling mobile access.

## Tools

| Task | Where to start |
| --- | --- |
| Find a file or search across files | Ctrl+P or Ctrl+Shift+F |
| Run a project command | **Tasks** or Ctrl+K. Reads `manta.json`, `package.json`, `Cargo.toml` and Makefiles. |
| Run a second agent | **Terminal** supports independent tabs and split panes. AGY and Codex require their own CLIs and accounts. |
| Review and share changes | **Changes** provides staging, commits, pull and push. Creating a pull request requires authenticated GitHub CLI (`gh`). |
| Preview an app | **Preview** opens a running HTTP or HTTPS service. |
| Work with hardware | **Embedded** uses [PlatformIO Core](https://docs.platformio.org/en/latest/core/installation/index.html). Open a folder with `platformio.ini` or create an ESP32 or STM32 starter in an empty folder. Select an environment, build and check the port before uploading. Close the serial monitor before flashing. |
| Inspect a remote device | **Devices** connects to a separately configured Manta Hub. **Mobile** starts an optional phone interface. |

### Model routing and traces

New chat sessions default to Manta native. With a configured [Remora](https://github.com/givememonkblanc/remora) gateway, the IDE identifies itself to the CLI as `ide`. The CLI reads the product key from the local Remora configuration. Direct AGY sessions can write timing and usage records to an existing Reef outbox. Neither service is required to launch the desktop.

### Local control

With the IDE open, run these from the repository root. Run `bun run ctl` for the complete command list. The Windows source installer also provides the `manta-ctl` launcher.

```sh
bun run ctl worktrees
bun run ctl terminals
bun run ctl tasks .
```

## Development

```sh
bun run dev
bun run check
bun audit
```

`check` runs TypeScript, the Bun tests and the production build. See [CONTRIBUTING.md](CONTRIBUTING.md) for platform checks and the source layout.

Licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE).
