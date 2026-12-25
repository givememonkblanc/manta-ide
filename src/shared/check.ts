/** Outcome of running a verification command (tests, build, lint) inside a worktree. */
export interface CheckResult {
  /** null when the command was killed by the timeout or could not report a code. */
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  /** The end of the combined stdout/stderr (where failures usually are). */
  output: string;
}

export type CheckState =
  | { kind: "idle" }
  | { kind: "running"; startedAt: number }
  | { kind: "done"; result: CheckResult; finishedAt: number }
  | { kind: "error"; message: string };

export function checkPassed(result: CheckResult): boolean {
  return !result.timedOut && result.exitCode === 0;
}

export function checkLabel(result: CheckResult): string {
  if (result.timedOut) return "Timed out";
  return result.exitCode === 0 ? "Passed" : `Failed (exit ${result.exitCode ?? "?"})`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)} min ${Math.round(s % 60)} s`;
}

/**
 * Picks a sensible default verification command from the files in a worktree.
 * `read` returns a file's text, or null when it does not exist.
 */
export async function detectCheckCommand(
  read: (relPath: string) => Promise<string | null>,
): Promise<string | null> {
  const pkg = await read("package.json");
  if (pkg !== null) {
    try {
      const test: unknown = JSON.parse(pkg)?.scripts?.test;
      // `npm init` leaves a placeholder that always fails; treat it as "no tests".
      if (typeof test === "string" && test.trim() && !/no test specified/i.test(test)) {
        if ((await read("bun.lock")) !== null || (await read("bun.lockb")) !== null) return "bun test";
        if ((await read("pnpm-lock.yaml")) !== null) return "pnpm test";
        if ((await read("yarn.lock")) !== null) return "yarn test";
        return "npm test";
      }
    } catch {
      /* unreadable package.json: fall through to other ecosystems */
    }
  }
  if ((await read("Cargo.toml")) !== null) return "cargo test";
  if ((await read("go.mod")) !== null) return "go test ./...";
  if ((await read("pyproject.toml")) !== null || (await read("pytest.ini")) !== null) return "pytest";
  return null;
}
