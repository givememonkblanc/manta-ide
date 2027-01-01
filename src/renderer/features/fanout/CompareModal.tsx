import { useWork } from "../studio/Work";
import { runProjectCheck } from "../studio/checkHistory";
import { SelectiveMerge } from "./SelectiveMerge";
import { useCallback, useEffect, useRef, useState } from "react";

import type { FanoutGroup, FanoutMember } from "../../../shared/fanout";
import type { BranchChangeEntry, BranchSummary } from "../../../shared/types";
import {
  checkPassed,
  detectCheckCommand,
  formatDuration,
  type CheckState,
} from "../../../shared/check";
import type { WorktreeStatus } from "../../../shared/worktreeStatus";
import { rankedPasses } from "../../../shared/verifiedSelection";
import { useLang, useStrings } from "../../i18n";
import { MergeModal } from "../modals/MergeModal";
import { FANOUT_AGENTS } from "./agents";
import { usePolling } from "../../lib/poll";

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
  const work=useWork();
  const [picking, setPicking] = useState(false);
  const [mergeFor, setMergeFor] = useState<{
    member: FanoutMember;
    summary: BranchSummary;
    dirty: number;
  } | null>(null);
  const [mergedAgent, setMergedAgent] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tr = useStrings();
  const ko = useLang() === "ko";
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
    setChecks({});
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
        const tree=group.members.find(m=>m.worktree.path===worktreePath)?.worktree;
        const result = await runProjectCheck(worktreePath,tree?.head ?? "",command);
        setChecks((c) => ({ ...c, [worktreePath]: { kind: "done", result, finishedAt: Date.now() } }));
      } catch (e) {
        setChecks((c) => ({
          ...c,
          [worktreePath]: { kind: "error", message: e instanceof Error ? e.message : String(e) },
        }));
      }
    },
    [command,group],
  );

  // One at a time: parallel test runs fight over CPU, ports and lock files.
  const runAllChecks = async () => {
    if (runningAll.current || anyRunning || !command.trim()) return;
    setChecks({});
    runningAll.current = true;
    try {
      for (const m of group.members) await runCheckFor(m.worktree.path);
    } finally {
      runningAll.current = false;
    }
  };
  const anyRunning = Object.values(checks).some((c) => c.kind === "running");

  const paths = group.members.map(m => m.worktree.path);
  const passed = rankedPasses(paths, checks);
  const complete = paths.every(path => ["done", "error"].includes(checks[path]?.kind));
  const best = complete ? passed[0]?.path : undefined;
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

  if (picking) return (
    <div className="modal-backdrop compare-backdrop">
      <div className="compare-card">
        <SelectiveMerge
          group={group}
          initialSource={best}
          command={command}
          onCommand={updateCommand}
          onChanged={onChanged}
          onVerified={(path, result) => setChecks(previous => {
            const next = { ...previous };
            if (result) next[path] = { kind: "done", result, finishedAt: Date.now() };
            else delete next[path];
            return next;
          })}
          onBack={() => setPicking(false)}
        />
      </div>
    </div>
  );

  return (
    <div className="modal-backdrop compare-backdrop" onClick={onClose}>
      <div className="compare-card" onClick={(e) => e.stopPropagation()}>
        <div className="compare-head">
          <h3>
            {tr.compareResults} — <code>{group.group}</code>
          </h3>
          <button className="preset-btn primary" disabled={busy || anyRunning} onClick={() => setPicking(true)}>
            {tr.pickChanges}
          </button>
          <button className="icon-btn" onClick={onClose} title={tr.close}>
            ✕
          </button>
        </div>

        {mergedAgent && (
          <div className="compare-banner">
            <span>
              {tr.compareMergedBefore}
              <strong>{tr.fanoutAgentLabel(agentLabel(mergedAgent))}</strong>
              {tr.compareMergedAfter(others.length)}
            </span>
            <button className="preset-btn" disabled={busy} onClick={()=>work.inspect(group.repoPath,"checks")}>
              {ko?"병합 결과 검사":"Check merge"} →</button>
            {confirmDiscard ? (
              <span className="compare-banner-actions">
                <button className="preset-btn danger-btn" disabled={busy} onClick={() => void discardOthers()}>
                  {busy ? tr.removing : tr.yesDiscard}
                </button>
                <button className="preset-btn" disabled={busy} onClick={() => setConfirmDiscard(false)}>
                  {tr.keep}
                </button>
              </span>
            ) : (
              <button className="preset-btn" onClick={() => setConfirmDiscard(true)}>
                {tr.discardOthers}
              </button>
            )}
          </div>
        )}
        {error && <div className="error-banner">{error}</div>}

        <div className="compare-check-bar">
          <label htmlFor="check-cmd">{tr.check}</label>
          <input
            disabled={anyRunning}
            id="check-cmd"
            className="compare-check-input"
            value={command}
            placeholder={tr.checkPlaceholder}
            spellCheck={false}
            onChange={(e) => updateCommand(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void runAllChecks()}
          />
          <button
            className="preset-btn"
            disabled={!command.trim() || anyRunning}
            onClick={() => void runAllChecks()}
            title={tr.runOnAllTitle}
          >
            {anyRunning ? tr.running : tr.runOnAll}
          </button>
        </div>

        {complete && (
          <div className="check-ranking" role="status">
            <strong>{ko ? "검사 통과" : "Passed"} {passed.length}/{paths.length}</strong>
            {passed.length > 0 && <span>{ko ? "실행 시간순" : "By run time"}</span>}
            {passed.map(({ path, duration }, index) => (
              <span key={path} className="check-place">
                #{index + 1} {agentLabel(group.members.find(m => m.worktree.path === path)!.agentId)}
                {" · "}{formatDuration(duration)}
              </span>
            ))}
            {best && <button className="preset-btn" onClick={() => setPicking(true)}>
              {ko ? "1위에서 변경 선택" : "Pick from #1"}
            </button>}
          </div>
        )}

        <div
          className="compare-grid"
          style={{ gridTemplateColumns: `repeat(${Math.max(group.members.length, 1)}, minmax(340px, 1fr))` }}
        >
          {group.members.map((m) => (
            <CompareColumn
              key={m.worktree.path}
              member={m}
              status={statuses.get(m.worktree.path) ?? "idle"}
              merged={m.agentId === mergedAgent}
              canMerge={mergedAgent === null}
              check={checks[m.worktree.path] ?? { kind: "idle" }}
              canRunCheck={!anyRunning && command.trim().length > 0}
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
  const tr = useStrings();
  const [showOutput, setShowOutput] = useState(false);
  const failed = check.kind === "done" && !checkPassed(check.result);
  const path = member.worktree.path;
  // Polled here: the repository list is not refreshed while an agent edits files.
  const [dirty, setDirty] = useState(member.worktree.dirtyCount);
  const [summary, setSummary] = useState<BranchSummary | null>(null);
  const [changes, setChanges] = useState<BranchChangeEntry[]>([]);
  const [pending, setPending] = useState<BranchChangeEntry[]>([]);
  const [scope, setScope] = useState<"work" | "base" | null>(null);
  const working = scope === "work" || (scope === null && pending.length > 0);
  const rows = working ? pending : changes;
  const [selected, setSelected] = useState<string | null>(null);
  const [diff, setDiff] = useState("");
  const [committing, setCommitting] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const files = await window.ide.gitStatus(path);
      setPending(files);
      setDirty(files.length);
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
  }, [refresh]);
  usePolling(refresh, 4000);

  useEffect(() => {
    if (!selected || !rows.some(r => r.path === selected) || (!working && !summary)) {
      if (selected && !rows.some(r => r.path === selected)) setSelected(null);
      setDiff("");
      return;
    }
    let live = true;
    const request = working ? window.ide.gitDiff(path, selected)
      : window.ide.gitBranchDiff(path, selected, summary!.base);
    void request.then((d) => live && setDiff(d || tr.noTextDiff))
      .catch(() => live && setDiff(tr.diffUnavailable));
    return () => {
      live = false;
    };
  }, [selected, summary, path, working, rows, tr]);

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
        <b className="agent-avatar" data-agent={member.agentId.replace(/^chat-/, "")}>{member.agentId.replace(/^chat-/, "").slice(0, 2).toUpperCase()}</b>
        <strong title={member.worktree.branch}>{tr.fanoutAgentLabel(agentLabel(member.agentId))}</strong>
        {status !== "idle" && (
          <span className={`pill wt-status status-${status}`}>
            <span className="status-dot-mini" />
            {tr.statusLabel[status]}
          </span>
        )}
        {merged && <span className="pill pill-live">{tr.mergedPill}</span>}
      </header>
      <div className="compare-stats">
        {summary ? (
          (summary.ahead > 0 || dirty === 0) && <span>{tr.commitsFiles(summary.ahead, summary.files)}</span>
        ) : (
          <span>{tr.noComparison}</span>
        )}
        {dirty > 0 && <span className="pill pill-dirty">{tr.nUncommitted(dirty)}</span>}
      </div>
      <div className="compare-actions">
        <button className="preset-btn" onClick={onOpen}>
          {tr.open}
        </button>
        <button
          className="preset-btn"
          onClick={onRunCheck}
          disabled={!canRunCheck || check.kind === "running"}
          title={tr.runCheckTitle}
        >
          {check.kind === "running" ? tr.checking : tr.runCheck}
        </button>
        {dirty > 0 && (
          <button
            className="preset-btn"
            onClick={() => void commitAll()}
            disabled={committing}
            title={tr.commitChangesTitle}
          >
            {committing ? tr.committing : tr.commitChanges}
          </button>
        )}
        {summary && summary.ahead > 0 && dirty === 0 && !merged && canMerge && (
          <button className="preset-btn primary" onClick={() => onMerge(summary, dirty)}>
            {failed ? tr.mergeAnyway : tr.mergeThisOne}
          </button>
        )}
      </div>
      {note && <div className="error-banner">{note}</div>}
      {check.kind !== "idle" && (
        <div className={`compare-check check-${check.kind === "done" ? (checkPassed(check.result) ? "pass" : "fail") : check.kind}`}>
          <div className="compare-check-row">
            {check.kind === "running" && <span>{tr.runningCheck}</span>}
            {check.kind === "error" && <span title={check.message}>{tr.couldNotRun(check.message)}</span>}
            {check.kind === "done" && (
              <>
                <strong>{tr.checkResult(check.result.timedOut, check.result.exitCode)}</strong>
                <span>{formatDuration(check.result.durationMs)}</span>
                <button className="link-btn" onClick={() => setShowOutput((v) => !v)}>
                  {showOutput ? tr.hideOutput : tr.showOutput}
                </button>
              </>
            )}
          </div>
          {check.kind === "done" && showOutput && (
            <pre className="compare-check-output">{check.result.output || tr.noOutput}</pre>
          )}
        </div>
      )}
      <div className="view-switch">
        <button aria-pressed={working} className={working ? "active" : ""}
          onClick={() => { setScope("work"); setSelected(null); }}>
          {tr.uncommitted} ({pending.length})
        </button>
        {summary && <button aria-pressed={!working} className={!working ? "active" : ""}
          onClick={() => { setScope("base"); setSelected(null); }}>
          {tr.vsBase(summary.base)} ({changes.length})
        </button>}
      </div>
      <div className="compare-files">
        {rows.length === 0 ? (
          <div className="compare-empty">{working ? tr.workingTreeClean : tr.noCommittedYet}</div>
        ) : rows.map(c => (
          <button
            key={c.path}
            className={`change-row ${selected === c.path ? "active" : ""}`}
            onClick={() => { if (selected !== c.path) { setDiff(""); setSelected(c.path); } }}
            title={c.path}
          >
            <span className={`st-badge st-${c.status}`}>{c.status}</span>
            <span className="change-path">{c.path}</span>
          </button>
        ))}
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
          <div className="compare-empty">{selected ? tr.loading : tr.selectFileDiff}</div>
        )}
      </div>
    </section>
  );
}
