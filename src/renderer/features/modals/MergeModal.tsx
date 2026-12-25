import { useState } from "react";

import { announceMerge } from "../../lib/lastMerge";
import type { BranchSummary, MergeResult, MergeStrategy } from "../../../shared/types";

interface MergeModalProps {
  worktreePath: string;
  summary: BranchSummary;
  /** Uncommitted changes in the worktree; merging is blocked until they are committed. */
  dirtyCount: number;
  onClose: () => void;
  onMerged: (cleaned: boolean) => void;
  /** Sends a prompt to the worktree's active agent (used to resolve conflicts). Omit to hide the button. */
  onAskAgent?: (prompt: string) => void;
}

/** Prompt asking the agent to bring the base branch in and fix conflicts on the branch side. */
export function buildConflictPrompt(base: string, conflicts: string[]): string {
  return [
    `Merging this branch into \`${base}\` hit conflicts in: ${conflicts.join(", ")}.`,
    `Resolve them here, in this worktree only: run \`git merge ${base}\`, fix every conflict keeping both sides' intent,`,
    "run the project's tests, then commit the merge. Do not modify or check out the primary worktree.",
    "Tell me when it is committed so I can retry the merge.",
  ].join("\n");
}

export function MergeModal({ worktreePath, summary, dirtyCount, onClose, onMerged, onAskAgent }: MergeModalProps) {
  const [strategy, setStrategy] = useState<MergeStrategy>("no-ff");
  const [message, setMessage] = useState("");
  const [cleanup, setCleanup] = useState(true);
  const [merging, setMerging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<string[]>([]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMerging(true);
    setError(null);
    setConflicts([]);
    try {
      const res: MergeResult = await window.ide.mergeWorktree(
        worktreePath,
        strategy,
        message.trim() || undefined,
        cleanup,
      );
      if (res.merged) {
        announceMerge(res);
        onMerged(res.cleaned);
      } else {
        setConflicts(res.conflicts);
        setMerging(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setMerging(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-card" onClick={(e) => e.stopPropagation()} onSubmit={handleSubmit}>
        <h3>Merge into {summary.base}</h3>
        <p style={{ margin: 0, color: "var(--ink-muted)", lineHeight: 1.5 }}>
          {summary.ahead} commit{summary.ahead === 1 ? "" : "s"} · {summary.files} file
          {summary.files === 1 ? "" : "s"} will be merged into{" "}
          <strong style={{ color: "var(--ink)" }}>{summary.base}</strong>.
        </p>
        {dirtyCount > 0 && (
          <div className="error-banner">
            This worktree has {dirtyCount} uncommitted change(s). Commit or discard them before
            merging.
          </div>
        )}
        {summary.behind > 0 && (
          <div className="modal-hint wrap">
            {summary.base} has moved {summary.behind} commit{summary.behind === 1 ? "" : "s"} ahead
            since this branch started. Conflicts, if any, abort the merge without changing anything.
          </div>
        )}
        <div className="field">
          <label>Strategy</label>
          <select value={strategy} onChange={(e) => setStrategy(e.target.value as MergeStrategy)}>
            <option value="no-ff">Merge commit (keeps history, easy to revert)</option>
            <option value="squash">Squash into one commit</option>
          </select>
        </div>
        <div className="field">
          <label>Message (optional)</label>
          <input
            placeholder={`Merge branch into ${summary.base}`}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
        </div>
        <label className="checkbox-row">
          <input type="checkbox" checked={cleanup} onChange={(e) => setCleanup(e.target.checked)} />
          <span>Remove the worktree and branch after merging</span>
        </label>
        {conflicts.length > 0 && (
          <div className="error-banner">
            Merge aborted — nothing was changed. Conflicts in: {conflicts.join(", ")}. Ask the agent
            to merge {summary.base} into this branch and resolve them, then try again.
          </div>
        )}
        {conflicts.length > 0 && onAskAgent && (
          <button
            type="button"
            className="preset-btn"
            style={{ alignSelf: "flex-start" }}
            onClick={() => onAskAgent(buildConflictPrompt(summary.base, conflicts))}
          >
            Ask agent to resolve conflicts
          </button>
        )}
        {error && <div className="error-banner">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="preset-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="preset-btn primary"
            disabled={merging || dirtyCount > 0}
          >
            {merging ? "Merging..." : "Merge"}
          </button>
        </div>
      </form>
    </div>
  );
}
