# Pado Ask for Raycast

This optional local extension passes one text request to Raycast AI using your own Raycast account. It requires Raycast with extension support and access to Raycast AI. No gateway or third-party API key is configured. The request can contain previous Pado turns. It does not give Raycast workspace access.

1. Install dependencies in this directory with `npm install`. Import the extension in Raycast and use `npm run dev` for local development.
2. In Raycast, select the Ask command for Pado and copy its deep link. Set `PADO_RAYCAST_DEEPLINK` in the environment from which you launch Manta or Pado. The URL must be of the form `raycast://extensions/<author>/pado/ask`.
3. In a trusted Git worktree run `pado control start outline --engine raycast "Draft a checklist"`. Approve the Raycast prompt. To send the result to a coding agent run `pado control switch outline --engine codex --write "Implement the first item"`.

Pado passes only a request UUID in the link. It waits up to three minutes for a reply in a per-request directory under `~/.pado/raycast` and removes the mailbox on return. A hard crash can leave a temporary directory behind. Stopping the wait cannot retract a request Raycast has already sent.

Run `npm run build -- -e dist -o build --exit-on-error -I` and then `node --test check.cjs` for an offline test of the compiled extension. The Raycast build script checks for an extensionless node_modules/.bin/tsc, which some Windows package managers omit.
