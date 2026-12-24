# Contributing to Manta IDE

English and Korean reports are welcome. Include the operating system, version, selected backend, reproduction steps and what you expected. Use the [security guide](SECURITY.md) for private reports.

Follow the [setup instructions](README.md#run-from-source), then run `bun run dev` for the renderer and desktop shell. Restart after changing the Electron main process or preload.

| Directory | Responsibility |
| --- | --- |
| `src/main` | Electron, IPC, Git, agent clients, terminals and local services |
| `src/renderer` | React workspace, chat, terminal and inspector |
| `src/shared` | Shared types, presets and bridge contracts |
| `scripts` | Development, installation and the local control CLI |
| `tests` | Bun tests using temporary workspaces and local services |

Run `bun run check` and `bun audit` before submitting changes. The tests create temporary Git repositories, launch local processes and open short-lived HTTP listeners. Run them on an isolated development machine. No paid model credentials are required.

For a desktop change, run `bun run start` with a disposable repository. Check the empty state, add the repository, switch worktrees, launch a shell, inspect a changed file and close the window. For changes to permissions or IPC, test both allowed and denied actions. List the platforms tested and any simulated backends in the pull request.

## Windows packaging

After `bun install --frozen-lockfile` and `bun run build`, use Python 3.9+ from the repository root. Packaging works on Linux and Windows. Supply a Windows x64 Manta CLI built separately, include its matching license notices, or omit both CLI options to use an existing CLI on PATH.

```sh
python scripts/windows-bundle.py --bootstrap --cli manta.exe --cli-notices CLI-NOTICES.txt quick.zip
python scripts/windows-bundle.py --electron electron-v45.8.2-win32-x64.zip --cli manta.exe --cli-notices CLI-NOTICES.txt offline.zip
```

The packager reads the Electron version and checksum from the pinned dependency. The first command generates the launcher from its template. The second verifies the runtime before packaging. Without either option, the output is an app overlay for a separately unpacked runtime. Never commit generated archives.

Windows CI runs the generated launcher with `/prepare`, then temporarily replaces the entry point in that disposable copy to test the actual Electron renderer, Git worktrees, Korean paths and PowerShell restart. For a source build without shortcuts or user PATH changes, run `powershell -File .\scripts\install-win.ps1 -BuildOnly`.
