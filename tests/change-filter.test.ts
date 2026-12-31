import { expect, test } from "bun:test";
import { filterChanges } from "../src/renderer/features/inspector/changes/filterChanges";

const files = [{ path: "src/Docs/Main.ts" }, { path: "test/main.ts" }, { path: "docs/메모.md" }];

test("path terms match in any order, ignoring case and Windows separators", () => {
  expect(filterChanges(files, " MAIN   src\\docs ")).toEqual([files[0]]);
  expect(filterChanges(files, "메모")).toEqual([files[2]]);
});
test("blank filters preserve source and matches retain original order", () => {
  expect(filterChanges(files, "  ")).toBe(files);
  expect(filterChanges(files, "main")).toEqual(files.slice(0, 2));
  expect(filterChanges(files, "*.ts")).toEqual([]);
  expect(files.length).toBe(3);
});
