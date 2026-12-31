import { expect, test } from "bun:test";
import { parsePack } from "../src/renderer/features/desk/preferences";
import { startChecks } from "../src/renderer/features/desk/schedule";

test("prompt packs keep unique text and ignore unknown fields", () => {
  expect(parsePack(JSON.stringify({ name: " Review ", prompts: ["검토", "검토"], script: "ignored" })))
    .toEqual({ name: "Review", prompts: ["검토"] });
});

test("prompt packs reject invalid and oversized inputs", () => {
  for (const prompts of [[], [1], [" "], ["x".repeat(2001)], Array(13).fill("x")])
    expect(() => parsePack(JSON.stringify({ name: "QA", prompts }))).toThrow();
  expect(() => parsePack(" ".repeat(32769))).toThrow("size");
});

test("checks run immediately, skip overlaps, resume and release the timer", async () => {
  let calls = 0;
  let tick: (() => void) | undefined;
  const stop = startChecks(async () => { calls++; }, 300000, (callback, ms) => {
    expect(ms).toBe(300000);
    tick = callback;
    return () => { tick = undefined; };
  });
  expect(calls).toBe(1);
  tick!();
  expect(calls).toBe(1);
  await Promise.resolve();
  tick!();
  expect(calls).toBe(2);
  stop();
  expect(tick).toBeUndefined();
});
