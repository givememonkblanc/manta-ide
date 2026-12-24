import { useState } from "react";

import type { WorktreeInfo } from "../../../shared/types";

interface DeleteWorktreeModalProps {
  repoPath: string;
  worktree: WorktreeInfo;
  onClose: () => void;
  onConfirm: (repoPath: string, worktreePath: string, force: boolean) => Promise<void>;
}

export function DeleteWorktreeModal({
  repoPath,
  worktree,
  onClose,
  onConfirm,
}: DeleteWorktreeModalProps) {
  const [force, setForce] = useState(worktree.dirtyCount > 0);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRemoving(true);
    setError(null);
    try {
      await onConfirm(repoPath, worktree.path, force);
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
        {error && <div className="error-banner">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="preset-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="preset-btn danger-btn" disabled={removing}>
            {removing ? "Removing..." : "Remove Worktree"}
          </button>
        </div>
      </form>
    </div>
  );
}
