import { describe, expect, test } from "bun:test";

import {
  buildContextBlock,
  buildRecordPrompt,
  newThoughtId,
  parseAgentDraft,
  parseThought,
  serializeThought,
  sortThoughts,
  supersededBy,
  thoughtFileName,
  type ThoughtRecord,
} from "../src/shared/thoughts";

const first: ThoughtRecord = {
  id: "20261229-010203-00aa",
  title: "A/S 접수 최소판",
  createdAt: "2026-12-29T01:02:03.000Z",
  engine: "codex",
  mode: "build",
  branch: "as-mvp",
  commits: ["1f95e28", "a1b2c3d"],
  intent: ["접수·배정·이력만 있는 최소판을 만든다"],
  decisions: ["저장소는 SQLite 하나만 쓴다", "상태 흐름은 접수 → 배정 → 완료"],
  reversed: [],
  result: ["app.py와 테스트 12개"],
  open: ["장비 등록 화면"],
};

const second: ThoughtRecord = {
  ...first,
  id: "20261229-050000-00bb",
  title: "보증 판정 추가",
  engine: "claude",
  commits: ["9f0e1d2"],
  intent: ["보증 기간으로 유상/무상을 자동 판정한다"],
  decisions: ["상태 흐름은 접수 → 배정 → 방문완료 → 종결"],
  reversed: [{ what: "상태 흐름을 접수 → 배정 → 완료로 둔다", supersedes: first.id }, { what: "임의 비밀번호 출력" }],
  result: [],
  open: [],
};

describe("thought record files", () => {
  test("a record survives being written and read back", () => {
    expect(parseThought(serializeThought(second))).toEqual(second);
    expect(parseThought(serializeThought(first))).toEqual(first);
  });

  test("the file is readable Markdown with the reversal spelled out", () => {
    const text = serializeThought(second);
    expect(text).toContain("# 보증 판정 추가");
    expect(text).toContain("## Reversed");
    expect(text).toContain(`- 상태 흐름을 접수 → 배정 → 완료로 둔다 (supersedes ${first.id})`);
    expect(text).toContain("## Result\n\n- (none)");
  });

  test("hand-edited files are tolerated", () => {
    const edited = [
      "---",
      "id: 20261229-070000-00cc",
      "created: 2026-12-29T07:00:00.000Z",
      "engine: claude",
      "---",
      "# 손으로 고친 기록",
      "",
      "## Decisions",
      "* 별표 글머리도 받는다",
      "",
      "## 메모",
      "- 모르는 절은 무시한다",
      "",
    ].join("\r\n");
    const r = parseThought(edited);
    expect(r?.title).toBe("손으로 고친 기록");
    expect(r?.decisions).toEqual(["별표 글머리도 받는다"]);
    expect(r?.intent).toEqual([]);
    expect(r?.commits).toEqual([]);
    expect(parseThought("no front matter")).toBeNull();
    expect(parseThought("---\ntitle: x\n---\n# no id")).toBeNull();
  });

  test("multi-line text cannot break the file structure", () => {
    const r = { ...first, title: "줄바꿈\n## Decisions", decisions: ["첫 줄\n- 가짜 항목"] };
    const back = parseThought(serializeThought(r));
    expect(back?.title).toBe("줄바꿈 ## Decisions");
    expect(back?.decisions).toEqual(["첫 줄 - 가짜 항목"]);
  });

  test("ids sort by time and map to files inside the private documents folder", () => {
    const id = newThoughtId(new Date(Date.UTC(2026, 11, 29, 1, 2, 3)), () => 0.5);
    expect(id).toBe("20261229-010203-8000");
    // Relative to the project's private folder — never a path inside the worktree.
    expect(thoughtFileName(id)).toBe("thoughts/20261229-010203-8000.md");
    expect(thoughtFileName(id).startsWith(".manta")).toBe(false);
    expect(sortThoughts([second, first]).map((r) => r.id)).toEqual([first.id, second.id]);
  });

  test("later records mark what they reversed", () => {
    const map = supersededBy([first, second]);
    expect(map.get(first.id)).toEqual([second]);
    expect(map.has(second.id)).toBe(false);
  });
});

describe("asking the agent for a record", () => {
  test("the request lists earlier decisions with their ids", () => {
    const prompt = buildRecordPrompt([second, first]);
    expect(prompt).toContain(`id ${first.id} — A/S 접수 최소판`);
    expect(prompt).toContain("저장소는 SQLite 하나만 쓴다");
    expect(prompt.indexOf(first.id)).toBeLessThan(prompt.indexOf(second.id));
    expect(buildRecordPrompt([])).toContain("(none yet)");
  });

  test("a fenced JSON reply becomes a draft", () => {
    const reply = [
      "기록입니다.",
      "```json",
      JSON.stringify({
        title: "보증 판정 추가",
        intent: ["보증 기간으로 자동 판정"],
        decisions: ["상태 흐름을 넷으로"],
        reversed: [{ what: "셋으로 두던 흐름", supersedes: first.id }, "임의 비밀번호 출력", { what: "" }],
        result: [],
        open: "장비 등록 화면",
      }),
      "```",
    ].join("\n");
    expect(parseAgentDraft(reply)).toEqual({
      title: "보증 판정 추가",
      intent: ["보증 기간으로 자동 판정"],
      decisions: ["상태 흐름을 넷으로"],
      reversed: [{ what: "셋으로 두던 흐름", supersedes: first.id }, { what: "임의 비밀번호 출력" }],
      result: [],
      open: ["장비 등록 화면"],
    });
  });

  test("bare JSON is accepted and unusable replies are rejected", () => {
    expect(parseAgentDraft('Here: {"title":"t","decisions":["d"]} done')?.decisions).toEqual(["d"]);
    expect(parseAgentDraft("I could not do that.")).toBeNull();
    expect(parseAgentDraft("```json\n{ broken\n```")).toBeNull();
    expect(parseAgentDraft('```json\n{"unrelated": 1}\n```')).toBeNull();
    expect(parseAgentDraft('```json\n{"intent": [], "decisions": []}\n```')).toBeNull();
  });
});

describe("handing records to a new session", () => {
  test("the context lists records oldest first with reversals", () => {
    const block = buildContextBlock([second, first]);
    expect(block.indexOf("A/S 접수 최소판")).toBeLessThan(block.indexOf("보증 판정 추가"));
    expect(block).toContain("Later records override earlier ones");
    expect(block).toContain("Reversed:\n- 상태 흐름을 접수 → 배정 → 완료로 둔다");
    expect(block).toContain("commits 9f0e1d2");
    expect(block.trimEnd().endsWith("[End of thought records. My request follows.]")).toBe(true);
  });

  test("only the most recent records are sent, and nothing when there are none", () => {
    expect(buildContextBlock([first, second], 1)).not.toContain("A/S 접수 최소판");
    expect(buildContextBlock([])).toBe("");
  });
});
