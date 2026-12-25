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
    chatCreate: async (wt: string, backend?: string, mode?: string) => {
      calls.push(`chatCreate ${wt} ${backend} ${mode}`);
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
