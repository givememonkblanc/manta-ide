import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Check,
  GitPullRequest,
  Minus,
  Plus,
  RotateCcw,
} from "lucide-react";

import type { GitChangeEntry } from "../../../../shared/types";
import { DiffViewer } from "./DiffViewer";

interface ChangesTabProps {
  worktreePath: string;
  isGit: boolean;
  refreshTick: number;
  onCountChange: (count: number) => void;
  onSendCommentToAgent: (comment: string) => void;
  onGitChanged: () => void;
}

export function ChangesTab({
  worktreePath,
  isGit,
  refreshTick,
  onCountChange,
  onSendCommentToAgent,
  onGitChanged,
}: ChangesTabProps) {
  const [changes, setChanges] = useState<GitChangeEntry[]>([]);
  const [selectedChange, setSelectedChange] = useState<string | null>(null);
  const [diffText, setDiffText] = useState("");
  const [commitMsg, setCommitMsg] = useState("");
  const [committing, setCommitting] = useState(false);

  const [prFormOpen, setPrFormOpen] = useState(false);
  const [prTitle, setPrTitle] = useState("");
  const [creatingPr, setCreatingPr] = useState(false);

  const [confirmDiscardPath, setConfirmDiscardPath] = useState<string | null>(null);
  const [gitFeedback, setGitFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedChange;

  const refresh = useCallback(async () => {
    if (!isGit) {
      setChanges([]);
      setDiffText("");
      onCountChange(0);
      return;
    }
    try {
      const st = await window.ide.gitStatus(worktreePath);
      setChanges(st);
      onCountChange(st.length);

      if (selectedRef.current) {
        const cur = selectedRef.current;
        if (st.some((c) => c.path === cur)) {
          const d = await window.ide.gitDiff(worktreePath, cur);
          setDiffText(d || "(No textual diff)");
        } else {
          setDiffText("(File is now clean)");
        }
      }
    } catch {
      setChanges([]);
      onCountChange(0);
    }
  }, [worktreePath, isGit, onCountChange]);

  useEffect(() => {
    setSelectedChange(null);
    setDiffText("");
    setGitFeedback(null);
    setPrFormOpen(false);
    setConfirmDiscardPath(null);
    void refresh();
  }, [worktreePath, isGit, refresh]);

  useEffect(() => {
    if (refreshTick > 0) void refresh();
  }, [refreshTick, refresh]);

  useEffect(() => {
    if (!isGit) return;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [isGit, refresh]);

  const openDiff = async (relPath: string) => {
    setSelectedChange(relPath);
    try {
      const d = await window.ide.gitDiff(worktreePath, relPath);
      setDiffText(d || "(No textual diff)");
    } catch (e) {
      setDiffText(`Error loading diff: ${String(e)}`);
    }
  };

  const runGitAction = async (fn: () => Promise<unknown>, okText?: string) => {
    setGitFeedback(null);
    try {
      await fn();
      if (okText) setGitFeedback({ ok: true, text: okText });
      await refresh();
      onGitChanged();
    } catch (e) {
      setGitFeedback({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  };

  const stagedCount = changes.filter((c) => c.staged).length;

  const handleCommit = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = commitMsg.trim();
    if (!msg) return;
    setCommitting(true);
    try {
      if (stagedCount === 0 && changes.length > 0) await window.ide.gitStage(worktreePath);
      await window.ide.gitCommit(worktreePath, msg);
      setCommitMsg("");
      setGitFeedback({ ok: true, text: `Committed: ${msg}` });
      await refresh();
      onGitChanged();
    } catch (err) {
      setGitFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setCommitting(false);
    }
  };

  const handleCreatePrSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = prTitle.trim();
    if (!title || creatingPr) return;
    setCreatingPr(true);
    try {
      const prUrl = await window.ide.gitCreatePr(worktreePath, title);
      setPrTitle("");
      setPrFormOpen(false);
      setGitFeedback({ ok: true, text: `PR created: ${prUrl}` });
    } catch (err) {
      setGitFeedback({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setCreatingPr(false);
    }
  };

  if (!isGit) {
    return (
      <div className="empty-stage" style={{ fontSize: 12 }}>
        Plain folder workspace — Git actions are disabled. Use the Files tab to browse & edit.
      </div>
    );
  }

  return (
    <div className="inspector-split">
      <div className="git-remote-bar">
        <button
          type="button"
          className="icon-btn"
          style={{ padding: "3px 7px", fontSize: 11.5 }}
          title="Git Pull (--ff-only)"
          onClick={() =>
            void runGitAction(async () => {
              const out = await window.ide.gitPull(worktreePath);
              setGitFeedback({ ok: true, text: out.split("\n")[0] || "Pulled" });
            })
          }
        >
          <ArrowDownToLine size={12} />
          <span>Pull</span>
        </button>
        <button
          type="button"
          className="icon-btn"
          style={{ padding: "3px 7px", fontSize: 11.5 }}
          title="Git Push (-u origin HEAD)"
          onClick={() =>
            void runGitAction(async () => {
              const out = await window.ide.gitPush(worktreePath);
              setGitFeedback({ ok: true, text: out.split("\n")[0] || "Pushed" });
            })
          }
        >
          <ArrowUpFromLine size={12} />
          <span>Push</span>
        </button>
        <button
          type="button"
          className="icon-btn"
          style={{ padding: "3px 7px", fontSize: 11.5 }}
          title="Create GitHub Pull Request (gh pr create)"
          onClick={() => setPrFormOpen((v) => !v)}
        >
          <GitPullRequest size={12} />
          <span>Create PR</span>
        </button>
      </div>

      {prFormOpen && (
        <form className="commit-box" onSubmit={(e) => void handleCreatePrSubmit(e)}>
          <input
            autoFocus
            className="commit-input"
            placeholder="Pull Request title..."
            value={prTitle}
            onChange={(e) => setPrTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") setPrFormOpen(false);
            }}
          />
          <button
            type="button"
            className="icon-btn"
            style={{ padding: "4px 7px", fontSize: 11 }}
            onClick={() => setPrFormOpen(false)}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="preset-btn primary"
            disabled={creatingPr || !prTitle.trim()}
            style={{ padding: "4px 9px", fontSize: 11 }}
          >
            {creatingPr ? "..." : "Create"}
          </button>
        </form>
      )}

      {changes.length > 0 && (
        <form className="commit-box" onSubmit={(e) => void handleCommit(e)}>
          <input
            className="commit-input"
            placeholder={
              stagedCount > 0
                ? `Commit message (${stagedCount} staged)...`
                : "Commit message (stages all if none staged)..."
            }
            value={commitMsg}
            onChange={(e) => setCommitMsg(e.target.value)}
          />
          <button
            type="button"
            className="icon-btn"
            title="Stage all changes"
            onClick={() => void runGitAction(() => window.ide.gitStage(worktreePath))}
          >
            <Plus size={13} />
          </button>
          <button
            type="submit"
            className="preset-btn primary"
            disabled={committing || !commitMsg.trim()}
            style={{ padding: "4px 10px" }}
          >
            <Check size={12} />
            <span>{committing ? "..." : "Commit"}</span>
          </button>
        </form>
      )}

      {gitFeedback && (
        <div className={`git-toast ${gitFeedback.ok ? "ok" : "err"}`}>
          <span>{gitFeedback.text}</span>
          <button
            style={{ border: "none", background: "transparent", color: "inherit" }}
            onClick={() => setGitFeedback(null)}
          >
            ✕
          </button>
        </div>
      )}

      <div className="inspector-list">
        {changes.length === 0 ? (
          <div style={{ padding: 12, color: "var(--ink-subtle)", fontSize: 12 }}>
            Working tree is clean.
          </div>
        ) : (
          changes.map((c) => {
            const confirming = confirmDiscardPath === c.path;
            return (
              <div
                key={c.path}
                className={`change-row ${selectedChange === c.path ? "active" : ""}`}
                onClick={() => void openDiff(c.path)}
                title={c.path}
              >
                <span className={`st-badge st-${c.status}`}>{c.status}</span>
                <span className="change-path">{c.path}</span>
                {c.staged && <span className="pill pill-live">S</span>}
                <div className="row-actions" onClick={(e) => e.stopPropagation()}>
                  {confirming ? (
                    <>
                      <button
                        className="preset-btn danger-btn"
                        style={{ padding: "1px 6px", fontSize: 10.5 }}
                        onClick={() => {
                          setConfirmDiscardPath(null);
                          void runGitAction(() => window.ide.gitDiscard(worktreePath, c.path));
                        }}
                      >
                        Discard
                      </button>
                      <button
                        className="row-act-btn"
                        title="Cancel"
                        onClick={() => setConfirmDiscardPath(null)}
                      >
                        ✕
                      </button>
                    </>
                  ) : (
                    <>
                      {(c.unstaged || c.untracked) && (
                        <button
                          className="row-act-btn"
                          title="Stage file"
                          onClick={() =>
                            void runGitAction(() => window.ide.gitStage(worktreePath, c.path))
                          }
                        >
                          <Plus size={12} />
                        </button>
                      )}
                      {c.staged && (
                        <button
                          className="row-act-btn"
                          title="Unstage file"
                          onClick={() =>
                            void runGitAction(() => window.ide.gitUnstage(worktreePath, c.path))
                          }
                        >
                          <Minus size={12} />
                        </button>
                      )}
                      {(c.unstaged || c.untracked) && (
                        <button
                          className="row-act-btn danger"
                          title="Discard changes"
                          onClick={() => setConfirmDiscardPath(c.path)}
                        >
                          <RotateCcw size={11} />
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      <DiffViewer
        key={selectedChange ?? "empty"}
        selectedChange={selectedChange}
        diffText={diffText}
        onSubmitComment={(lineIdx, diffLine, text) => {
          if (!selectedChange) return;
          onSendCommentToAgent(
            `[Review Comment] ${selectedChange} (diff line ${lineIdx + 1})\n> ${diffLine}\n${text}\n`,
          );
          setGitFeedback({ ok: true, text: `Sent review comment on ${selectedChange} to active agent` });
        }}
      />
    </div>
  );
}
