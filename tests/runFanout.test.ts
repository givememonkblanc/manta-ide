import { describe, expect, test } from "bun:test";

import { runFanout, terminalPromptInput, type FanoutApi } from "../src/renderer/features/fanout/runFanout";
import type { FanoutAgent } from "../src/shared/fanout";

const chat: FanoutAgent = { id: "chat-manta-native", label: "Chat", kind: "chat", target: "manta-native" };
const term: FanoutAgent = { id: "codex", label: "Codex", kind: "terminal", target: "codex" };

function fakeApi(failOn?: string) {
  const calls: string[] = [];
  const api = {
    createWorktree: async (p: { branchName: string; baseRef?: string }) => {
      calls.push(`create ${p.branchName} from ${p.baseRef}`);
      if (failOn && p.branchName.endsWith(failOn)) throw new Error("branch exists");
      return { repos: [], createdPath: `/w/${p.branchName.replace(/\//g, "-")}` };
    },
    chatCreate: async (wt: string, backend?: string, mode?: string, source?:string) => {
      calls.push(`chatCreate ${wt} ${backend} ${mode}`+(source?" "+source:""));
      return { id: "thread-1" };
    },
    chatSend: async (id: string, text: string) => {
      calls.push(`chatSend ${id} ${text}`);
      return {};
    },
    spawnTerminal: async (wt: string, preset: string) => {
      calls.push(`spawn ${wt} ${preset}`);
      return { id: "sess-1" };
    },
    writeTerminal: (id: string, data: string) => {
      calls.push(`write ${id} ${JSON.stringify(data)}`);
    },
  } as unknown as FanoutApi;
  return { api, calls };
}

describe("runFanout", () => {
  test("only the team thread receives a selected CLI task, outside the user prompt",async()=>{
    const {api,calls}=fakeApi();
    await runFanout(api,{repoPath:"/r",baseRef:"main",group:"g",prompt:"Continue",padoSource:"chosen",
      agents:[{id:"team",kind:"chat",label:"Team",target:"team"},chat]});
    expect(calls.filter(x=>x.includes("chosen"))).toEqual(["chatCreate /w/fanout-g-team team build chosen"]);
    expect(calls.filter(x=>x==="chatSend thread-1 Continue")).toHaveLength(2);
  });
  test("creates a worktree per agent from the same base and sends the prompt to each", async () => {
    const { api, calls } = fakeApi();
    const scheduled: Array<() => void> = [];
    const progress: number[] = [];
    const out = await runFanout(
      api,
      { repoPath: "/r", baseRef: "main", group: "fix", prompt: "Fix it", agents: [chat, term] },
      { schedule: (fn) => scheduled.push(fn), onProgress: (d) => progress.push(d) },
    );
    expect(out.map((o) => o.worktreePath)).toEqual(["/w/fanout-fix-chat-manta-native", "/w/fanout-fix-codex"]);
    expect(out.every((o) => !o.error)).toBe(true);
    expect(calls).toEqual([
      "create fanout/fix/chat-manta-native from main",
      "chatCreate /w/fanout-fix-chat-manta-native manta-native build",
      "chatSend thread-1 Fix it",
      "create fanout/fix/codex from main",
      "spawn /w/fanout-fix-codex codex",
    ]);
    // The terminal prompt is typed later, once the TUI had time to start.
    expect(scheduled.length).toBe(1);
    scheduled[0]();
    expect(calls.at(-1)).toBe('write sess-1 "Fix it\\r"');
    expect(progress).toEqual([1, 2]);
  });

  test("roles stay with their assigned agent and terminal text cannot break out of a paste",async()=>{
    const {api,calls}=fakeApi();
    await runFanout(api,{repoPath:"/r",baseRef:"main",group:"g",prompt:"shared goal",agents:[chat,term],
      brief:"keep API",assignments:{[chat.id]:"UI",codex:"Tests"}},{schedule:fn=>fn()});
    expect(calls).toContain("chatSend thread-1 UI\n\nshared goal");
    expect(calls.at(-1)).toContain("Tests");
    expect(calls.at(-1)).toContain("keep API");
    expect(calls.at(-1)).not.toContain("UI");
    expect(terminalPromptInput("a\x1b[201~\rb")).toBe("\x1b[200~a[201~\nb\x1b[201~\r");
  });

  test("one failing agent does not stop the others", async () => {
    const { api, calls } = fakeApi("chat-manta-native");
    const out = await runFanout(
      api,
      { repoPath: "/r", baseRef: "HEAD", group: "g", prompt: "p", agents: [chat, term] },
      { schedule: () => {} },
    );
    expect(out[0].error).toBe("branch exists");
    expect(out[0].worktreePath).toBeUndefined();
    expect(out[1].error).toBeUndefined();
    expect(calls).toContain("spawn /w/fanout-g-codex codex");
  });

  test("an agent that fails to start keeps its worktree path for cleanup", async () => {
    const { api } = fakeApi();
    (api as unknown as { spawnTerminal: () => Promise<never> }).spawnTerminal = async () => {
      throw new Error("codex not found");
    };
    const out = await runFanout(
      api,
      { repoPath: "/r", baseRef: "main", group: "g", prompt: "p", agents: [term] },
      { schedule: () => {} },
    );
    expect(out[0]).toMatchObject({ worktreePath: "/w/fanout-g-codex", error: "codex not found" });
  });

  test("multi-line prompts are bracketed-pasted so newlines do not submit early", () => {
    expect(terminalPromptInput("  one line  ")).toBe("one line\r");
    expect(terminalPromptInput("a\nb")).toBe("\x1b[200~a\nb\x1b[201~\r");
  });
});

describe("sendWhenReady", () => {
  function harness() {
    const writes: string[] = [];
    let listener: ((ev: { sessionId: string; seq: number; data: string }) => void) | undefined;
    let unsubscribed = 0;
    let buffer = "";
    const pending = new Map<number, { fn: () => void; at: number }>();
    let now = 0;
    let nextId = 1;
    const timers = {
      set: (fn: () => void, ms: number) => {
        const id = nextId++;
        pending.set(id, { fn, at: now + ms });
        return id;
      },
      clear: (h: unknown) => void pending.delete(h as number),
    };
    const advance = (ms: number) => {
      const end = now + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
    };
    const api = {
      writeTerminal: (_id: string, d: string) => void writes.push(d),
      onTerminalData: (cb: typeof listener) => {
        listener = cb;
        return () => void unsubscribed++;
      },
      getTerminalBuffer: async () => ({ buffer, lastSeq: 0 }),
    } as unknown as FanoutApi;
    const emit = (sessionId = "s1") => listener?.({ sessionId, seq: 1, data: "x" });
    return { api, writes, timers, advance, emit, setBuffer: (b: string) => (buffer = b), unsub: () => unsubscribed };
  }

  test("waits for output to go quiet, and keeps waiting while the agent is still printing", async () => {
    const h = harness();
    const { sendWhenReady } = await import("../src/renderer/features/fanout/runFanout");
    sendWhenReady(h.api, "s1", "hi\r", { quietMs: 500, maxWaitMs: 10000, timers: h.timers });
    h.advance(2000);
    expect(h.writes).toEqual([]); // nothing drawn yet: a silent start is not "ready"
    h.emit();
    h.advance(400);
    h.emit("other"); // a different session does not count
    h.advance(100);
    expect(h.writes).toEqual(["hi\r"]);
    expect(h.unsub()).toBe(1);
    h.advance(20000);
    expect(h.writes).toHaveLength(1); // sent exactly once
  });

  test("still-printing output postpones the prompt", async () => {
    const h = harness();
    const { sendWhenReady } = await import("../src/renderer/features/fanout/runFanout");
    sendWhenReady(h.api, "s1", "go\r", { quietMs: 500, maxWaitMs: 10000, timers: h.timers });
    for (let i = 0; i < 5; i++) {
      h.emit();
      h.advance(300);
    }
    expect(h.writes).toEqual([]);
    h.advance(300);
    expect(h.writes).toEqual(["go\r"]);
  });

  test("types the prompt after the max wait even if the agent never prints", async () => {
    const h = harness();
    const { sendWhenReady } = await import("../src/renderer/features/fanout/runFanout");
    sendWhenReady(h.api, "s1", "go\r", { quietMs: 500, maxWaitMs: 3000, timers: h.timers });
    h.advance(2999);
    expect(h.writes).toEqual([]);
    h.advance(2);
    expect(h.writes).toEqual(["go\r"]);
  });

  test("counts output printed before subscribing", async () => {
    const h = harness();
    h.setBuffer("welcome");
    const { sendWhenReady } = await import("../src/renderer/features/fanout/runFanout");
    sendWhenReady(h.api, "s1", "go\r", { quietMs: 500, maxWaitMs: 10000, timers: h.timers });
    await Promise.resolve();
    await Promise.resolve();
    h.advance(500);
    expect(h.writes).toEqual(["go\r"]);
  });
});
