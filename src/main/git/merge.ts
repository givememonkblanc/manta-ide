import type { MergeResult, MergeStrategy } from "../../shared/workspace";
import { detectBaseBranch, getBranchSummary } from "./branch";
import { countDirtyFiles, removeWorktree, resolveRepoRoot, runGit } from "./worktrees";

/**
 * Merges a worktree branch into its base branch (checked out in the primary worktree).
 *
 * Refuses when either side has uncommitted changes or the branch has nothing new. On conflict the
 * merge is aborted so the repository is left untouched. With `cleanup`, the worktree and its branch
 * are removed after a successful merge (`beforeCleanup` releases terminals holding the directory).
 */
export async function mergeWorktree(
  worktreePath: string,
  strategy: MergeStrategy,
  message: string | undefined,
  cleanup: boolean,
  beforeCleanup: () => void = () => {},
): Promise<MergeResult> {
  if (strategy !== "no-ff" && strategy !== "squash") {
    throw new Error(`Unknown merge strategy: '${String(strategy)}'`);
  }
  const root = await resolveRepoRoot(worktreePath);
  const base = await detectBaseBranch(worktreePath);
  if (!base) throw new Error("This worktree has no base branch to merge into");
  const branch = (await runGit(worktreePath, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  if (!branch || branch === "HEAD") throw new Error("Cannot merge a detached HEAD");
  if ((await countDirtyFiles(worktreePath)) > 0) {
    throw new Error("Commit or discard uncommitted changes in the worktree before merging");
  }
  if ((await countDirtyFiles(root)) > 0) {
    throw new Error(`The primary worktree (${base}) has uncommitted changes; clean it before merging`);
  }
  const summary = await getBranchSummary(worktreePath, base);
  if (!summary || summary.ahead === 0) {
    throw new Error(`Nothing to merge: '${branch}' has no commits beyond '${base}'`);
  }

  const msg = message?.trim() || `Merge branch '${branch}' into ${base}`;
  try {
    if (strategy === "squash") {
      await runGit(root, ["merge", "--squash", branch]);
      await runGit(root, ["commit", "-m", msg]);
    } else {
      await runGit(root, ["merge", "--no-ff", "-m", msg, branch]);
    }
  } catch (err) {
    let conflicts: string[] = [];
    try {
      conflicts = (await runGit(root, ["diff", "--name-only", "--diff-filter=U"]))
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
    } catch {
      // Fall through with no conflict list.
    }
    // Leave the primary worktree exactly as it was.
    await runGit(root, ["merge", "--abort"]).catch(() => undefined);
    await runGit(root, ["reset", "--merge"]).catch(() => undefined);
    if (conflicts.length === 0) throw err;
    return { base, branch, merged: false, conflicts, cleaned: false };
  }

  const result: MergeResult = { base, branch, merged: true, conflicts: [], cleaned: false };
  if (cleanup) {
    const tip = (await runGit(worktreePath, ["rev-parse", "HEAD"])).trim();
    beforeCleanup();
    await removeWorktree(root, worktreePath, false);
    // `-D`: a squash merge leaves the branch unmerged by ancestry even though its content landed.
    await runGit(root, ["branch", "-D", branch]);
    result.cleaned = true;
    result.branchTip = tip;
  }
  return result;
}
