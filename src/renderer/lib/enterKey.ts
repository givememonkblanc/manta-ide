/**
 * What Enter should do in the chat box, given the IME state.
 *
 * While a Korean syllable is still being composed, the browser reports the Enter key-down as
 * `key: "Process"` / `keyCode: 229` (or as Enter with `isComposing: true`) and commits the
 * syllable itself. Checking only `key === "Enter"` either misses that key press entirely — the
 * message never sends — or sends before the last syllable is committed. Korean users expect one
 * Enter to commit and send. Japanese and Chinese IMEs use Enter to confirm a conversion
 * candidate, so there it must only confirm.
 */
export type EnterAction = "send" | "send-after-composition" | "confirm-composition" | "none";

export interface EnterKeyInfo {
  key: string;
  code?: string;
  keyCode?: number;
  shiftKey: boolean;
  isComposing: boolean;
  /** Text of the composition in progress (from `compositionupdate`), if any. */
  compositionText: string;
}

const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uA960-\uA97F\uAC00-\uD7AF\uD7B0-\uD7FF]/;

export function isHangul(text: string): boolean {
  return HANGUL.test(text);
}

export function enterAction(e: EnterKeyInfo): EnterAction {
  const composing = e.isComposing || e.keyCode === 229 || e.key === "Process";
  const isEnter =
    e.key === "Enter" || (composing && (e.code === "Enter" || e.code === "NumpadEnter"));
  if (!isEnter || e.shiftKey) return "none";
  if (!composing) return "send";
  return isHangul(e.compositionText) ? "send-after-composition" : "confirm-composition";
}
