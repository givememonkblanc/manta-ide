import { describe, expect, test } from "bun:test";

import { checkEnvironment } from "../src/main/environment";
import { environmentVerdict, type EnvironmentReport } from "../src/shared/environment";

describe("checkEnvironment", () => {
  test("counts only absolute resolutions as found", () => {
    const r = checkEnvironment((names) => (names[0] === "git" ? "/usr/bin/git" : names[0]));
    expect(r.tools.map((t) => [t.id, t.found, t.path])).toEqual([
      ["git", true, "/usr/bin/git"],
      ["manta", false, null],
      ["codex", false, null],
      ["agy", false, null],
      ["claude", false, null],
      ["opencode", false, null],
    ]);
    expect(r.tools.every((t) => t.install.length > 0)).toBe(true);
  });
});

describe("environmentVerdict", () => {
  const report = (found: string[]): EnvironmentReport => ({
    tools: (["git", "manta", "codex", "agy"] as const).map((id) => ({
      id,
      label: id,
      found: found.includes(id),
      path: null,
      install: "x",
    })),
  });
  test("flags missing git and missing agents separately", () => {
    expect(environmentVerdict(report(["git", "codex"]))).toEqual({ gitMissing: false, noAgent: false, needsAttention: false });
    expect(environmentVerdict(report(["git"]))).toMatchObject({ gitMissing: false, noAgent: true, needsAttention: true });
    expect(environmentVerdict(report(["codex"]))).toMatchObject({ gitMissing: true, noAgent: false, needsAttention: true });
  });
});
