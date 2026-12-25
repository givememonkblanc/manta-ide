/**
 * Per-worktree activity status shown in the sidebar and used for notifications.
 * Pure so it can be unit tested and shared by the Electron and native shells.
 */
export type WorktreeStatus = "failed" | "waiting" | "working" | "done" | "idle";

export interface StatusSession {
  id: string;
  /** Agent presets can be "waiting for you"; plain shells never are. */
  agent: boolean;
  running: boolean;
  exitCode: number | null;
  /** Epoch ms of the last output chunk seen in this app run (undefined = none yet). */
  lastOutputAt?: number;
}

export interface StatusInput {
  sessions: StatusSession[];
  /** A chat turn is currently streaming. */
  chatBusy: boolean;
  /** A chat turn finished and the user has not looked at this worktree since. */
  chatReplyPending: boolean;
  /** Exited sessions the user already saw (exit status is acknowledged, not shown again). */
  acknowledgedExits: ReadonlySet<string>;
  now: number;
  /** Silence after which a running agent counts as waiting for input. */
  idleMs?: number;
}

export const DEFAULT_IDLE_MS = 8000;

/**
 * Priority: failed > waiting > working > done > idle. Something that needs the user outranks
 * something that is merely busy, so the sidebar always surfaces the most actionable state.
 */
export function deriveWorktreeStatus(input: StatusInput): WorktreeStatus {
  const idleMs = input.idleMs ?? DEFAULT_IDLE_MS;
  let working = false;
  let waiting = input.chatReplyPending;
  let failed = false;
  let done = false;

  for (const s of input.sessions) {
    if (s.running) {
      if (!s.agent) continue;
      if (s.lastOutputAt !== undefined && input.now - s.lastOutputAt >= idleMs) waiting = true;
      else working = true;
    } else if (!input.acknowledgedExits.has(s.id)) {
      if (s.exitCode !== null && s.exitCode !== 0) failed = true;
      else done = true;
    }
  }
  if (input.chatBusy) working = true;

  if (failed) return "failed";
  if (waiting) return "waiting";
  if (working) return "working";
  if (done) return "done";
  return "idle";
}

export const STATUS_LABEL: Record<WorktreeStatus, string> = {
  failed: "failed",
  waiting: "needs you",
  working: "working",
  done: "done",
  idle: "",
};
