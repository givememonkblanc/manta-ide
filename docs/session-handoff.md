# Team handoff and quota recovery

Use a saved Manta team thread in build mode. A Git project uses a team worktree. A plain folder uses Manta's isolated Git copy.

## Controls

- Send a normal goal to use the existing Codex and OpenCode task split.
- For one implementation assignment, start a new team thread with `/start claude <goal>`, `/start agy <goal>`, `/start codex <goal>` or `/start opencode <goal>`. The Antigravity alias `antigravity` also works.
- To change workers manually, stop the implementation or correction, wait for the interrupted state and review the edits. Send `/handoff agy`, `/handoff claude`, `/handoff codex` or `/handoff opencode` in the same thread. A normal clarification starts another planning turn and supersedes the interruption.
- To prefer a specific replacement during implementation or correction, set the Manta process environment variable `MANTA_TEAM_FALLBACK` to the worker name before launch. For example, `MANTA_TEAM_FALLBACK=agy` selects Antigravity if a worker runs out of quota. Without a preference, Claude Code and Codex try OpenCode first. OpenCode tries Codex.

The normal team includes Codex and OpenCode. Naming Claude Code or Antigravity in a start or handoff command, or setting it as the fallback, also enables that provider. Ensure the CLIs are installed, signed in and allowed to receive the workspace context. An automatic switch can send the task and project evidence to another enabled provider and consume its quota. This applies to team threads only.

## Recovery

Manta records a job before starting its worker. A failed turn is eligible for automatic recovery only after the worker exits and reports an explicit provider quota or rate limit. The engine recognizes Claude Code and Codex JSON events, ACP errors and a specific OpenCode primary provider error log observed during automatic retries. That log format is version dependent. Tool output, ordinary assistant text, context length errors, authorization failures and user cancellation do not request a switch.

A limited provider drops out for the remainder of the turn. Planning and verification can switch independently. Resuming a worker preserves the goal, assignment, pending work and correction budget. Manta merges recent tool states by call ID and passes the last eight categories and statuses. The replacement inspects the actual changes. An unclassified failure leaves the task for manual inspection. With no reviewer available the result stays unverified.

Every verification uses a new session without the builder transcript. Manta prefers a different engine from the last builder. If only that engine remains, activity explicitly labels the fresh session as the same engine. Codex uses a read-only sandbox. Other reviewers get a temporary working directory with a bounded prompt containing file paths, diff, new text files, relevant Node test files and test evidence. Tool permissions are restricted and the original worktree is checked for edits. Insufficient evidence, unsupported files, a failed test, a changed working state or an invalid decision block approval.

## State and trust

The team-handoffs directory beside chat.json stores one pending job per thread. A lock serializes team turns on a canonical worktree within that store. After confirming interruption, the engine replaces the record by rename. Worker success or thread deletion removes the record. A host crash before sealing requires manual inspection.

Handoff rejects a wrong thread, same worker, unconfirmed exit, changed root, branch, HEAD or working state. The stale-state check uses Git status, tracked diff and untracked non-ignored files. Ignored files, external services and processes detached by tools are outside that check. Protect the chat directory. The journal can contain sensitive prompts, project context, a prior worker report or bounded test diagnostics. The engine does not read provider databases, credentials or private model state.

## Reproduction

Run `cargo test --manifest-path native/Cargo.toml` for offline coverage. The following opt-in tests use live accounts and can consume tokens. They require Git, Node.js and the relevant CLIs on PATH.

```sh
cargo test --manifest-path native/Cargo.toml codex_kill_opencode_takeover -- --ignored --nocapture --test-threads=1
cargo test --manifest-path native/Cargo.toml codex_kill_claude_takeover -- --ignored --nocapture --test-threads=1
python scripts/test-team-quota.py
python scripts/test-team-quota.py --antigravity
python scripts/test-team-quota.py --antigravity --review-quota
```

The kill tests interrupt the attached Codex child after tasks.js appears and before index.html exists. They reopen saved chat history, request takeover and compare files before and after verification.

The Python harness isolates Claude Code credentials and directs the actual CLI to a loopback fixture which requests one real write and then returns HTTP 429. The replacement and normal Codex verifier use real models. With both flags the harness simulates Codex quota and the OpenCode provider error that leaves its request open. Antigravity then reviews in a separate session. No personal Claude login or intentional account depletion is needed for that exercise.
