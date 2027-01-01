import { useEffect, useState } from "react";
import { Undo2, X } from "lucide-react";

import type { MergeResult } from "../../../shared/types";
import { useWork } from "../studio/Work";
import { invalidateCheck } from "../studio/checkHistory";
import { useLang, useStrings } from "../../i18n";
import { dismissMerge, useLastMerge } from "../../lib/lastMerge";

interface UndoMergeBarProps {
  /** Called after a successful undo so the app can refresh repositories and worktrees. */
  onUndone: () => void;
}

/** Floating confirmation after a merge, with a one-click undo while that is still safe. */
export function UndoMergeBar({ onUndone }: UndoMergeBarProps) {
  const tr = useStrings();
  const ko = useLang()==="ko";
  const work=useWork();
  const merge = useLastMerge();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  // A new merge replaces any message left over from the previous one.
  useEffect(() => {
    setError(null);
    setDone(null);
    setBusy(false);
  }, [merge]);

  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => {
      setDone(null);
      dismissMerge();
    }, 5000);
    return () => clearTimeout(t);
  }, [done]);

  if (!merge && !done) return null;

  const undo = async (m: MergeResult) => {
    setBusy(true);
    setError(null);
    try {
      const out = await window.ide.undoMerge({
        repoPath: m.repoPath!,
        base: m.base,
        branch: m.branch,
        preMergeHead: m.preMergeHead!,
        mergedHead: m.mergedHead!,
        branchTip: m.branchTip,
        worktreePath: m.worktreePath,
      });
      invalidateCheck(m.repoPath!);
      setDone(
        out.restoredWorktreePath
          ? tr.undoneWorktree(m.branch)
          : tr.undoneBase(m.base),
      );
      onUndone();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <div className="undo-bar" role="status" aria-live="polite">
      {done ? (
        <span>{done}</span>
      ) : merge ? (
        <>
          <span className="undo-bar-text">
            {tr.mergedNote[0]}
            <code>{merge.branch}</code>
            {tr.mergedNote[1]}
            <code>{merge.base}</code>
            {tr.mergedNote[2]}
          </span>
          {merge.repoPath && <button className="preset-btn" disabled={busy} onClick={()=>work.inspect(merge.repoPath!,"checks")}>
            {ko?"병합 결과 검사":"Check merge"} →</button>}
          <button className="preset-btn" disabled={busy} onClick={() => void undo(merge)}>
            <Undo2 size={12} /> {busy ? tr.undoing : tr.undoMerge}
          </button>
          <button className="icon-btn" onClick={dismissMerge} aria-label={tr.dismiss} title={tr.dismiss}>
            <X size={13} />
          </button>
          {error && <div className="undo-bar-error">{error}</div>}
        </>
      ) : null}
    </div>
  );
}
