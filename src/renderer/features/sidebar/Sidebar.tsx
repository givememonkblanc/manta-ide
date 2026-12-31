import { parseFanoutBranch } from "../../../shared/fanout";
import { Folder, FolderGit2, FolderPlus, GitBranch, Plus, RefreshCw, Split, Trash2, X } from "lucide-react";

import type { FanoutGroup } from "../../../shared/fanout";

import type { RepoState, TerminalSessionInfo, WorktreeInfo } from "../../../shared/types";
import type { WorktreeStatus } from "../../../shared/worktreeStatus";
import { getStrings, type UiLang } from "../../i18n";

interface SidebarProps {
  width: number;
  repos: RepoState[];
  activeWorktree: string | null;
  sessions: TerminalSessionInfo[];
  unreadIds: Set<string>;
  statuses: Map<string, WorktreeStatus>;
  statusCounts: Record<WorktreeStatus, number>;
  fanoutGroups: FanoutGroup[];
  openingFolder?: boolean;
  lang?: UiLang;
  onOpenFanout: (repo: RepoState) => void;
  onOpenCompare: (group: FanoutGroup) => void;
  onSelectWorktree: (worktreePath: string) => void;
  onAddRepo: () => void;
  onRemoveRepo: (repoPath: string) => void;
  onOpenNewWorktree: (repo: RepoState) => void;
  onRequestRemoveWorktree: (repoPath: string, worktree: WorktreeInfo) => void;
  onRefresh: () => void;
}

export function Sidebar({
  width,
  repos,
  activeWorktree,
  sessions,
  unreadIds,
  statuses,
  statusCounts,
  fanoutGroups,
  openingFolder = false,
  lang = "en",
  onOpenFanout,
  onOpenCompare,
  onSelectWorktree,
  onAddRepo,
  onRemoveRepo,
  onOpenNewWorktree,
  onRequestRemoveWorktree,
  onRefresh,
}: SidebarProps) {
  const liveCountFor = (wtPath: string) =>
    sessions.filter((s) => s.worktreePath === wtPath && s.running).length;
  const hasUnreadFor = (wtPath: string) =>
    sessions.some((s) => s.worktreePath === wtPath && unreadIds.has(s.id));

  const s = getStrings(lang);

  return (
    <aside className="sidebar" style={{ width }}>
      <div className="sidebar-header">
        <div className="brand">

          <span>Manta IDE</span>
        </div>
        <div className="repo-actions">
          <button className="icon-btn" onClick={onRefresh} title={s.refreshReposTitle}>
            <RefreshCw size={14} />
          </button>
          <button
            className="icon-btn"
            disabled={openingFolder}
            onClick={onAddRepo}
            title={s.addRepoTitle}
          >
            <FolderPlus size={14} />
            <span>{s.addShort}</span>
          </button>
        </div>
      </div>

      {(statusCounts.waiting > 0 || statusCounts.working > 0 || statusCounts.failed > 0) && (
        <div className="status-board" aria-live="polite">
          {statusCounts.waiting > 0 && (
            <span className="status-chip status-waiting">{s.statusWaiting(statusCounts.waiting)}</span>
          )}
          {statusCounts.failed > 0 && (
            <span className="status-chip status-failed">{s.statusFailed(statusCounts.failed)}</span>
          )}
          {statusCounts.working > 0 && (
            <span className="status-chip status-working">{s.statusWorking(statusCounts.working)}</span>
          )}
        </div>
      )}

      <div className="sidebar-body">
        {repos.length === 0 && (
          <div className="empty-stage" style={{ height: "auto", padding: "32px 12px" }}>
            <p style={{ margin: 0 }}>{s.sidebarEmpty}</p>
            <button className="preset-btn primary" disabled={openingFolder} onClick={onAddRepo}>
              <FolderPlus size={14} />{" "}
              {openingFolder ? s.openingFolder : s.openFolder}
            </button>
          </div>
        )}

        {repos.map((repo) => (
          <div key={repo.path} className="repo-group">
            <div className="repo-header">
              <div className="repo-title" title={repo.path}>
                {repo.isGit ? <FolderGit2 size={13} /> : <Folder size={13} />}
                <span>{repo.name}</span>
              </div>
              <div className="repo-actions">
                {repo.isGit && (
                  <button
                    className="icon-btn"
                    style={{ padding: "2px 5px" }}
                    onClick={() => onOpenNewWorktree(repo)}
                    title={s.newWorktreeTitle}
                  >
                    <Plus size={13} />
                  </button>
                )}
                {repo.isGit && (
                  <button
                    className="icon-btn"
                    style={{ padding: "2px 5px" }}
                    onClick={() => onOpenFanout(repo)}
                    title={s.fanoutTitle}
                  >
                    <Split size={13} />
                  </button>
                )}
                <button
                  className="icon-btn"
                  style={{ padding: "2px 5px" }}
                  onClick={() => onRemoveRepo(repo.path)}
                  title={s.removeRepoTitle}
                  aria-label={s.removeRepoTitle}
                >
                  <X size={13} />
                </button>
              </div>
            </div>

            {fanoutGroups.some((g) => g.repoPath === repo.path) && (
              <div className="fanout-list">
                {fanoutGroups
                  .filter((g) => g.repoPath === repo.path)
                  .map((g) => (
                    <button
                      key={g.group}
                      className="fanout-row"
                      onClick={() => onOpenCompare(g)}
                      title={s.compareTitle}
                    >
                      <span className="fanout-name">⑂ {g.group}</span>
                      <span>{s.fanoutRow(g.members.length)}</span>
                    </button>
                  ))}
              </div>
            )}

            {repo.worktrees.map((wt) => {
              const isActive = wt.path === activeWorktree;
              const agent = parseFanoutBranch(wt.branch);
              const live = liveCountFor(wt.path);
              const unread = !isActive && hasUnreadFor(wt.path);
              const status = statuses.get(wt.path) ?? "idle";
              return (
                <div
                  key={wt.path}
                  className={`wt-card ${isActive ? "active" : ""}`}
                  role="button" tabIndex={0} aria-current={isActive ? "page" : undefined}
                  onKeyDown={e => {
                    if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault(); onSelectWorktree(wt.path);
                    }
                  }}
                  onClick={() => onSelectWorktree(wt.path)}
                >
                  <div className="wt-top">
                    <div className="wt-branch" title={wt.branch + " · " + wt.path}>
                      {agent ? (
                        <b className="agent-avatar" data-agent={agent.agentId.replace(/^chat-/, "")}>{agent.agentId.replace(/^chat-/, "").slice(0, 2).toUpperCase()}</b>
                      ) : repo.isGit ? (
                        <GitBranch size={13} color={isActive ? "#6e88ff" : "#8a8f98"} />
                      ) : (
                        <Folder size={13} color={isActive ? "#6e88ff" : "#8a8f98"} />
                      )}
                      <span>{agent ? agent.agentId.replace(/^chat-/, "") : wt.branch}</span>
                    </div>
                    {!wt.isMain && (
                      <button
                        className="wt-del"
                        title={s.removeWorktreeTitle}
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestRemoveWorktree(repo.path, wt);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                  <div className="wt-meta">
                    <span style={{ fontFamily: "var(--font-mono)" }}>
                      {agent ? agent.group : repo.isGit ? wt.head || "HEAD" : s.folderHint}
                    </span>
                    <div className="wt-badges">
                      {agent && status === "idle" && !unread && <span className="pill pill-main">{lang === "ko" ? "대기" : "Idle"}</span>}
                      {wt.isMain && repo.isGit && <span className="pill pill-main">{lang === "ko" ? "기본" : "Root"}</span>}
                      {wt.dirtyCount > 0 && (
                        <span className="pill pill-dirty">{wt.dirtyCount}M</span>
                      )}
                      {status !== "idle" && (
                        <span className={`pill wt-status status-${status}`}>
                          <span className="status-dot-mini" />
                          {s.statusLabel[status]}
                        </span>
                      )}
                      {unread && status === "idle" && <span className="pill pill-unread">{s.pillNew}</span>}
                      {live > 0 && <span className="pill pill-live">● {live}</span>}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </aside>
  );
}
