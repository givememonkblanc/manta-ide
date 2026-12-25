import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { runCheck, tailOutput } from "../src/main/check";
import { checkLabel, checkPassed, detectCheckCommand, formatDuration } from "../src/shared/check";

const posix = process.platform !== "win32";

describe.skipIf(!posix)("runCheck", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manta-check-"));

  test("reports exit code and output of both streams", async () => {
    const ok = await runCheck(dir, "echo hello; echo oops >&2");
    expect(ok.exitCode).toBe(0);
    expect(ok.output).toContain("hello");
    expect(ok.output).toContain("oops");
    expect(checkPassed(ok)).toBe(true);
    const bad = await runCheck(dir, "echo failing; exit 3");
    expect(bad.exitCode).toBe(3);
    expect(checkPassed(bad)).toBe(false);
    expect(checkLabel(bad)).toBe("Failed (exit 3)");
  });

  test("runs inside the worktree", async () => {
    const r = await runCheck(dir, "pwd");
    expect(fs.realpathSync(r.output.trim())).toBe(fs.realpathSync(dir));
  });

  test("timeout kills the whole tree quickly", async () => {
    const started = Date.now();
    const r = await runCheck(dir, "sleep 30 & sleep 30", 1000);
    expect(r.timedOut).toBe(true);
    expect(r.exitCode).toBeNull();
    expect(checkLabel(r)).toBe("Timed out");
    expect(Date.now() - started).toBeLessThan(10_000);
  });

  test("rejects an empty command and a missing directory", async () => {
    await expect(runCheck(dir, "  ")).rejects.toThrow("Empty");
    await expect(runCheck("/definitely/not/here", "true")).rejects.toThrow("does not exist");
  });
});

test("tailOutput keeps the end", () => {
  const t = tailOutput("a".repeat(100) + "END", 10);
  expect(t.endsWith("aaaaaaaEND")).toBe(true);
  expect(t.startsWith("… (earlier output cut)")).toBe(true);
  expect(tailOutput("short", 10)).toBe("short");
});

test("formatDuration", () => {
  expect(formatDuration(420)).toBe("420 ms");
  expect(formatDuration(4200)).toBe("4.2 s");
  expect(formatDuration(135_000)).toBe("2 min 15 s");
});

describe("detectCheckCommand", () => {
  const files = (m: Record<string, string>) => async (p: string) => m[p] ?? null;
  test("package.json with a real test script, honoring the lockfile", async () => {
    const pkg = JSON.stringify({ scripts: { test: "vitest" } });
    expect(await detectCheckCommand(files({ "package.json": pkg }))).toBe("npm test");
    expect(await detectCheckCommand(files({ "package.json": pkg, "bun.lock": "" }))).toBe("bun test");
    expect(await detectCheckCommand(files({ "package.json": pkg, "pnpm-lock.yaml": "" }))).toBe("pnpm test");
    expect(await detectCheckCommand(files({ "package.json": pkg, "yarn.lock": "" }))).toBe("yarn test");
  });
  test("ignores the npm-init placeholder and falls through", async () => {
    const placeholder = JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } });
    expect(await detectCheckCommand(files({ "package.json": placeholder }))).toBeNull();
    expect(await detectCheckCommand(files({ "package.json": placeholder, "Cargo.toml": "" }))).toBe("cargo test");
  });
  test("other ecosystems, broken package.json, nothing", async () => {
    expect(await detectCheckCommand(files({ "Cargo.toml": "" }))).toBe("cargo test");
    expect(await detectCheckCommand(files({ "go.mod": "" }))).toBe("go test ./...");
    expect(await detectCheckCommand(files({ "pyproject.toml": "" }))).toBe("pytest");
    expect(await detectCheckCommand(files({ "package.json": "{not json" }))).toBeNull();
    expect(await detectCheckCommand(files({}))).toBeNull();
  });
});
