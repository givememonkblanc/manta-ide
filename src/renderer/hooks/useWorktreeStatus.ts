import { useEffect, useMemo, useRef, useState } from "react";

import type { ChatThread, RepoState, TerminalSessionInfo } from "../../shared/types";
import {
  deriveWorktreeStatus,
  type WorktreeStatus,
} from "../../shared/worktreeStatus";
import { currentStrings } from "../i18n";

interface Options {
  repos: RepoState[];
  sessions: TerminalSessionInfo[];
  threads: ChatThread[];
  activeWorktreePath: string | null;
  onFocusWorktree: (worktreePath: string) => void;
}

const TICK_MS = 2000;

/** Derives per-worktree status for the sidebar and raises OS notifications on transitions. */
export function useWorktreeStatus({
  repos,
  sessions,
  threads,
  activeWorktreePath,
  onFocusWorktree,
}: Options) {
  const lastOutputRef = useRef(new Map<string, number>());
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const [chatPending, setChatPending] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const prevBusyRef = useRef(new Map<string, boolean>());
  const prevStatusRef = useRef(new Map<string, WorktreeStatus>());
  const focusRef = useRef(onFocusWorktree);
  focusRef.current = onFocusWorktree;

  useEffect(
    () =>
      window.ide.onTerminalData(({ sessionId }) => {
        lastOutputRef.current.set(sessionId, Date.now());
      }),
    [],
  );

  // Looking at a worktree acknowledges its finished sessions and chat replies.
  useEffect(() => {
    if (!activeWorktreePath) return;
    const exited = sessions
      .filter((s) => s.worktreePath === activeWorktreePath && !s.running)
      .map((s) => s.id);
    if (exited.length > 0) {
      setAcked((prev) => (exited.every((id) => prev.has(id)) ? prev : new Set([...prev, ...exited])));
    }
    setChatPending((prev) => {
      if (!prev.has(activeWorktreePath)) return prev;
      const next = new Set(prev);
      next.delete(activeWorktreePath);
      return next;
    });
  }, [activeWorktreePath, sessions]);

  // A chat turn that finishes in a worktree you are not looking at is waiting for you.
  useEffect(() => {
    for (const t of threads) {
      const was = prevBusyRef.current.get(t.id);
      prevBusyRef.current.set(t.id, t.busy);
      if (was === true && !t.busy && t.worktreePath !== activeWorktreePath) {
        setChatPending((prev) => (prev.has(t.worktreePath) ? prev : new Set(prev).add(t.worktreePath)));
      }
    }
  }, [threads, activeWorktreePath]);

  const hasLiveAgent = sessions.some((s) => s.running && s.preset !== "shell");
  useEffect(() => {
    if (!hasLiveAgent) return;
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, [hasLiveAgent]);

  const statuses = useMemo(() => {
    const map = new Map<string, WorktreeStatus>();
    for (const repo of repos) {
      for (const wt of repo.worktrees) {
        map.set(
          wt.path,
          deriveWorktreeStatus({
            sessions: sessions
              .filter((s) => s.worktreePath === wt.path)
              .map((s) => ({
                id: s.id,
                agent: s.preset !== "shell",
                running: s.running,
                exitCode: s.exitCode,
                lastOutputAt: lastOutputRef.current.get(s.id) ?? s.createdAt,
              })),
            chatBusy: threads.some((t) => t.worktreePath === wt.path && t.busy),
            chatReplyPending: chatPending.has(wt.path),
            acknowledgedExits: acked,
            now,
          }),
        );
      }
    }
    return map;
  }, [repos, sessions, threads, chatPending, acked, now]);

  // Notify when a worktree starts needing attention. Session exits while the window is unfocused are
  // already announced by the main process, so failed/done here only cover "focused, other worktree".
  useEffect(() => {
    const prev = prevStatusRef.current;
    for (const [path, status] of statuses) {
      const before = prev.get(path);
      prev.set(path, status);
      if (before === undefined || before === status) continue;
      if (status !== "waiting" && status !== "failed" && status !== "done") continue;
      const isActive = path === activeWorktreePath;
      const focused = typeof document !== "undefined" && document.hasFocus();
      if (isActive && focused) continue;
      if (status !== "waiting" && !focused) continue;
      notify(path, status, repos, focusRef.current);
    }
  }, [statuses, activeWorktreePath, repos]);

  const counts = useMemo(() => {
    const c: Record<WorktreeStatus, number> = { failed: 0, waiting: 0, working: 0, done: 0, idle: 0 };
    for (const s of statuses.values()) c[s] += 1;
    return c;
  }, [statuses]);

  return { statuses, counts };
}

function notify(
  worktreePath: string,
  status: WorktreeStatus,
  repos: RepoState[],
  focus: (p: string) => void,
): void {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const wt = repos.flatMap((r) => r.worktrees).find((w) => w.path === worktreePath);
  const tr = currentStrings();
  try {
    const n = new Notification(`Manta IDE — ${wt?.branch ?? tr.notifyWorktreeFallback}`, {
      body:
        status === "waiting"
          ? tr.notifyWaiting
          : status === "failed"
            ? tr.notifyFailed
            : tr.notifyFinished(tr.statusLabel[status]),
    });
    n.onclick = () => {
      window.focus();
      focus(worktreePath);
    };
  } catch {
    // Notifications are best-effort.
  }
}
