import { expect, test } from "bun:test";
import { rankedPasses, verifySelection } from "../src/shared/verifiedSelection";
import { compareText } from "../src/shared/selectiveMerge";
import type { CheckResult } from "../src/shared/check";

function check(exitCode: number | null, durationMs = 3, timedOut = false): CheckResult {
  return { exitCode, durationMs, timedOut, output: "check log" };
}

test("rank successes by duration, ignoring failures, timeouts, stale paths and errors", () => {
  const done = (result: CheckResult) => ({ kind: "done" as const, result, finishedAt: 1 });
  expect(rankedPasses(["a", "b", "c", "d", "e", "f"], {
    a: done(check(0, 120)), b: done(check(1, 1)), c: done(check(0, 30)),
    d: done(check(0, 2, true)), e: { kind: "error", message: "failed" },
    f: { kind: "running", startedAt: 1 }, other: done(check(0, 1)),
  })).toEqual([{ path: "c", duration: 30 }, { path: "a", duration: 120 }]);
});

const before = "old\r\ncontext\r\nlocal edit\n";
const after = "new\r\ncontext\r\nlocal edit\n";
function fixture() {
  const source = "new\ncontext\n";
  const disk = { text: before, calls: 0 };
  const input = {
    review: compareText(before, source)!,
    selected: new Set([0]),
    readSource: async () => ({ content: source, truncated: false }),
    readTarget: async () => ({ content: disk.text, truncated: false }),
    write: async (text: string) => { disk.text = text; },
    run: async () => { disk.calls++; return check(disk.text === after ? 0 : 1); },
  };
  return { disk, input };
}

test("verify the selected content, leaving unselected edits untouched", async () => {
  const { disk, input } = fixture();
  expect((await verifySelection(input)).kind).toBe("passed");
  expect(disk).toEqual({ text: after, calls: 1 });
});
test("restore exact original on failure, timeout and launch failure", async () => {
  for (const run of [async () => check(1), async () => check(null, 1000, true),
    async () => { throw new Error("spawn failed"); }]) {
    const { disk, input } = fixture();
    expect((await verifySelection({ ...input, run })).kind).toBe("restored");
    expect(disk.text).toBe(before);
  }
});
test("never overwrite a concurrent edit or report its contents as verified", async () => {
  for (const code of [0, 1]) {
    const { disk, input } = fixture();
    const run = async () => { disk.text = "external"; return check(code); };
    expect((await verifySelection({ ...input, run })).kind).toBe("changed");
    expect(disk.text).toBe("external");
  }
});
test("stale previews and oversized outputs cannot start checks", async () => {
  const { disk, input } = fixture();
  disk.text = "user changes";
  expect((await verifySelection(input)).kind).toBe("stale");
  const review = compareText(before, "가".repeat(100000))!;
  expect((await verifySelection({ ...input, review })).kind).toBe("oversize");
  expect(disk).toEqual({ text: "user changes", calls: 0 });
});
test("a failed restore is reported separately", async () => {
  const { input } = fixture();
  const write = async (text: string) => {
    if (text === before) throw new Error("locked");
    await input.write(text);
  };
  const outcome = await verifySelection({ ...input, write, run: async () => check(1) });
  expect(outcome.kind).toBe("restoreError");
});
