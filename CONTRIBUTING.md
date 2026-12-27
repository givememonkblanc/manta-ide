# Contributing to Manta IDE

English and Korean reports are welcome. Include the operating system, version, selected backend, reproduction steps and what you expected. Use the [security guide](SECURITY.md) for private reports.

Read [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) first: it explains the two desktop shells and the `window.ide` contract they share. Follow the [setup instructions](README.md#run-from-source), then run `bun run start` for the renderer and the native shell (`bun run legacy:electron:dev` for the frozen Electron shell; restart it after changing the Electron main process or preload).

| Directory | Responsibility |
| --- | --- |
| `src/main` | Electron, IPC, Git, agent clients, terminals and local services |
| `src/renderer` | React workspace, chat, terminal and inspector |
| `src/shared` | Shared types, presets and bridge contracts |
| `scripts` | Development, installation and the local control CLI |
| `native` | Experimental zero-dependency Rust shell (see [native/README.md](native/README.md)) |
| `tests` | Bun tests using temporary workspaces and local services |

Run `bun run check` and `bun audit` before submitting changes. The tests create temporary Git repositories, launch local processes and open short-lived HTTP listeners. Run them on an isolated development machine. No paid model credentials are required.

### Native Rust shell

```sh
cd native
cargo test
cargo check --target x86_64-pc-windows-gnu --tests   # type-checks the Windows code from Linux/macOS
```

When you add a method to `window.ide`, implement it in both shells (see the architecture guide). `cargo test` fails if the injected bridge calls an RPC method the server does not handle. Windows-only code (ConPTY) can only be exercised by the `windows-latest` CI job, so say so in the pull request if you could not run it.

For a desktop change, run `bun run start` with a disposable repository. Check the empty state, add the repository, switch worktrees, launch a shell, inspect a changed file and close the window. For changes to permissions or IPC, test both allowed and denied actions. List the platforms tested and any simulated backends in the pull request.

## Desktop packaging

After `bun install --frozen-lockfile` and `bun run legacy:electron:build`, use Python 3.9+ from the repository root.

**Windows x64** (works on Linux and Windows; supply a Windows x64 Manta CLI built separately, include its matching license notices, or omit both CLI options to use an existing CLI on PATH):

```sh
python scripts/windows-bundle.py --bootstrap --cli manta.exe --cli-notices CLI-NOTICES.txt quick.zip
python scripts/windows-bundle.py --electron electron-v45.8.2-win32-x64.zip --cli manta.exe --cli-notices CLI-NOTICES.txt offline.zip
```

**Linux x64 & macOS arm64** (downloads and verifies the pinned Electron archive automatically unless `--electron` is passed):

```sh
python3 scripts/unix-bundle.py --platform linux-x64 Manta-IDE-Linux-x64.tar.gz
python3 scripts/unix-bundle.py --platform darwin-arm64 Manta-IDE-macOS-arm64.zip
```

Pushing a `v*` tag (or running **Release bundles** manually in GitHub Actions) builds Windows, Linux, and macOS archives plus `SHA256SUMS.txt` into a draft GitHub Release.

The packagers read the Electron version and checksum from the pinned dependency. The first Windows command generates the launcher from its template. Never commit generated archives.

Windows CI runs the generated launcher with `/prepare`, then temporarily replaces the entry point in that disposable copy to test the actual Electron renderer, Git worktrees, Korean paths and PowerShell restart. For a source build without shortcuts or user PATH changes, run `powershell -File .\scripts\install-win.ps1 -BuildOnly`.
