<p align="center">
  <img src="docs/brand/social.png" alt="Manta IDE — Parallel Git worktrees for coding agents" width="100%">
</p>

<p align="center">
  <a href="https://github.com/givememonkblanc/manta-ide/actions/workflows/ci.yml"><img src="https://github.com/givememonkblanc/manta-ide/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/givememonkblanc/manta-ide/releases"><img src="https://img.shields.io/github/v/release/givememonkblanc/manta-ide?include_prereleases&label=release" alt="Release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-blue.svg" alt="License: Apache-2.0"></a>
  <img src="https://img.shields.io/badge/Rust-native%20shell-orange.svg" alt="Rust · native shell">
  <a href="https://github.com/givememonkblanc/manta-ide/stargazers"><img src="https://img.shields.io/github/stars/givememonkblanc/manta-ide?style=social" alt="GitHub stars"></a>
</p>

<h3 align="center">Give each coding agent its own Git worktree.</h3>

<p align="center">
  Switch tasks without stopping terminals. Review each diff beside the conversation and send line comments back to the agent. The desktop app bundles <strong>Manta CLI</strong> and runs native <strong>PowerShell</strong> on Windows through ConPTY.
</p>

<p align="center">
  <a href="https://github.com/givememonkblanc/manta-ide/releases">Downloads</a> ·
  <a href="#try-it-without-an-api-key">Try it</a> ·
  <a href="#run-from-source">Build</a> ·
  <a href="README.ko.md">한국어</a>
</p>

---

<p align="center">
  <img src="docs/demo.gif" alt="Manta IDE — Git worktree, terminal and diff review" width="100%">
  <br>
  <sub>Recorded walkthrough of the exercise below. Apply a patch in <code>dusk</code>, inspect <code>palette.css</code> and switch back to a clean <code>main</code>.</sub>
</p>

---

## Share an app

In **My work → From brief to launch → Suggested environment → Set up deployment**, choose how to use the app.

- **On this PC** keeps local and existing SSH deployments available.
- **My devices** starts a foreground Tailscale Serve session for an HTTP app running on this PC. Sign in and enable HTTPS and Serve first. Find online devices under **Live → Connect PC or server**. Remote desktops still require verified SSH and Docker.
- **Share link** creates a temporary Cloudflare Quick Tunnel. Anyone with the link can use the entire app unless you specify an email for a one-time PIN. No SSE. Windows x64 bundles cloudflared. Elsewhere install 2026.9.2 or later.
- **Publish** deploys static assets with Cloudflare Workers. Install Node.js and Wrangler 4 (`npm install -g wrangler@4`). Check, dry-run, connect the intended account, review again and approve. Publishing may overwrite a Worker with the same name and incur charges.

Only one temporary share runs per desktop. Stop it before reusing the port. Shares close on IDE exit or after one hour. Do not expose admin panels or development secrets. Published Workers remain available independently. See the [Rust CLI guide](https://github.com/givememonkblanc/manta#share-a-running-http-app).

## Create on AWS (preview)

Open **My work → From brief to launch → Suggested environment → Set up deployment → Advanced settings → Create on AWS**. Install [AWS CLI v2](https://aws.amazon.com/cli/), sign in or connect a named profile, and review the account and region. Run all checks and approve the billable resources and files. CloudFormation runs independently after submission. Use **AWS status** to check progress on reopening.

A private EC2 server behind CloudFront gets a public HTTPS address. Choose an unused hostname in a delegated public Route 53 zone for custom DNS and ACM. Docker services can request a new RDS PostgreSQL instance with seven days of automatic backups. Pause writes before snapshot recovery. The original DB remains billable. See [costs, required permissions, retention and cleanup](https://github.com/givememonkblanc/manta/blob/main/docs/managed-aws.md).

## Managed SSH deployments

Open **My work → From brief to launch → Suggested environment**. Pick a local trial or your own Linux account with Python 3.10+, verified SSH keys and processes that survive logout. Docker services also require access to the engine. Check the connection and review the file list after QA. The selected bundle and destination are pinned by digest. Windows packages include the [official Python 3.14.11 embeddable runtime](https://www.python.org/downloads/release/python-31411/) and its license for local trials.

The destination supervises loopback HTTP after Manta exits. Three failures trigger a restart, with at most two restarts per five minutes before fallback to a prior healthy release where available. Read the last 20 events in Operations. Configure ingress, HTTPS and database backups separately. Host or supervisor outages require redeployment. See the [CLI guide](https://github.com/givememonkblanc/manta#supervised-deployment) for bundle limits and removal.

## From brief to launch

Use **My work → From brief to launch** to set acceptance criteria, select a worktree and optionally ask an AI to implement the brief on a separate copy.
Review the commands, then run functional QA, load and edge cases, defensive security checks, adversarial review and build.
A missing command blocks verification. For independent review, a fresh AI session must respond with PASS and supporting evidence.
Optional repair runs once on a separate copy, then every gate runs again. Review any changed commands.

Approving deployment checks the current Git source snapshot, runs your deploy command and checks health.
Enable one-minute monitoring while the panel is open. A failed health check stops monitoring and offers manual rollback when configured.
History stores step receipts, excluding prompts and raw output. Reopen the same worktree to check a previous deployment with an unchanged profile.
Only run trusted project commands. Keep secrets outside the profile and test against controlled fixtures.
The snapshot excludes ignored artifacts. Use immutable builds for production. [Try the offline exercise](examples/delivery).

## Try it without an API key

These commands verify the latest stable IDE release with its matching Manta CLI and Pado. Before the first paired release, build from source or use a verified local installer. Set `MANTA_IDE_TAG` to select a specific paired release.

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.ps1 | iex
```

**Linux (x64):**
```sh
curl -fsSL https://raw.githubusercontent.com/givememonkblanc/manta-ide/main/install.sh | sh
```

Open a new terminal and run `manta --version` and `pado --version`. See [downloads](https://github.com/givememonkblanc/manta-ide/releases) or the [Windows guide](docs/windows.md).

With Git installed, clone a disposable copy in an empty location. This exercise needs no model, Node.js or Bun.

```sh
git clone --depth 1 https://github.com/givememonkblanc/manta-ide.git manta-demo
```

1. Click **Add** and select `manta-demo`. Click **+** next to the repository, enter `dusk` and click **Create Worktree**. Leave the setup command empty.
2. Select **dusk**. Open **Terminal**, choose the **Terminal** preset and run `git apply examples/prism/dusk.patch`.
3. Open **Changes** and select `palette.css`. Three colors have changed. Switch back to **main** and confirm it has no changes.

[Share your first run](https://github.com/givememonkblanc/manta-ide/issues/new?template=first-run.yml) · [Report a bug](https://github.com/givememonkblanc/manta-ide/issues/new?template=bug.yml) · [Discussions](https://github.com/givememonkblanc/manta-ide/discussions) · [Security](SECURITY.md) · [Contribute](CONTRIBUTING.md)

## Why Manta IDE?

Most parallel coding-agent tools assume macOS/Linux with `tmux` and tell Windows developers to use WSL2. Manta IDE is built for native cross-platform worktree workflows from day one:

| Capability | Manta IDE | Terminal worktree wrappers (`tmux`) | Single-checkout IDE |
| --- | --- | --- | --- |
| **Isolated Git worktree per task** | Built-in (`+` button, clean `main`) | Built-in | Manual branch switching |
| **Native Windows PowerShell (ConPTY)** | Native, zero WSL2 required | Requires WSL2 / `tmux` | Native |
| **Review diff & click line -> send to agent** | Side-by-side inside the workspace | External `git diff` | Diff view only |
| **Agent freedom** | Bundled Rust `manta` + Codex + AGY + shell | CLI agents | Vendor-locked |
| **Zero-API-key 60s test drive** | Included (`examples/prism/dusk.patch`) | Needs API key | Needs account |

<p align="center">
  <img src="docs/fanout-merge.gif" alt="Manta IDE — compare and merge two agent branches" width="100%">
  <br>
  <sub>Compare two branches, merge the preferred changes and discard the other branch. The recording uses simulated agent commits in a demo repository.</sub>
</p>

## Run from source

Use Bun 1.5.0, a stable Rust toolchain and Git. Linux also needs a graphical session with GTK 3 and WebKit2GTK; Windows 10 22H2 and Windows 11 x64 use the WebView2 runtime and PowerShell with ConPTY.

From the repository root, run these commands. `start` builds the renderer and launches the native Rust shell.

```sh
bun install --frozen-lockfile
bun run start
```

The frozen Electron shell is still buildable from the `legacy:electron:*` scripts (`bun run legacy:electron:setup`, then `bun run legacy:electron:start`). It needs Node.js 22.13 or later and, on Linux and macOS, Python 3 for terminal sessions. On Windows, the following PowerShell command installs that Electron build from this checkout, adds `manta-ide` and `manta-ctl` to the user PATH, and creates shortcuts. Keep the checkout in place.

```powershell
powershell -File .\scripts\install-win.ps1
```

### Your first workspace

1. Click **Add** and select a trusted Git repository or a plain folder. You can browse files and use a shell before configuring a model.
2. For a Git repository, use **New Git Worktree** next to the repository name to try a change on its own branch. Read any proposed setup command before creating the worktree.
3. For native chat, configure the [Manta CLI](https://github.com/givememonkblanc/manta). Install it separately when running from source. Make sure `manta --help` works in your terminal. If no model is connected yet, the chat pane shows setup help with a button that opens a Manta terminal for `/login`. Select **Chat** to send a task or **Terminal** for an interactive session.
4. Open **Changes** and select a file to inspect its diff. Click a line to send a review comment to the agent. Check the staged files before committing. When nothing is staged, **Commit** stages all changes.

**BUILD** can approve tool requests automatically. **PLAN** limits approvals, but it is not a sandbox. Use a disposable checkout for unfamiliar projects. See [security and private data](SECURITY.md).

## Find your next step

- Select the project name to see detected tools, frameworks, recent commits and the last conversation. Installed tools may require sign-in.
- Basic mode offers editable drafts for features, bug fixes and design changes. Choose where to edit before sending a change request from the original Git checkout. After switching to a safe copy, review and send the draft there.
- **Run** shows the detected launch command. Install dependencies and run scripts only for trusted projects. When the server prints a local address, choose **Open preview**. Otherwise enter its address manually in Preview. Choose **Stop server** when finished.
- **Work report** shows current file changes, the latest assistant reply and the last recorded check in this session. Files from multiple tasks may appear together. Verify changes again before applying.
- **Manta guide** suggests actions locally. Asking AI opens a new Plan conversation and sends your question, detected stack and task names to the configured Manta model.

## Start safely in an existing project

Switch between **Basic** and **Advanced** in the top bar. Basic simplifies project navigation. Advanced keeps the original Git tools, monitor and graph editor. Manta remembers the choice locally.

1. Commit pending edits in the primary Git checkout. Choose **Safe development → Create safe copy** to branch from its current commit. Chat targets the current folder. Send your draft after switching to the copy.
2. In the tracked copy, chat asks the AI to stay in the worktree and preserve unrelated behavior and design. A Git worktree is not a security sandbox. Ignored files and installed dependencies are not copied automatically.
3. **Compare screens** shows two running local servers or overlays two screenshots with a slider. **Automate** offers regression, quality, release readiness and parallel checks. Preview commands before running them. Only explicitly saving a template replaces the workspace graph.
4. Review the file list and save changes in **Verify & apply**. Run a discovered check and approve the local merge. **Restore original** undoes the most recent safe application tracked locally for that project. Switching the original branch, committing again or leaving uncommitted changes blocks restoration. The copy stays available. Remote changes are unaffected.

## Manage multiple agents

**Plain folders** work without initializing Git in your project. Manta uses Git internally in its profile to track a separate copy. It includes selected UTF-8 source, configuration and documentation files up to 2 MiB each, 128 MiB and 10,000 files in total. Hidden files, dependencies, media, most TXT files and links are excluded. The team receives file counts including JPG/JPEG and TXT totals. Review and apply individual text files after verification. Changes to the original are protected and deletions stay manual.

For one coding goal, open a trusted folder or clean Git project in the native desktop app with Codex signed in and OpenCode configured. In **My work**, select **Auto team** and choose **Start team**. Codex assigns two complementary tasks. The agents take turns in one new worktree. The second sees the first agent's changes and report. Expand **Team activity** to inspect each step.

Manta runs the detected project test on this PC. A fresh read-only Codex session checks the original request, files and test evidence. The team can correct and recheck up to twice. Missing tests, unresolved failures and interrupted runs need review. A worktree separates edits but does not sandbox commands. Check the result before applying it. Use the same card for clarifications and a new card for a different goal.


Basic mode starts in **My work**. Choose **New task** to select a project and chat with one AI or divide work among several. Active sessions and changes to review appear in one list. Find safe development and automation under **Tools**.

Open **Manage all agents** for search, history and usage. Advanced mode starts in the IDE.

- Choose a worktree for a new chat or terminal. **Run in parallel** creates separate Git worktrees with a shared goal and optional individual assignments. Sessions in the same worktree share files.
- **Inbox** shows errors, replies, possible questions, permission prompts and file overlaps. Check the original session before responding. Marking an item seen never grants permission. File counts cover the whole worktree. Line hints show local edits or committed changes for clean files.
- **Review & merge** opens the comparison, selection and verification tools. Review both the destination and the check command before writing. A shared file path alone does not establish a conflict.
- **Project brief** stays on this PC until you enable inclusion in chat, parallel requests and agent workflows. It is shared across worktrees of that project. Keep credentials out of it.
- **Workflow** supports agent nodes alongside checks, branches and joins. Each directly connected agent can pass up to 4,000 characters of its reply. Edit mode requires a separate Git worktree. Run tests separately to verify the result. Exported graphs include node prompts.
- **Timeline** keeps up to 300 recent state events locally. **Usage** reads explicit `Total tokens` and `Total cost` (USD) fields in agent terminal output when available. These are indicative and may be incomplete.

### Finish a review in Basic mode

1. Choose **Review changes** and apply the edits you want. Manta opens the next file or another running computer for the same worktree. You choose what to take from each computer.
2. After the last file, check the destination and the suggested command. Click to run it. Expand the details for other commands or to revisit individual files.
3. If a check fails, draft a follow-up in chat and review it before sending. If it passes, finish the review and inspect Git changes before committing. For a safe copy, continue in Safe development.

Recent applications and their sources stay on this PC by workspace. Check results last for the session. Applying more edits clears the previous result.

## Live view for agent computers

Open a Git project in the native app and select **Live view**. Install the Docker CLI and start a Linux container engine first. Check the active Docker context before copying a project. **Prepare Linux image** downloads several GB of desktop tools once. Existing local chats and terminals stay on the host.

1. In **New computer**, choose a worktree, app, CPU and RAM limit. Manta copies a Git archive of the latest commit. This includes committed secrets and excludes uncommitted changes, host sign-ins, Git history and submodule contents.
2. Try the text editor or terminal offline. **+ App** also launches Firefox, Codex, Claude Code and OpenCode. Cloud agents need network access at creation and a separate sign-in inside the guest. Networking defaults to off. Enabling Docker bridge networking can expose LAN services to the guest.
3. Drag a grip to rearrange screens, adjust a two-way split with the slider or double-click to enlarge. Enable **Control** on one panel to send input. Use the paste field for composed text. Shift + Esc releases control. Processes keep running during control.
4. Each project lives in ~/project. Agents can use ~/manta-screen to capture their desktop and xdotool to interact with it. Use **Review** to compare against current local files and apply selected edits to the original worktree. Review supports the first 500 files, UTF-8 text up to 256 KiB each, excluding deletions.
5. Hiding a screen or closing Manta leaves computers running. Pause freezes all processes. Shutdown keeps saved files and restart relaunches the selected app. Duplicating a stopped computer copies guest credentials too. Bring back needed files before deleting.

Each desktop has its own display, processes, filesystem and clipboard. Containers share a Linux kernel. Use trusted projects and Docker engines. Manta publishes no guest ports and mounts neither the host project nor the Docker socket. Existing sessions remain where they started.

### Run on another PC or a server

1. Use a trusted SSH host with key authentication, a Linux Docker engine and permission to use Docker. Install OpenSSH and the Docker CLI on the controlling PC. Live shows each Manta guest on the selected device. The host's own desktop stays private.
2. Configure an alias in `~/.ssh/config` as below. Verify and register the server host key independently first. Check that `ssh office-pc docker info` and `docker --host ssh://office-pc info` work without prompts. See [Docker over SSH](https://docs.docker.com/engine/security/protect-access/).
3. Open **Live → Connect PC or server**, choose a type and enter the alias. Select **Test and connect**, prepare the image on that machine if needed and select **New desktop here**.
4. Confirm the destination before sending the latest Git snapshot and assignment. Check for committed secrets first. Use **Review** to merge individual edits from each machine into the same local worktree and run checks.
5. Disconnecting stops monitoring and leaves desktops running. Reconnect from the same Manta profile to resume. To forget a host, first retrieve any edits, stop and remove its desktops, then disconnect it.

```sshconfig
Host office-pc
    HostName pc.example.org
    User developer
    Port 22
    IdentityFile ~/.ssh/id_ed25519
    IdentitiesOnly yes
    BatchMode yes
    StrictHostKeyChecking yes
    ForwardAgent no
```

### When two agents edit the same file

Live **Review** and worktree **Pick changes** compare the common base, the current destination and the incoming file. Live view uses the snapshot imported at creation. Worktrees use the unique Git merge base of their HEADs. A missing or ambiguous base stops the review.

Apply one agent's edits, then open the other review. Destination-only lines stay in place and identical changes are skipped. **Select safe** leaves conflicting regions alone. Each conflict keeps the current version by default. Expand **Common base** to compare, then choose **Take incoming** only where needed. Preview before applying and run project tests to check how the changes work together.

## Workspaces

Open **All projects** in the top bar. Enter a name and choose **New** for an empty space or **Duplicate** to start with the current projects. Reopen the menu to select folders in the catalog. Removing a folder from a named space leaves its files and other spaces intact.

- Worktree tabs, active selection, preview address, layout and workflow are saved locally per space. The same worktree shares files, conversations and running sessions across spaces. Finish edits and stop scheduled checks before switching.
- Use **Monitor** to jump to a worktree, **Compare** for side-by-side review and **View** to save a layout. Drag the inspector header to either half of the window to move it.
- In **Workflow**, drag steps to reorder them. Click a step to run it. Test runs the displayed project command in the active worktree. Review and merge require explicit interaction.
- Export a `.manta` file to share project names, layout and steps. A template omits project names. Import links unique names from the local catalog. Check the matched projects before running tasks. Importing never runs a step.

### Workflow graphs

Open **Workflow → Graph**. The example tests the current worktree and one sibling when available. Review the target branches and project commands before clicking **Run graph**. Separate tasks that write to the same files by dependencies or use distinct worktrees.

- Add an independent **Parallel** task or a **Next** task linked to the selected node's success. A graph supports 16 nodes with up to four tasks running concurrently.
- Select a destination and set each incoming link to **Pass**, **Fail** (including timeout), **Either** or **—** (unlink). All predecessors settle before evaluating all or any of the conditions. Skipped nodes match no condition.
- Connect tasks with **Either** to **All passed?**, then connect separate downstream tasks to its pass and fail outputs. **Finish** marks a reached path. Click a task to inspect timings and output.
- **Stop scheduling** drains active commands and prevents further launches. Workspaces store the graph and resolve task names locally. Import never runs the graph. Use **Step by step** for manual actions, agent launch and comparison.

## Tools

| Task | Where to start |
| --- | --- |
| Find a file or search across files | Ctrl+P or Ctrl+Shift+F |
| Run a project command | **Tasks** or Ctrl+K. Reads `manta.json`, `package.json`, `Cargo.toml` and Makefiles. |
| Run a second agent | **Terminal** supports independent tabs and split panes. AGY, Codex, Claude Code and OpenCode each run from their own tab and require their own CLIs and accounts. |
| Review and share changes | **Changes** provides staging, commits, pull and push, and a *vs base* view that keeps an agent's commits reviewable. Creating a pull request requires authenticated GitHub CLI (`gh`). |
| Compare several agents | **Fan out** (sidebar, next to **+**) sends one prompt to several agents, each in its own worktree. **Compare** shows their results side by side so you can merge the best one and discard the rest. |
| Merge a finished task | **Merge** in **Changes** merges the worktree branch into its base (merge commit or squash). Conflicts abort the merge and can be handed to the agent. Optionally removes the worktree and branch. |
| Keep track of parallel agents | The sidebar shows which worktrees are *working*, *need you*, *failed* or *done*, with desktop notifications. |
| Preview an app | **Preview** opens a running HTTP or HTTPS service. |

### Model routing and traces

New chat sessions default to Manta native. The engine picker also offers Claude Code, Codex, Antigravity and OpenCode directly, using each tool's own CLI and sign-in. With a configured [Remora](https://github.com/givememonkblanc/remora) gateway, the IDE identifies itself to the CLI as `ide`. The CLI reads the product key from the local Remora configuration. Direct AGY sessions can write timing and usage records to an existing Reef outbox. Neither service is required to launch the desktop.

### Local control

The control CLI talks to the legacy Electron shell only; the native shell does not expose it yet. With that shell open, run these from the repository root. Run `bun run legacy:electron:ctl` for the complete command list. The Windows source installer also provides the `manta-ctl` launcher.

```sh
bun run legacy:electron:ctl worktrees
bun run legacy:electron:ctl terminals
bun run legacy:electron:ctl tasks .
```

## Docs

[Architecture](docs/ARCHITECTURE.md) · [Roadmap](docs/ROADMAP.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Windows notes](docs/windows.md)

## Development

```sh
bun run start
bun run check
bun audit
```

`check` runs TypeScript, the Bun tests and the production build, including the frozen Electron main bundle so it keeps compiling. See [CONTRIBUTING.md](CONTRIBUTING.md) for platform checks and the source layout.

## Native Rust shell (default release engine — no Electron)

[`native/`](native/README.md) is a **~650 KB**, **zero-dependency** Rust desktop shell (`[dependencies]` is empty) that powers all `v0.2.0+` releases using the OS WebView instead of bundled Chromium: embedded Win32 WebView2 on Windows (with dark titlebar, DPI awareness, and Edge `--app` fallback) and `dlopen` GTK3 + WebKit2GTK on Linux, with direct `openpty` / ConPTY FFI and an authenticated loopback HTTP/SSE bridge.

| | Legacy Electron (`v0.1.0-preview.4`, frozen) | Native Rust shell (`v0.2.0-preview.2`, default) |
| --- | --- | --- |
| Windows installer (incl. bundled `manta.exe`) | **142 MB** | **7.6 MB** (**19× smaller**) |
| Windows portable ZIP (incl. bundled `manta.exe`) | **163 MB** | **6.7 MB** (**25× smaller**) |
| Linux x64 tarball (incl. bundled `manta`) | **126 MB** | **7.2 MB** (**17× smaller**) |
| macOS arm64 bundle (incl. bundled `manta`) | — | **6.5 MB** |
| Windows terminal | ConPTY via `node-pty` | Native `CreatePseudoConsole` ConPTY FFI |
| Worktrees, terminals, chat, diff review, fan-out, merge/undo | Yes | Yes |

`src/main/` (Electron) is frozen for maintenance fixes; all forward backend work and releases ship from [`native/`](native/README.md). See the [roadmap](docs/ROADMAP.md).

```sh
bun run build:renderer
cd native && cargo test && cargo build --release
./target/release/manta-desktop --dist ../dist/renderer
```

<details>
<summary>How the Manta projects fit together</summary>

- **[Manta CLI](https://github.com/givememonkblanc/manta)** — Scratch-built Rust coding agent with full-screen TUI, parallel DAG tools, ACP server, and `--verify` exit-code contract (bundled inside Manta IDE releases).
- **[Remora](https://github.com/givememonkblanc/remora)** — Local LLM gateway, OpenAI/Anthropic translator, cost router, and sliding-window rate-limit/moderation guard.
- **[Fin](https://github.com/givememonkblanc/fin)** — Local-first personal & operational agent with human-in-the-loop approval cards, audit log, and external execution.
- **[Manta Lab](https://github.com/givememonkblanc/manta-lab)** — Evaluation & telemetry suite (`Reef` traces/trajectory export, `Arena` multi-turn & red-team benchmarks, `Coral` dataset catalog, `Tide` automated flywheel CI).
- **Manta Train** (private) — PyTorch LoRA/QLoRA training, fail-closed data flywheel curation, and zero-regression GGUF promotion/rollback for `remora-serving`.

</details>

Licensed under [Apache-2.0](LICENSE). See [NOTICE](NOTICE).

---

<p align="center">
  <strong>Manta Ecosystem</strong>
  <br>
  <a href="https://github.com/givememonkblanc/manta">Manta CLI</a> ·
  <strong>Manta IDE</strong> ·
  <a href="https://github.com/givememonkblanc/remora">Remora</a> ·
  <a href="https://github.com/givememonkblanc/fin">Fin</a> ·
  <a href="https://github.com/givememonkblanc/manta-lab">Manta Lab</a> ·
  Manta Train (private)
</p>

In Basic mode on hosts without session support, open **Tools → Pado · Orders and approvals**. The side rail reappears when a request needs attention.

### CLI compatibility

Windows, Linux and macOS releases build Manta and Pado from the same commit in
[manta-cli.lock.json](manta-cli.lock.json). Desktop and CLI versions advance independently.
Run `python scripts/cli_lock.py` to print the pinned commit. Build it with
`cargo build --locked --release -p manta-cli --bins` in the CLI checkout.
To upgrade, test the pair with `python <cli>/scripts/check_ide.py <desktop-binary> <cli-binary>`
and run `python scripts/cli_lock.py --update --source <cli> --cli <cli-binary>` from the IDE checkout.
Review the lock diff and pass CI before releasing. A CLI push does not replace installed binaries.

The **Check for a new Manta CLI** workflow runs every six hours and on manual dispatch from main.
It checks the stable release metadata against the tag commit, builds the candidate, runs the desktop
integration suite, then proposes a lock-only PR in a separate job. Enable GitHub Actions to create
pull requests in the IDE repository. An older release never replaces a newer pin.
Only a reviewed lock reaches main. Publish the matching CLI tag before creating the IDE tag.
The IDE release workflow checks that exact CLI release and includes the lock in SHA256SUMS.txt.
Manual builds can test an unpublished pair. Stable IDE releases remain drafts until published.

Run the installed desktop executable with `--check-cli` for an offline check. It validates
the bundled lock, both versions, protocol and capabilities. The IDE repeats this check on launch.
Windows Setup puts the bundled directory first on the user PATH. Linux links the pair into
`~/.local/bin` and keeps a backup of unrelated binaries. Portable archives do not edit PATH.
