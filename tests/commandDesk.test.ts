import { expect, test } from "bun:test";
import {
  question,
  assignments,
  allowed,
  routing,
  editsAllowed,
  rolesFor,
  locked,
  outcome,
  goalOf,
  divider,
  summary,
  type Copy,
  type Turn,
  type Lane,
} from "../src/renderer/features/command/flow";
import type { PadoWorker } from "../src/shared/api";

const worker = (engine: string): PadoWorker => ({
  engine,
  installed: true,
  requiresWrite: false,
  canWrite: true,
  verify: true,
  label: engine,
  transport: "native",
  pathVariable: "",
});
const c: Copy = {
  root: "a",
  base: "main",
  path: "b",
  start: "123",
  branch: "fanout/c/team",
  time: 1,
  label: "A",
  flow: {
    id: "x",
    updated: 1,
    plan: "codex",
    build: "pi",
    verify: "codex",
    stage: "verify",
    fixes: 0,
    auto: true,
  },
};
const plan: Turn = {
  engine: "codex",
  succeeded: true,
  number: 1,
  review: false,
  request: "work" + divider,
  reply: "plan",
};
const build: Turn = { ...plan, number: 2, request: "Continue", engine: "pi", reply: "built" };
const review: Turn = {
  ...plan,
  number: 3,
  review: true,
  request: "review",
  reply: JSON.stringify({ decision: "pass", evidence: ["tested"] }),
};
const history = [plan, build, review];

test("defaults require two compatible engines and avoid a write-only planner", () => {
  const only = worker("codex");
  expect(assignments([only]).auto).toBeFalse();
  const pair = assignments([only, worker("pi")]);
  expect(pair.auto).toBeTrue();
  expect(pair.build).not.toBe(pair.verify);
  expect(allowed({ ...only, requiresWrite: true }, "plan")).toBeFalse();
  expect(allowed({ ...only, verify: false }, "verify")).toBeFalse();
  expect(allowed({ ...only, installed: false }, "build")).toBeFalse();
});
test("reviewer never becomes the next builder by accident", () => {
  expect(routing("plan", "codex", [])).toBe("start");
  expect(routing("build", "pi", history)).toBe("resume");
  expect(routing("build", "codex", history)).toBe("switch");
  expect(() => routing("verify", "pi", history)).toThrow();
  expect(() => routing("verify", "codex", [])).toThrow();
  expect(routing("verify", "codex", history)).toBe("verify");
});
test("interrupted work preserves completed planning and only unlocks the active role while running", () => {
  const copy = { ...c, flow: { ...c.flow, stage: "build" as const, paused: true } };
  const roles = rolesFor(copy, { history: [plan, { ...build, succeeded: false }] });
  expect(roles.map((r) => r.state)).toEqual(["fin", "need", "wait"]);
  expect(outcome(roles)).toBe("need");
  const l: Lane = {
    key: "x",
    path: "b",
    root: "a",
    space: "space",
    title: "t",
    goal: "g",
    time: 1,
    copy,
    roles,
    activity: { running: true },
  };
  expect(locked(l, roles[2])).toBeTrue();
  expect(locked(l, roles[1])).toBeFalse();
  expect(outcome(rolesFor(copy, { history: [plan], running: true }))).toBe("run");
});
test("one clarification pauses the worker without also asking for a review", () => {
  const asking = { ...build, reply: "MANTA_QUESTION: 이메일을 넣을까요?" };
  const copy = { ...c, flow: { ...c.flow, stage: "build" as const, paused: true } };
  expect(question(asking)).toBe("이메일을 넣을까요?");
  expect(question({ ...asking, review: true })).toBeUndefined();
  expect(rolesFor(copy, { history: [plan, asking] }).map((r) => r.state)).toEqual(["fin", "need", "wait"]);
});
test("application requires a successful latest review, a check and an unchanged copy", () => {
  const passed = { ...c, flow: { ...c.flow, stamp: "123:xyz", checked: true } };
  expect(editsAllowed(passed, { history })).toBeTruthy();
  expect(outcome(rolesFor(passed, { history }))).toBe("fin");
  expect(editsAllowed(c, { history })).toBeFalsy();
  expect(editsAllowed(passed, { history, running: true })).toBeFalsy();
  expect(editsAllowed(passed, { history, problem: "stale" })).toBeFalsy();
  expect(editsAllowed(passed, { history: [...history, build] })).toBeFalsy();
  expect(editsAllowed(passed, { history: [{ ...review, succeeded: false }] })).toBeFalsy();
  expect(editsAllowed({ ...passed, applied: 3 }, { history })).toBeFalsy();
});
test("the original user goal stays visible without internal routing notes", () => {
  expect(goalOf(plan.request)).toBe("work");
  expect(goalOf("한 가지 목표\n\n[Manta · folder] copy" + divider)).toBe("한 가지 목표");
  expect(summary("## Summary\n* Done")).toBe("Summary Done");
});
