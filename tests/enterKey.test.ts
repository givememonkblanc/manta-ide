import { describe, expect, test } from "bun:test";

import { enterAction, isHangul } from "../src/renderer/lib/enterKey";

const base = { key: "Enter", code: "Enter", keyCode: 13, shiftKey: false, isComposing: false, compositionText: "" };

describe("enterAction", () => {
  test("plain Enter sends, Shift+Enter and other keys do not", () => {
    expect(enterAction(base)).toBe("send");
    expect(enterAction({ ...base, shiftKey: true })).toBe("none");
    expect(enterAction({ ...base, key: "a", code: "KeyA", keyCode: 65 })).toBe("none");
  });

  test("Enter while composing Hangul sends once the syllable is committed", () => {
    // Windows WebView2 / Chrome: the key-down is reported as an IME "Process" key.
    expect(enterAction({ ...base, key: "Process", keyCode: 229, isComposing: true, compositionText: "요" })).toBe(
      "send-after-composition",
    );
    // WebKit: Enter with isComposing set.
    expect(enterAction({ ...base, isComposing: true, compositionText: "녕" })).toBe("send-after-composition");
    // Shift+Enter still means a line break.
    expect(enterAction({ ...base, key: "Process", keyCode: 229, isComposing: true, shiftKey: true, compositionText: "요" })).toBe("none");
  });

  test("Enter that confirms a Japanese or Chinese conversion does not send", () => {
    expect(enterAction({ ...base, key: "Process", keyCode: 229, isComposing: true, compositionText: "にほんご" })).toBe(
      "confirm-composition",
    );
    expect(enterAction({ ...base, isComposing: true, compositionText: "zhong" })).toBe("confirm-composition");
  });

  test("an IME key-down that is not Enter is ignored", () => {
    expect(enterAction({ ...base, key: "Process", code: "KeyR", keyCode: 229, isComposing: true, compositionText: "ㄱ" })).toBe("none");
  });

  test("isHangul covers syllables and jamo", () => {
    expect(isHangul("안녕")).toBe(true);
    expect(isHangul("ㄱ")).toBe(true);
    expect(isHangul("abc 123")).toBe(false);
  });
});
