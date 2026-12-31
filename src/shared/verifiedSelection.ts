import { checkPassed, type CheckResult, type CheckState } from "./check";
import { applySelection, combine, readable, type Review } from "./selectiveMerge";

export function rankedPasses(paths: string[], checks: Record<string, CheckState>) {
  return paths.flatMap(path => {
    const state = checks[path];
    return state?.kind === "done" && checkPassed(state.result)
      ? [{ path, duration: state.result.durationMs }]
      : [];
  }).sort((a, b) => a.duration - b.duration);
}

type FileRead = () => Promise<{ content: string; truncated: boolean }>;
interface Verification {
  review: Review;
  selected: ReadonlySet<number>;
  readTarget: FileRead;
  readSource: FileRead;
  write: (text: string) => Promise<void>;
  run: () => Promise<CheckResult>;
}

export type Outcome =
  | { kind: "stale" | "oversize" }
  | { kind: "passed" | "restored" | "changed" | "restoreError"; result: CheckResult; detail?: string };

export async function verifySelection(v: Verification): Promise<Outcome> {
  const merged = combine(v.review, v.selected);
  // The Electron reader truncates larger files. Never write a result we cannot recheck.
  if (new TextEncoder().encode(merged).length > 256 * 1024) return { kind: "oversize" };
  const applied = await applySelection(v.review, v.selected,
    () => Promise.all([v.readTarget(), v.readSource()]), v.write);
  if (!applied) return { kind: "stale" };

  let result: CheckResult;
  try {
    result = await v.run();
  } catch (error) {
    result = { exitCode: null, timedOut: false, durationMs: 0, output: String(error) };
  }
  try {
    const current = await v.readTarget();
    // Formatters, agents and the user can all edit the file during the command.
    if (!readable(current) || current.content !== merged) return { kind: "changed", result };
    if (checkPassed(result)) return { kind: "passed", result };
    await v.write(v.review.target);
    const restored = await v.readTarget();
    if (!readable(restored) || restored.content !== v.review.target) {
      return { kind: "restoreError", result };
    }
    return { kind: "restored", result };
  } catch (error) {
    return { kind: "restoreError", result, detail: String(error) };
  }
}
