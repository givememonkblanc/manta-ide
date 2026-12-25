import { describe, expect, test } from "bun:test";

import {
  deriveWorktreeStatus,
  type StatusInput,
  type StatusSession,
} from "../src/shared/worktreeStatus";

const NOW = 1_000_000;
const none = new Set<string>();

function status(sessions: StatusSession[], extra: Partial<StatusInput> = {}) {
  return deriveWorktreeStatus({
    sessions,
    chatBusy: false,
    chatReplyPending: false,
    acknowledgedExits: none,
    now: NOW,
    ...extra,
  });
}

const agent = (over: Partial<StatusSession> = {}): StatusSession => ({
  id: "a",
  agent: true,
  running: true,
  exitCode: null,
  lastOutputAt: NOW - 500,
  ...over,
});

describe("deriveWorktreeStatus", () => {
  test("idle with nothing running", () => {
    expect(status([])).toBe("idle");
  });

  test("a running agent that is producing output is working", () => {
    expect(status([agent()])).toBe("working");
  });

  test("a running agent silent past the idle threshold is waiting for you", () => {
    expect(status([agent({ lastOutputAt: NOW - 8000 })])).toBe("waiting");
    expect(status([agent({ lastOutputAt: NOW - 7999 })])).toBe("working");
    expect(status([agent({ lastOutputAt: NOW - 3000 })], { idleMs: 2000 })).toBe("waiting");
  });

  test("a plain shell never counts as working or waiting", () => {
    expect(status([agent({ agent: false, lastOutputAt: NOW - 60_000 })])).toBe("idle");
  });

  test("chat busy is working; a finished unseen reply is waiting", () => {
    expect(status([], { chatBusy: true })).toBe("working");
    expect(status([], { chatReplyPending: true })).toBe("waiting");
    expect(status([], { chatBusy: true, chatReplyPending: true })).toBe("waiting");
  });

  test("exited sessions report done or failed until acknowledged", () => {
    const ok = agent({ id: "ok", running: false, exitCode: 0 });
    const bad = agent({ id: "bad", running: false, exitCode: 2 });
    expect(status([ok])).toBe("done");
    expect(status([bad])).toBe("failed");
    expect(status([ok, bad])).toBe("failed");
    expect(status([ok], { acknowledgedExits: new Set(["ok"]) })).toBe("idle");
    expect(status([bad], { acknowledgedExits: new Set(["bad"]) })).toBe("idle");
    // A signal-killed session has no exit code: treated as done, not failed.
    expect(status([agent({ running: false, exitCode: null })])).toBe("done");
  });

  test("priority is failed > waiting > working > done", () => {
    const working = agent({ id: "w" });
    const waiting = agent({ id: "q", lastOutputAt: NOW - 20_000 });
    const done = agent({ id: "d", running: false, exitCode: 0 });
    const failed = agent({ id: "f", running: false, exitCode: 1 });
    expect(status([working, done])).toBe("working");
    expect(status([working, waiting, done])).toBe("waiting");
    expect(status([working, waiting, done, failed])).toBe("failed");
  });
});
