import { useEffect, useState } from "react";

import type { RepoState } from "../../../shared/types";

interface NewWorktreeModalProps {
  repo: RepoState;
  onClose: () => void;
  onCreated: (
    repoPath: string,
    branchName: string,
    baseRef: string,
    setupScript?: string,
  ) => Promise<void>;
}

export function NewWorktreeModal({ repo, onClose, onCreated }: NewWorktreeModalProps) {
  const [branchName, setBranchName] = useState("");
  const [baseRef, setBaseRef] = useState("HEAD");
  const [setupScript, setSetupScript] = useState("");
  const [branches, setBranches] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.ide
      .listBranches(repo.path)
      .then((list) => {
        setBranches(list);
        if (list.includes("main")) setBaseRef("main");
        else if (list.length > 0) setBaseRef(list[0]);
      })
      .catch(() => setBranches([]));
    void window.ide
      .detectSetupScript(repo.path)
      .then((detected) => {
        if (detected) setSetupScript(detected);
      })
      .catch(() => {});
  }, [repo.path]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = branchName.trim();
    if (!trimmed) {
      setError("Enter a branch name (e.g. feat/new-panel).");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onCreated(repo.path, trimmed, baseRef, setupScript.trim() || undefined);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h3>New Git Worktree — {repo.name}</h3>
        <div className="field">
          <label>Branch name</label>
          <input
            autoFocus
            placeholder="feat/my-task"
            value={branchName}
            onChange={(e) => setBranchName(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Base branch / ref</label>
          <select value={baseRef} onChange={(e) => setBaseRef(e.target.value)}>
            <option value="HEAD">HEAD (current)</option>
            {branches.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Setup command (optional — review before running)</label>
          <input
            placeholder="e.g. bun install && cp ../.env .env"
            value={setupScript}
            onChange={(e) => setSetupScript(e.target.value)}
          />
        </div>
        <div className="modal-hint">
          → ../.{repo.name}-worktrees/
          {(branchName.trim() || "feat-my-task")
            .replace(/[^a-zA-Z0-9._-]+/g, "-")
            .replace(/^-+|-+$/g, "") || "wt"}
        </div>
        {error && <div className="error-banner">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="preset-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="preset-btn primary" disabled={submitting}>
            {submitting ? "Creating..." : "Create Worktree"}
          </button>
        </div>
      </form>
    </div>
  );
}
