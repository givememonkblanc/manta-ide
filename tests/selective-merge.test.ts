import { expect, test } from "bun:test";
import { applySelection, combine, compareText, readable } from "../src/shared/selectiveMerge";

const file = (content: string) => ({ content, truncated: false });
test("adjacent changes can be picked independently without removing local work", () => {
  const target = "sky\nsea\nsand\nkeep\nlocal\n";
  const r = compareText(target, "night\ntide\nbeach\nkeep\n")!;
  expect(combine(r, new Set())).toBe(target);
  expect(combine(r, new Set([0, 2]))).toBe("night\nsea\nbeach\nkeep\nlocal\n");
});
test("insertions and deletions keep target BOM and CRLF", () => {
  const r = compareText("\uFEFFa\r\nb\r\nc\r\n", "start\na\nc\n")!;
  expect(combine(r, new Set([0, 1]))).toBe("\uFEFFstart\r\na\r\nc\r\n");
});
test("distant edits in a large file stay independent", () => {
  const rows = Array.from({ length: 4000 }, (_, i) => "const key" + i + " = 'sample text';\n");
  const start = rows.join("");
  rows[8] = "// ignore\n";
  rows[1775] = "selected\n";
  const r = compareText(start, rows.join(""))!;
  expect(r.edits.length).toBe(2);
  expect(combine(r, new Set([1]))).toBe(start.replace("const key1775 = 'sample text';", "selected"));
});
test("empty, repeated lines and missing final newline round-trip", () => {
  for (const a of ["", "a", "a\na\n", "x\na\nb\n", "한글\n"]) {
    for (const b of ["", "a", "a\nb", "z\na\nz\n", "x\na\n"]) {
      const r = compareText(a, b)!;
      expect(combine(r, new Set(r.edits.keys()))).toBe(b);
    }
  }
});
test("reject lossy and truncated reads", () => {
  for (const s of ["a\0b", "[Binary file: 100 bytes]", "\uFFFD"]) {
    expect(readable(file(s))).toBe(false);
  }
  expect(readable({ content: "x", truncated: true })).toBe(false);
});
test("neither a stale source nor a stale destination can be applied", async () => {
  const r = compareText("old", "new")!;
  const writes: string[] = [];
  const save = async (s: string) => { writes.push(s); };
  for (const pair of [["old", "changed"], ["changed", "new"], ["old", "new"]]) {
    await applySelection(r, new Set([0]), async () => pair.map(file), save);
  }
  expect(writes).toEqual(["new"]);
});

test("mixed line endings stay intact on existing and replaced lines", () => {
  const r = compareText("A\nB\r\nC\nlocal\r\n", "AA\nBB\nC\n")!;
  expect(combine(r, new Set([0, 1]))).toBe("AA\nBB\r\nC\nlocal\r\n");
});
