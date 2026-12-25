import { describe, expect, test } from "bun:test";

import {
  collectFanoutGroups,
  fanoutBranch,
  parseFanoutBranch,
  slugify,
  uniqueGroupName,
} from "../src/shared/fanout";
import type { RepoState, WorktreeInfo } from "../src/shared/types";

const wt = (branch: string, isMain = false): WorktreeInfo => ({
  path: `/w/${branch.replace(/\//g, "-")}`,
  branch,
  head: "abc1234",
  isMain,
  dirtyCount: 0,
});

describe("fan-out naming", () => {
  test("slugify is ASCII-only, bounded and never empty", () => {
    expect(slugify("Fix the Login bug!")).toBe("fix-the-login-bug");
    expect(slugify("  --Hello__World--  ")).toBe("hello-world");
    expect(slugify("로그인 버그 수정")).toBe("task");
    expect(slugify("")).toBe("task");
    expect(slugify("a".repeat(100)).length).toBe(28);
    expect(slugify("word ".repeat(10), 10).endsWith("-")).toBe(false);
  });

  test("branch names round-trip and reject non fan-out branches", () => {
    const b = fanoutBranch("fix-login", "chat-manta-native");
    expect(b).toBe("fanout/fix-login/chat-manta-native");
    expect(parseFanoutBranch(b)).toEqual({ group: "fix-login", agentId: "chat-manta-native" });
    for (const bad of ["main", "feat/x", "fanout/x", "fanout//a", "fanout/a/b/c", "fanout/"]) {
      expect(parseFanoutBranch(bad)).toBeNull();
    }
  });

  test("uniqueGroupName avoids existing groups", () => {
    const existing = ["main", "fanout/fix/codex", "fanout/fix-2/agy", "feat/fix-3"];
    expect(uniqueGroupName("other", existing)).toBe("other");
    expect(uniqueGroupName("fix", existing)).toBe("fix-3");
    expect(uniqueGroupName("fix", [])).toBe("fix");
  });
});

describe("collectFanoutGroups", () => {
  test("groups worktrees per repository and ignores ordinary branches", () => {
    const repos: RepoState[] = [
      {
        path: "/r1",
        name: "r1",
        isGit: true,
        worktrees: [
          wt("main", true),
          wt("fanout/a/codex"),
          wt("fanout/a/agy"),
          wt("fanout/b/codex"),
          wt("feat/unrelated"),
        ],
      },
      { path: "/r2", name: "r2", isGit: true, worktrees: [wt("fanout/a/codex")] },
    ];
    const groups = collectFanoutGroups(repos);
    expect(groups.map((g) => `${g.repoPath}:${g.group}:${g.members.map((m) => m.agentId).join(",")}`)).toEqual([
      "/r1:a:codex,agy",
      "/r1:b:codex",
      "/r2:a:codex",
    ]);
  });
});
