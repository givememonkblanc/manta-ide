import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { ChatManager } from "../src/main/chat/manager";
import type { ChatThread } from "../src/shared/types";

describe("chat history persistence", () => {
  const mkdir = () => fs.mkdtempSync(path.join(os.tmpdir(), "manta-chat-"));

  test("threads survive a restart, interrupted replies are closed off, restored flag is set", () => {
    const dir = mkdir();
    const wt = path.join(dir, "wt");
    fs.mkdirSync(wt);
    const file = path.join(dir, "chat.json");

    const first = new ChatManager(undefined, file);
    const t = first.create(wt, "manta-native", "plan");
    // Simulate a turn that was in flight: private state is written through the real save path.
    const live = (first as unknown as { threads: Map<string, ChatThread> }).threads.get(t.id)!;
    live.title = "Fix the bug";
    live.messages.push(
      { id: "m1", role: "user", content: "hi", createdAt: 1 },
      { id: "m2", role: "assistant", content: "half", createdAt: 2, streaming: true },
    );
    first.setMode(t.id, "build"); // triggers a save
    first.disposeAll(); // shutdown must keep history

    const second = new ChatManager(undefined, file);
    const [r] = second.list(wt);
    expect(r.title).toBe("Fix the bug");
    expect(r.mode).toBe("build");
    expect(r.restored).toBe(true);
    expect(r.busy).toBe(false);
    expect(r.messages[0].content).toBe("hi");
    expect(r.messages[1].streaming).toBe(false);
    expect(r.messages[1].content).toContain("Interrupted");
    expect(r.messages[1].error).toBeUndefined();

    // Deleting a thread removes it from disk as well.
    second.delete(t.id);
    expect(new ChatManager(undefined, file).list().length).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("drops threads whose worktree is gone and ignores a corrupt file", () => {
    const dir = mkdir();
    const wt = path.join(dir, "wt");
    fs.mkdirSync(wt);
    const file = path.join(dir, "chat.json");
    const a = new ChatManager(undefined, file);
    a.create(wt);
    fs.rmSync(wt, { recursive: true });
    expect(new ChatManager(undefined, file).list().length).toBe(0);
    fs.writeFileSync(file, "{ not json");
    expect(new ChatManager(undefined, file).list().length).toBe(0);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("keeps only the newest threads and drops oversized images", () => {
    const dir = mkdir();
    const wt = path.join(dir, "wt");
    fs.mkdirSync(wt);
    const file = path.join(dir, "chat.json");
    const m = new ChatManager(undefined, file);
    const map = (m as unknown as { threads: Map<string, ChatThread> }).threads;
    for (let i = 0; i < 60; i++) {
      map.set(`c${i}`, { id: `c${i}`, worktreePath: wt, title: `t${i}`, backend: "manta-native", mode: "build", busy: false, createdAt: i, messages: [] });
    }
    map.get("c59")!.messages.push({
      id: "m",
      role: "assistant",
      content: "x",
      createdAt: 1,
      images: [
        { id: "small", fileName: "s.png", dataUrl: "data:,a" },
        { id: "big", fileName: "b.png", dataUrl: "d".repeat(300_000) },
      ],
    });
    m.setMode("c59", "plan"); // triggers a save
    const reloaded = new ChatManager(undefined, file);
    expect(reloaded.list().length).toBe(50);
    expect(reloaded.get("c0")).toBeNull();
    expect(reloaded.get("c59")?.messages[0].images?.map((i) => i.id)).toEqual(["small"]);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
