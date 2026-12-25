import fs from "node:fs";

import type { MergeResult, MergeStrategy, UndoMergeParams, UndoMergeResult } from "../../shared/workspace";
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

  const preMergeHead = (await runGit(root, ["rev-parse", "HEAD"])).trim();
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

  const mergedHead = (await runGit(root, ["rev-parse", "HEAD"])).trim();
  const result: MergeResult = {
    base,
    branch,
    merged: true,
    conflicts: [],
    cleaned: false,
    repoPath: root,
    worktreePath,
    preMergeHead,
    mergedHead,
  };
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

const isCommitId = (s: string | undefined): s is string => !!s && /^[0-9a-f]{7,64}$/i.test(s);

/**
 * Undoes a merge made by `mergeWorktree`: resets the base branch to where it was before.
 *
 * Only allowed while that cannot lose anything newer: the primary checkout must still be on `base`
 * at exactly the merge's commit, with no uncommitted changes. If the merge removed the worktree and
 * its branch, both are recreated from `branchTip`.
 */
export async function undoMerge(p: UndoMergeParams): Promise<UndoMergeResult> {
  if (!isCommitId(p.preMergeHead) || !isCommitId(p.mergedHead) || (p.branchTip && !isCommitId(p.branchTip))) {
    throw new Error("Invalid commit id");
  }
  if (!p.branch || p.branch.startsWith("-") || p.branch.includes("..") || /\s/.test(p.branch)) {
    throw new Error(`Invalid branch name: ${p.branch}`);
  }
  const root = await resolveRepoRoot(p.repoPath);
  const current = (await runGit(root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
  if (current !== p.base) {
    throw new Error(`The primary checkout is on '${current}', not '${p.base}'; switch back to '${p.base}' to undo the merge`);
  }
  const head = (await runGit(root, ["rev-parse", "HEAD"])).trim();
  if (!head.startsWith(p.mergedHead) && !p.mergedHead.startsWith(head)) {
    throw new Error(
      `'${p.base}' has new commits since this merge, so it cannot be undone automatically. Use \`git revert -m 1 ${p.mergedHead}\` instead.`,
    );
  }
  if ((await countDirtyFiles(root)) > 0) {
    throw new Error(`The primary checkout (${p.base}) has uncommitted changes; clean it before undoing the merge`);
  }
  await runGit(root, ["reset", "--hard", p.preMergeHead]);

  let restored: string | null = null;
  if (p.branchTip) {
    const exists = await runGit(root, ["show-ref", "--verify", `refs/heads/${p.branch}`]).then(
      () => true,
      () => false,
    );
    if (!exists) await runGit(root, ["branch", p.branch, p.branchTip]);
    if (p.worktreePath && !fs.existsSync(p.worktreePath)) {
      await runGit(root, ["worktree", "add", p.worktreePath, p.branch]);
      restored = p.worktreePath;
    }
  }
  return { undone: true, restoredWorktreePath: restored };
}
