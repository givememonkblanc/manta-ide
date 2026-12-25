import { Folder, FolderGit2, FolderPlus, GitBranch, Plus, RefreshCw, Split, Trash2 } from "lucide-react";

import type { FanoutGroup } from "../../../shared/fanout";

import type { RepoState, TerminalSessionInfo, WorktreeInfo } from "../../../shared/types";
import { STATUS_LABEL, type WorktreeStatus } from "../../../shared/worktreeStatus";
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
          <img src="./manta-icon.png" alt="Manta" className="brand-icon" />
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
                    title="New Git Worktree"
                  >
                    <Plus size={13} />
                  </button>
                )}
                {repo.isGit && (
                  <button
                    className="icon-btn"
                    style={{ padding: "2px 5px" }}
                    onClick={() => onOpenFanout(repo)}
                    title="Fan out a task to several agents and compare the results"
                  >
                    <Split size={13} />
                  </button>
                )}
                <button
                  className="icon-btn"
                  style={{ padding: "2px 5px" }}
                  onClick={() => onRemoveRepo(repo.path)}
                  title="Remove repo from sidebar"
                >
                  <Trash2 size={12} />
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
                      title="Compare the results side by side"
                    >
                      <span className="fanout-name">⑂ {g.group}</span>
                      <span>{g.members.length} agents · Compare</span>
                    </button>
                  ))}
              </div>
            )}

            {repo.worktrees.map((wt) => {
              const isActive = wt.path === activeWorktree;
              const live = liveCountFor(wt.path);
              const unread = !isActive && hasUnreadFor(wt.path);
              const status = statuses.get(wt.path) ?? "idle";
              return (
                <div
                  key={wt.path}
                  className={`wt-card ${isActive ? "active" : ""}`}
                  onClick={() => onSelectWorktree(wt.path)}
                >
                  <div className="wt-top">
                    <div className="wt-branch" title={wt.path}>
                      {repo.isGit ? (
                        <GitBranch size={13} color={isActive ? "#6e88ff" : "#8a8f98"} />
                      ) : (
                        <Folder size={13} color={isActive ? "#6e88ff" : "#8a8f98"} />
                      )}
                      <span>{wt.branch}</span>
                    </div>
                    {!wt.isMain && (
                      <button
                        className="wt-del"
                        title="Remove worktree"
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
                      {repo.isGit ? wt.head || "HEAD" : "folder"}
                    </span>
                    <div className="wt-badges">
                      {wt.isMain && repo.isGit && <span className="pill pill-main">main</span>}
                      {wt.dirtyCount > 0 && (
                        <span className="pill pill-dirty">{wt.dirtyCount}M</span>
                      )}
                      {status !== "idle" && (
                        <span className={`pill wt-status status-${status}`}>
                          <span className="status-dot-mini" />
                          {STATUS_LABEL[status]}
                        </span>
                      )}
                      {unread && status === "idle" && <span className="pill pill-unread">new</span>}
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
