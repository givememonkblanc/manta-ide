import { execFile } from "node:child_process";
import { promisify } from "node:util";

import type { BranchChangeEntry, BranchSummary } from "../../shared/workspace";
import { resolveSafePath } from "./paths";
import { resolveRepoRoot } from "./worktrees";

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[], maxBuffer = 8 * 1024 * 1024): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    maxBuffer,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

/** A missing path is distinct from a failed or ambiguous merge base. */
export async function getMergeBaseFile(source: string, target: string, file: string): Promise<string | null> {
  if (!file || /[\\:]/.test(file) || file.split("/").some(p => !p || p === "." || p === ".." || /^\.git$/i.test(p)))
    throw new Error("Invalid file path");
  resolveSafePath(source, file);
  if (await resolveRepoRoot(source) !== await resolveRepoRoot(target))
    throw new Error("Select two worktrees of the same repository");
  const other = (await git(target, ["rev-parse", "--verify", "HEAD"])).trim();
  const base = (await git(source, ["merge-base", "--all", "HEAD", other])).trim();
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base)) throw new Error("No unique merge base");
  const row = await git(source, ["--literal-pathspecs", "ls-tree", "-lz", "--full-tree", base, "--", file]);
  if (!row) return null;
  const match = /^100(?:644|755) blob ([a-f0-9]+) +(\d+)\t([^\0]+)\0$/.exec(row);
  if (!match || match[3] !== file || Number(match[2]) > 262144) throw new Error("Unsupported base file");
  const text = await git(source, ["cat-file", "blob", match[1]], 262144);
  if (/[\0\uFFFD]/.test(text)) throw new Error("Unsupported base file encoding");
  return text;
}

/** Rejects option-like or unresolvable refs before they reach git. */
async function verifyRef(cwd: string, ref: string): Promise<string> {
  const clean = ref.trim();
  if (!clean || clean.startsWith("-")) throw new Error(`Invalid base ref: '${ref}'`);
  await git(cwd, ["rev-parse", "--verify", "--quiet", `${clean}^{commit}`]);
  return clean;
}

/**
 * Default comparison base: the branch checked out in the primary worktree.
 * Returns null for the primary worktree itself, detached HEADs, or non-Git folders.
 */
export async function detectBaseBranch(worktreePath: string): Promise<string | null> {
  try {
    const root = await resolveRepoRoot(worktreePath);
    const rootBranch = (await git(root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    const ownBranch = (await git(worktreePath, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    if (!rootBranch || rootBranch === "HEAD" || rootBranch === ownBranch) return null;
    return rootBranch;
  } catch {
    return null;
  }
}

/** Ahead/behind and changed-file count of a worktree branch relative to its base. */
export async function getBranchSummary(
  worktreePath: string,
  base?: string,
): Promise<BranchSummary | null> {
  try {
    const resolvedBase = await verifyRef(worktreePath, base ?? (await detectBaseBranch(worktreePath)) ?? "");
    const [behindStr, aheadStr] = (
      await git(worktreePath, ["rev-list", "--left-right", "--count", `${resolvedBase}...HEAD`])
    )
      .trim()
      .split(/\s+/);
    const names = await git(worktreePath, ["diff", "--name-only", `${resolvedBase}...HEAD`]);
    return {
      base: resolvedBase,
      ahead: Number(aheadStr) || 0,
      behind: Number(behindStr) || 0,
      files: names.split("\n").filter(Boolean).length,
    };
  } catch {
    return null;
  }
}

/** Files changed on this branch since it diverged from `base` (committed changes only). */
export async function getBranchChanges(
  worktreePath: string,
  base?: string,
): Promise<BranchChangeEntry[]> {
  const resolvedBase = await verifyRef(worktreePath, base ?? (await detectBaseBranch(worktreePath)) ?? "");
  const out = await git(worktreePath, [
    "-c",
    "core.quotepath=false",
    "diff",
    "--name-status",
    "-M",
    `${resolvedBase}...HEAD`,
  ]);
  const entries: BranchChangeEntry[] = [];
  for (const line of out.split("\n")) {
    if (!line.trim()) continue;
    const parts = line.split("\t");
    const code = parts[0]?.[0] ?? "M";
    const filePath = parts[parts.length - 1];
    if (filePath) entries.push({ path: filePath, status: code === "R" ? "M" : code });
  }
  return entries;
}

/** Unified diff of committed branch changes against the merge-base with `base`. */
export async function getBranchDiff(
  worktreePath: string,
  relPath?: string,
  base?: string,
): Promise<string> {
  const resolvedBase = await verifyRef(worktreePath, base ?? (await detectBaseBranch(worktreePath)) ?? "");
  const args = ["-c", "core.quotepath=false", "diff", `${resolvedBase}...HEAD`];
  if (relPath && relPath.trim()) {
    resolveSafePath(worktreePath, relPath);
    args.push("--", relPath);
  }
  return git(worktreePath, args);
}
