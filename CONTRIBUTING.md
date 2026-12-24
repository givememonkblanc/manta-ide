# Contributing to Manta IDE

English and Korean reports are welcome. Include the operating system, version, selected backend, reproduction steps and what you expected. Use the [security guide](SECURITY.md) for private reports.

Follow the [setup instructions](README.md#getting-started), then run `bun run dev` for the renderer and desktop shell. Restart after changing the Electron main process or preload.

| Directory | Responsibility |
| --- | --- |
| `src/main` | Electron, IPC, Git, agent clients, terminals and local services |
| `src/renderer` | React workspace, chat, terminal and inspector |
| `src/shared` | Shared types, presets and bridge contracts |
| `scripts` | Development, installation and the local control CLI |
| `tests` | Bun tests using temporary workspaces and local services |

Run `bun run check` and `bun audit` before submitting changes. The tests create temporary Git repositories, launch local processes and open short-lived HTTP listeners. Run them on an isolated development machine. No paid model credentials are required.

For a desktop change, run `bun run start` with a disposable repository. Check the empty state, add the repository, switch worktrees, launch a shell, inspect a changed file and close the window. For changes to permissions or IPC, test both allowed and denied actions. List the platforms tested and any simulated backends in the pull request.
