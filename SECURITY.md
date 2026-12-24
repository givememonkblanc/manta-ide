# Security and private data

Manta IDE runs tools with the desktop user's permissions. Only open trusted workspaces. Review setup commands, tasks and diffs before running them. Use a separate account or an isolated environment for untrusted code.

## Agents and services

- **BUILD** can approve tool requests automatically. The Codex backend runs with automatic approval in this mode. In **PLAN**, the IDE limits ACP approvals to read and search requests. Agent implementations can differ. PLAN is not an operating-system sandbox.
- Configured agents may send prompts, code and attachments to model providers. Check the provider, gateway and credentials before sending sensitive data. When configured, Reef can receive execution metadata. Direct AGY reporting uses the local Reef outbox.
- **Local control** binds to an ephemeral port on 127.0.0.1. Its bearer token allows workspace and terminal control. The IDE passes credentials to child sessions through their environment. Treat agents, terminal commands and their descendants as trusted software.
- **Mobile** is off at startup. When enabled it serves HTTP on all IPv4 interfaces, normally port 7800, with a fallback to a free port. The public page is a login shell. The connection URL contains the API token. Anyone with that token and network access can control sessions. Use a trusted private network, restrict other interfaces with firewall rules and stop the server after use. Restart the desktop to rotate its token. Do not expose the port to the internet.
- Only use trusted URLs in Preview and trusted Hub endpoints. Leave development URL overrides unset outside local development.

## Release integrity and code signing policy

- Official desktop release artifacts (`Manta-IDE-Setup-x64.exe`, portable ZIPs, and Linux archives) are built on GitHub-hosted Actions runners from tagged commits via `.github/workflows/release.yml` and published with `SHA256SUMS.txt`.
- **Privacy commitment**: Manta IDE does not transfer user information to external networked systems unless explicitly configured or requested by the user (such as a chosen model provider, Git remote, optional Hub endpoint, or Electron runtime download in the Quick launcher).
- **Installer transparency**: The Windows `.exe` installer installs per-user under `%LOCALAPPDATA%\Programs\Manta IDE` without administrator privileges and registers a standard uninstaller (`unins000.exe`) in Windows Installed Apps.
- **Signing status**: Current preview binaries are unsigned while open-source code signing (SignPath Foundation) is being set up. Verify downloaded archives against `SHA256SUMS.txt` before launching.
- **Team roles**: Repository maintainer (`givememonkblanc`, MFA enabled) acts as committer, reviewer, and release approver.

## Before sharing a report

Keep the user configuration directory private. It may contain a Hub token in `state.json` and local control credentials in `control.json`. The normal directory is `$XDG_CONFIG_HOME/manta-ide` or `~/.config/manta-ide` on Unix and `%APPDATA%\manta-ide` on Windows. Legacy installations may also have a `rustcode-ide` directory.

Remove tokens, private URLs, logs, screenshots containing account data and repository contents from public issues. For a suspected security problem, use private vulnerability reporting if available or contact the maintainer privately. Include the version, platform and a minimal sanitized example. Revoke any exposed credentials.
