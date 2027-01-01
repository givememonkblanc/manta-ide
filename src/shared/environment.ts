/** First-run report: which tools Manta IDE can find on this machine. */
export interface EnvironmentTool {
  id: "git" | "manta" | "codex" | "agy" | "claude" | "opencode";
  label: string;
  found: boolean;
  path: string | null;
  /** Where to get it (a URL or a shell command). */
  install: string;
}

export interface EnvironmentReport {
  tools: EnvironmentTool[];
  cliVersion?: string;
  cliError?: string;
}

/** git is required for anything useful; agents are optional but at least one is needed to do work. */
export function environmentVerdict(report: EnvironmentReport): {
  gitMissing: boolean;
  noAgent: boolean;
  needsAttention: boolean;
} {
  const gitMissing = !report.tools.some((t) => t.id === "git" && t.found);
  const noAgent = !report.tools.some((t) => t.id !== "git" && t.found);
  return { gitMissing, noAgent, needsAttention: gitMissing || noAgent || !!report.cliError };
}
