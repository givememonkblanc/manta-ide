# Roadmap

Direction, not a promise. Priorities follow one loop: **create a task → run agents in parallel → review → merge or discard**.

## Done
- Git worktree per agent, terminals with split panes, chat, diff review with line comments
- Compare a branch against its base, merge (merge commit or squash) with safe abort on conflict, branch cleanup on removal
- **Fan out and compare**: one prompt to several agents in separate worktrees, side-by-side results, merge the best and discard the rest
- Per-worktree status (working / needs you / failed / done) with notifications
- Chat history persisted across restarts
- Undo merge (safe while the base branch has not moved)
- Per-attempt checks (tests/build) in the compare view
- First-run environment check (git and agent CLIs) and quiet-then-type prompt delivery for terminal agents
- Windows ConPTY and a ~600 KB zero-dependency native shell (experimental)

## Next
1. **Smarter fan-out.** Run the same agent several times, pass the prompt as a CLI argument where the agent supports it.
2. **Worktree templates.** Dependency install, `.env` copy and a free port per worktree.
3. **Native shell parity.** Windows WebView2 embedding, OS notifications, Mobile Remote, Hub and PlatformIO.
4. **Real "waiting for input" signal** from ACP permission requests instead of the silence heuristic.
5. **Session restore, the rest.** Layout, active worktree, terminal tabs and chat history already come back. Still missing: terminal scrollback (a restored tab is a fresh process), Chat/Terminal mode, and which tab was active per worktree.

## User-journey gaps we know about
- **Install:** verify the new Windows and macOS bundles on real machines; check installer signing (SmartScreen / Gatekeeper); more package channels (winget, Homebrew).
- **First task:** an agent adapter table (what each agent supports for initial prompt and status signals); validate full-screen TUIs in the native Windows shell.
- **Review:** show checks for a single worktree outside the compare view; remember the last result per commit.
- **Return visit:** clean up stale worktrees and merged branches in one go.
- **Contribute:** in-app "report a problem" with version and OS prefilled; a set of `good first issue`s.

## Later
- Test results next to the diff, tighter pull-request flow, first-class macOS support.

Have a use case that should change this order? Open a [Discussion](https://github.com/givememonkblanc/manta-ide/discussions).
