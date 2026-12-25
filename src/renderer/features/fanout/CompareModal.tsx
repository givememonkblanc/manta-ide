import { useCallback, useEffect, useRef, useState } from "react";

import type { FanoutGroup, FanoutMember } from "../../../shared/fanout";
import type { BranchChangeEntry, BranchSummary } from "../../../shared/types";
import {
  checkLabel,
  checkPassed,
  detectCheckCommand,
  formatDuration,
  type CheckState,
} from "../../../shared/check";
import { STATUS_LABEL, type WorktreeStatus } from "../../../shared/worktreeStatus";
import { MergeModal } from "../modals/MergeModal";
import { FANOUT_AGENTS } from "./agents";

interface CompareModalProps {
  group: FanoutGroup;
  statuses: Map<string, WorktreeStatus>;
  onClose: () => void;
  onOpenWorktree: (worktreePath: string) => void;
  /** Called after a merge or discard so the app refreshes repositories and sessions. */
  onWorktreeMerged: (worktreePath: string, cleaned: boolean) => void;
  onChanged: () => void;
}

const checkKey = (repoPath: string) => `manta.checkCommand:${repoPath}`;

const agentLabel = (id: string) => FANOUT_AGENTS.find((a) => a.id === id)?.label ?? id;

export function CompareModal({
  group,
  statuses,
  onClose,
  onOpenWorktree,
  onWorktreeMerged,
  onChanged,
}: CompareModalProps) {
  const [mergeFor, setMergeFor] = useState<{
    member: FanoutMember;
    summary: BranchSummary;
    dirty: number;
  } | null>(null);
  const [mergedAgent, setMergedAgent] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [command, setCommand] = useState("");
  const [checks, setChecks] = useState<Record<string, CheckState>>({});
  const runningAll = useRef(false);

  // Remembered per repository; otherwise guessed from the files in the first attempt.
  useEffect(() => {
    let live = true;
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(checkKey(group.repoPath));
    } catch {
      /* storage unavailable */
    }
    if (saved) {
      setCommand(saved);
      return;
    }
    const first = group.members[0]?.worktree.path;
    if (!first) return;
    void detectCheckCommand((rel) =>
      window.ide.readFile(first, rel).then(
        (f) => f.content,
        () => null,
      ),
    ).then((guess) => live && guess && setCommand((c) => c || guess));
    return () => {
      live = false;
    };
  }, [group.repoPath]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateCommand = (value: string) => {
    setCommand(value);
    try {
      localStorage.setItem(checkKey(group.repoPath), value);
    } catch {
      /* ignore */
    }
  };

  const runCheckFor = useCallback(
    async (worktreePath: string) => {
      if (!command.trim()) return;
      setChecks((c) => ({ ...c, [worktreePath]: { kind: "running", startedAt: Date.now() } }));
      try {
        const result = await window.ide.runCheck(worktreePath, command);
        setChecks((c) => ({ ...c, [worktreePath]: { kind: "done", result, finishedAt: Date.now() } }));
      } catch (e) {
        setChecks((c) => ({
          ...c,
          [worktreePath]: { kind: "error", message: e instanceof Error ? e.message : String(e) },
        }));
      }
    },
    [command],
  );

  // One at a time: parallel test runs fight over CPU, ports and lock files.
  const runAllChecks = async () => {
    if (runningAll.current) return;
    runningAll.current = true;
    try {
      for (const m of group.members) await runCheckFor(m.worktree.path);
    } finally {
      runningAll.current = false;
    }
  };
  const anyRunning = Object.values(checks).some((c) => c.kind === "running");

  const others = group.members.filter((m) => m.agentId !== mergedAgent);

  const discardOthers = async () => {
    setBusy(true);
    setError(null);
    try {
      for (const m of others) {
        await window.ide.removeWorktree(group.repoPath, m.worktree.path, true, "force");
      }
      onChanged();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop compare-backdrop" onClick={onClose}>
      <div className="compare-card" onClick={(e) => e.stopPropagation()}>
        <div className="compare-head">
          <h3>
            Compare results — <code>{group.group}</code>
          </h3>
          <button className="icon-btn" onClick={onClose} title="Close">
            ✕
          </button>
        </div>

        {mergedAgent && (
          <div className="compare-banner">
            <span>
              Merged <strong>{agentLabel(mergedAgent)}</strong>. Remove the other {others.length}{" "}
              attempt{others.length === 1 ? "" : "s"} (worktrees and branches)?
            </span>
            {confirmDiscard ? (
              <span className="compare-banner-actions">
                <button className="preset-btn danger-btn" disabled={busy} onClick={() => void discardOthers()}>
                  {busy ? "Removing..." : "Yes, discard them"}
                </button>
                <button className="preset-btn" disabled={busy} onClick={() => setConfirmDiscard(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button className="preset-btn" onClick={() => setConfirmDiscard(true)}>
                Discard others…
              </button>
            )}
          </div>
        )}
        {error && <div className="error-banner">{error}</div>}

        <div className="compare-check-bar">
          <label htmlFor="check-cmd">Check</label>
          <input
            id="check-cmd"
            className="compare-check-input"
            value={command}
            placeholder="Command to verify each attempt, e.g. npm test"
            spellCheck={false}
            onChange={(e) => updateCommand(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void runAllChecks()}
          />
          <button
            className="preset-btn"
            disabled={!command.trim() || anyRunning}
            onClick={() => void runAllChecks()}
            title="Runs the command in each attempt's worktree, one after another"
          >
            {anyRunning ? "Running..." : "Run on all"}
          </button>
        </div>

        <div
          className="compare-grid"
          style={{ gridTemplateColumns: `repeat(${Math.max(group.members.length, 1)}, minmax(0, 1fr))` }}
        >
          {group.members.map((m) => (
            <CompareColumn
              key={m.worktree.path}
              member={m}
              status={statuses.get(m.worktree.path) ?? "idle"}
              merged={m.agentId === mergedAgent}
              canMerge={mergedAgent === null}
              check={checks[m.worktree.path] ?? { kind: "idle" }}
              canRunCheck={command.trim().length > 0}
              onRunCheck={() => void runCheckFor(m.worktree.path)}
              onOpen={() => {
                onOpenWorktree(m.worktree.path);
                onClose();
              }}
              onMerge={(summary, dirty) => setMergeFor({ member: m, summary, dirty })}
              onChanged={onChanged}
            />
          ))}
        </div>
      </div>

      {mergeFor && (
        <MergeModal
          worktreePath={mergeFor.member.worktree.path}
          summary={mergeFor.summary}
          dirtyCount={mergeFor.dirty}
          onClose={() => setMergeFor(null)}
          onMerged={(cleaned) => {
            const path = mergeFor.member.worktree.path;
            setMergedAgent(mergeFor.member.agentId);
            setMergeFor(null);
            onWorktreeMerged(path, cleaned);
          }}
        />
      )}
    </div>
  );
}

interface ColumnProps {
  member: FanoutMember;
  status: WorktreeStatus;
  merged: boolean;
  /** False once one attempt was merged: the others are candidates for discarding, not merging. */
  canMerge: boolean;
  check: CheckState;
  canRunCheck: boolean;
  onRunCheck: () => void;
  onOpen: () => void;
  onMerge: (summary: BranchSummary, dirty: number) => void;
  onChanged: () => void;
}

function CompareColumn({
  member,
  status,
  merged,
  canMerge,
  check,
  canRunCheck,
  onRunCheck,
  onOpen,
  onMerge,
  onChanged,
}: ColumnProps) {
  const [showOutput, setShowOutput] = useState(false);
  const failed = check.kind === "done" && !checkPassed(check.result);
  const path = member.worktree.path;
  // Polled here: the repository list is not refreshed while an agent edits files.
  const [dirty, setDirty] = useState(member.worktree.dirtyCount);
  const [summary, setSummary] = useState<BranchSummary | null>(null);
  const [changes, setChanges] = useState<BranchChangeEntry[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [diff, setDiff] = useState("");
  const [committing, setCommitting] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setDirty((await window.ide.gitStatus(path)).length);
      const s = await window.ide.gitBranchSummary(path);
      setSummary(s);
      setChanges(s ? await window.ide.gitBranchChanges(path, s.base) : []);
    } catch {
      setSummary(null);
      setChanges([]);
    }
  }, [path]);

  // Agents keep working while the dialog is open, so poll.
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!selected || !summary) {
      setDiff("");
      return;
    }
    let live = true;
    void window.ide
      .gitBranchDiff(path, selected, summary.base)
      .then((d) => live && setDiff(d))
      .catch(() => live && setDiff("(diff unavailable)"));
    return () => {
      live = false;
    };
  }, [selected, summary, path]);

  const commitAll = async () => {
    setCommitting(true);
    setNote(null);
    try {
      await window.ide.gitStage(path);
      await window.ide.gitCommit(path, `Result of ${agentLabel(member.agentId)}`);
      await refresh();
      onChanged();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
    } finally {
      setCommitting(false);
    }
  };

  return (
    <section className={`compare-col ${merged ? "merged" : ""}`}>
      <header className="compare-col-head">
        <strong title={member.worktree.branch}>{agentLabel(member.agentId)}</strong>
        {status !== "idle" && (
          <span className={`pill wt-status status-${status}`}>
            <span className="status-dot-mini" />
            {STATUS_LABEL[status]}
          </span>
        )}
        {merged && <span className="pill pill-live">merged</span>}
      </header>
      <div className="compare-stats">
        {summary ? (
          <span>
            {summary.ahead} commit{summary.ahead === 1 ? "" : "s"} · {summary.files} file
            {summary.files === 1 ? "" : "s"}
          </span>
        ) : (
          <span>no comparison</span>
        )}
        {dirty > 0 && <span className="pill pill-dirty">{dirty} uncommitted</span>}
      </div>
      <div className="compare-actions">
        <button className="preset-btn" onClick={onOpen}>
          Open
        </button>
        <button
          className="preset-btn"
          onClick={onRunCheck}
          disabled={!canRunCheck || check.kind === "running"}
          title="Run the check command in this attempt's worktree"
        >
          {check.kind === "running" ? "Checking..." : "Run check"}
        </button>
        {dirty > 0 && (
          <button
            className="preset-btn"
            onClick={() => void commitAll()}
            disabled={committing}
            title="Commit this agent's uncommitted work so it can be compared and merged"
          >
            {committing ? "Committing..." : "Commit changes"}
          </button>
        )}
        {summary && summary.ahead > 0 && dirty === 0 && !merged && canMerge && (
          <button className="preset-btn primary" onClick={() => onMerge(summary, dirty)}>
            {failed ? "Merge anyway" : "Merge this one"}
          </button>
        )}
      </div>
      {note && <div className="error-banner">{note}</div>}
      {check.kind !== "idle" && (
        <div className={`compare-check check-${check.kind === "done" ? (checkPassed(check.result) ? "pass" : "fail") : check.kind}`}>
          <div className="compare-check-row">
            {check.kind === "running" && <span>Running check…</span>}
            {check.kind === "error" && <span title={check.message}>Could not run: {check.message}</span>}
            {check.kind === "done" && (
              <>
                <strong>{checkLabel(check.result)}</strong>
                <span>{formatDuration(check.result.durationMs)}</span>
                <button className="link-btn" onClick={() => setShowOutput((v) => !v)}>
                  {showOutput ? "Hide output" : "Show output"}
                </button>
              </>
            )}
          </div>
          {check.kind === "done" && showOutput && (
            <pre className="compare-check-output">{check.result.output || "(no output)"}</pre>
          )}
        </div>
      )}
      <div className="compare-files">
        {changes.length === 0 ? (
          <div className="compare-empty">
            {dirty > 0
              ? "Nothing committed yet. Commit the changes to compare them."
              : "No committed changes yet."}
          </div>
        ) : (
          changes.map((c) => (
            <div
              key={c.path}
              className={`change-row ${selected === c.path ? "active" : ""}`}
              onClick={() => setSelected(c.path)}
              title={c.path}
            >
              <span className={`st-badge st-${c.status}`}>{c.status}</span>
              <span className="change-path">{c.path}</span>
            </div>
          ))
        )}
      </div>
      <div className="compare-diff">
        {diff ? (
          diff.split("\n").map((line, i) => {
            let cls = "diff-line";
            if (line.startsWith("+++") || line.startsWith("---")) cls += " diff-meta";
            else if (line.startsWith("@@")) cls += " diff-hunk";
            else if (line.startsWith("+")) cls += " diff-add";
            else if (line.startsWith("-")) cls += " diff-del";
            return (
              <div key={i} className={cls}>
                {line || " "}
              </div>
            );
          })
        ) : (
          <div className="compare-empty">{selected ? "Loading..." : "Select a file to see its diff."}</div>
        )}
      </div>
    </section>
  );
}
