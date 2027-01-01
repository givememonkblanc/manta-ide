# Team handoff and quota recovery

Use a saved Manta team thread in build mode. A Git project uses a team worktree. A plain folder uses Manta's isolated Git copy.

## Controls

- Send a normal goal to use the existing Codex and OpenCode task split.
- For one implementation assignment, start a new team thread with `/start claude <goal>`, `/start agy <goal>`, `/start codex <goal>` or `/start opencode <goal>`. The Antigravity alias `antigravity` also works.
- To change workers manually, stop the implementation or correction, wait for the interrupted state and review the edits. Send `/handoff agy`, `/handoff claude`, `/handoff codex` or `/handoff opencode` in the same thread. A normal clarification starts another planning turn and supersedes the interruption.
- To prefer a specific replacement during implementation or correction, set the Manta process environment variable `MANTA_TEAM_FALLBACK` to the worker name before launch. For example, `MANTA_TEAM_FALLBACK=agy` selects Antigravity if a worker runs out of quota. Without a preference, Claude Code and Codex try OpenCode first. OpenCode tries Codex.

The normal team includes Codex and OpenCode. Naming Claude Code or Antigravity in a start or handoff command, or setting it as the fallback, also enables that provider. Ensure the CLIs are installed, signed in and allowed to receive the workspace context. An automatic switch can send the task and project evidence to another enabled provider and consume its quota. This applies to team threads only.

## Pado control

The paired Manta CLI 0.3.9 and Pado provide `pado-control-v1`, `pado-harnesses-v1` and `pado-proof-v1`. Desktop asks Pado to choose a ready engine for each team stage. Desktop validates the proposed launch arguments against that stage's permissions and keeps ownership of the process for cancellation. Use the paired binaries on PATH when developing without the bundled app.

In **My work → Pado · Commands and handoff**, select one of 24 agents. Installed tools expose local help. Other entries show reference commands and a setup hint. Pado leaves sign-in and provider settings with each product. The current account, API key precedence, permissions and charges depend on that tool.

Choose a registered Git worktree and a new or saved Pado job. Select the same worker to resume or a different worker to hand off the goal, recent turns and access to the current files. Approving edits here applies to the original folder. An agent may modify it directly. Use the restricted review button with another supported agent to verify changes. [Raycast](../integrations/raycast/README.md) supports text only.

Foreground jobs are shared with the [Pado CLI](https://github.com/givememonkblanc/manta/blob/c5bd2d707ec5c32a99f4c80d33674be12ad8f540/docs/pado-control.md). Use Refresh to see CLI jobs and Stop to request cancellation. Auto team remains a separate flow using its four native transports and work copies. Use the Desktop stop button and `/handoff` in the same thread for those sessions.

## Continue a Pado task

In **My work → Auto team**, choose **Continue from CLI** in a Git project. Leave the request empty to use the selected task, or add a clarification. **New task** keeps Pado disconnected. Plain folders and individual agents keep their existing behavior.

Desktop uses the bundled Pado CLI to resolve the project, read its tasks and notes, and save a verification note. Pado 0.3.9 does not expose structured handover packets through its project API. Desktop reads that single matching JSON document under the CLI's private project directory. The picker offers a main handover, planned tasks and local open tasks reported clean with no unsubmitted commits. A task with a recorded submission requires that commit in the current checkout. Missing or incompatible CLI support leaves the regular team flow available.

Only choose a task you are comfortable sharing with enabled agents. The goal, acceptance criteria, restrictions and pending handover go to the team. Planning and implementation also receive prior work and up to three matching task-branch notes. The independent reviewer sees no prior result reports. If the selected record changes or disappears before another turn, start a new team thread with the current record. The original worktree remains available for inspection.

After verification, check **Team activity → Pado · Record**. The private note identifies the task, builder, base, snapshot and check. It does not contain the user prompt or test log. It records a verified copy only. Applying changes, closing the task and submitting to the main line remain separate decisions. Desktop never invokes Pado's `handover` or `finish` commands for this flow.

## Recovery

Manta records a job before starting its worker. A failed turn is eligible for automatic recovery only after the worker exits and reports an explicit provider quota or rate limit. The engine recognizes Claude Code and Codex JSON events, ACP errors and a specific OpenCode primary provider error log observed during automatic retries. That log format is version dependent. Tool output, ordinary assistant text, context length errors, authorization failures and user cancellation do not request a switch.

A limited provider drops out for the remainder of the turn. Planning and verification can switch independently. Resuming a worker preserves the goal, assignment, pending work and correction budget. Manta merges recent tool states by call ID and passes the last eight categories and statuses. The replacement inspects the actual changes. An unclassified failure leaves the task for manual inspection. With no reviewer available the result stays unverified.

For foreground jobs, `pado control evidence ID` shows local file fingerprints and handoff checks without forwarding builder reports. Use `pado control verify ID --engine pi --check node-test` to include a local test run on a trusted Node project. Auto team uses its own checks and records worktree fingerprints for each local attempt, including worker switches during the run. Reviewers can supply a single finding, an array or a structured object of nonempty text findings. Manta validates every entry and limits the combined text to 6,000 bytes.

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
