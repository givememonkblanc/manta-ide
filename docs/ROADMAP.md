# Roadmap

Direction, not a promise. Priorities follow one loop: **create a task → run agents in parallel → review → merge or discard**.

## Done
- Git worktree per agent, terminals with split panes, chat, diff review with line comments
- Compare a branch against its base, merge (merge commit or squash) with safe abort on conflict, branch cleanup on removal
- **Fan out and compare**: one prompt to several agents in separate worktrees, side-by-side results, merge the best and discard the rest
- Per-worktree status (working / needs you / failed / done) with notifications
- Windows ConPTY and a ~600 KB zero-dependency native shell (experimental)

## Next
1. **Smarter fan-out.** Run the same agent several times, send each terminal agent its prompt reliably instead of typing it after a delay, and show test results per attempt.
2. **Worktree templates.** Dependency install, `.env` copy and a free port per worktree.
3. **Native shell parity.** Windows WebView2 embedding, OS notifications, Mobile Remote, Hub and PlatformIO.
4. **Real "waiting for input" signal** from ACP permission requests instead of the silence heuristic.
5. **Session restore** across app restarts.

## Later
- Test results next to the diff, tighter pull-request flow, first-class macOS support.

Have a use case that should change this order? Open a [Discussion](https://github.com/givememonkblanc/manta-ide/discussions).
