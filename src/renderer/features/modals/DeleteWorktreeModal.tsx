import { useEffect, useState } from "react";

import type { BranchCleanup, BranchSummary, WorktreeInfo } from "../../../shared/types";

interface DeleteWorktreeModalProps {
  repoPath: string;
  worktree: WorktreeInfo;
  onClose: () => void;
  onConfirm: (
    repoPath: string,
    worktreePath: string,
    force: boolean,
    branchMode: BranchCleanup,
  ) => Promise<void>;
}

export function DeleteWorktreeModal({
  repoPath,
  worktree,
  onClose,
  onConfirm,
}: DeleteWorktreeModalProps) {
  const [force, setForce] = useState(worktree.dirtyCount > 0);
  const [deleteBranch, setDeleteBranch] = useState(false);
  const [summary, setSummary] = useState<BranchSummary | null>(null);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Offer branch deletion by default only when nothing would be lost (branch already merged).
  useEffect(() => {
    let cancelled = false;
    void window.ide.gitBranchSummary(worktree.path).then((s) => {
      if (cancelled) return;
      setSummary(s);
      if (s && s.ahead === 0) setDeleteBranch(true);
    });
    return () => {
      cancelled = true;
    };
  }, [worktree.path]);

  const canDeleteBranch = !worktree.isMain && worktree.branch !== "(detached)";
  const unmerged = summary !== null && summary.ahead > 0;
  const branchMode: BranchCleanup = !deleteBranch ? "none" : unmerged ? "force" : "safe";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRemoving(true);
    setError(null);
    try {
      await onConfirm(repoPath, worktree.path, force, branchMode);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setRemoving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h3>Remove Git Worktree</h3>
        <p style={{ margin: 0, color: "var(--ink-muted)", lineHeight: 1.5 }}>
          Remove worktree <strong style={{ color: "var(--ink)" }}>{worktree.branch}</strong> and
          close any running agent tabs inside it?
        </p>
        <div className="modal-hint">{worktree.path}</div>
        {worktree.dirtyCount > 0 && (
          <div className="error-banner">
            This worktree has {worktree.dirtyCount} uncommitted change(s). Enable force removal to
            discard them.
          </div>
        )}
        <label className="checkbox-row">
          <input
            type="checkbox"
            checked={force}
            onChange={(e) => setForce(e.target.checked)}
          />
          <span>Force remove (`git worktree remove --force`)</span>
        </label>
        {canDeleteBranch && (
          <>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={deleteBranch}
                onChange={(e) => setDeleteBranch(e.target.checked)}
              />
              <span>
                Also delete branch <code>{worktree.branch}</code>
                {summary && !unmerged && summary.base ? ` (already merged into ${summary.base})` : ""}
              </span>
            </label>
            {deleteBranch && unmerged && summary && (
              <div className="error-banner">
                {summary.ahead} commit{summary.ahead === 1 ? "" : "s"} on this branch are not merged
                into {summary.base} and will be lost from the branch. To recover them later, run{" "}
                <code>
                  git branch {worktree.branch} {worktree.head}
                </code>
                . Squash-merged work also appears as unmerged here.
              </div>
            )}
          </>
        )}
        {error && <div className="error-banner">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="preset-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="preset-btn danger-btn" disabled={removing}>
            {removing
              ? "Removing..."
              : branchMode === "none"
                ? "Remove Worktree"
                : "Remove Worktree & Branch"}
          </button>
        </div>
      </form>
    </div>
  );
}
