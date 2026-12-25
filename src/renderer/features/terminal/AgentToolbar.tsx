import { useEffect, useRef, useState } from "react";
import {
  GitBranch,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Search,
  Smartphone,
  Sparkles,
  Terminal,
} from "lucide-react";

import {
  AGENT_PRESETS,
  type AgentPresetId,
  type WorktreeInfo,
  type WorkspaceTask,
} from "../../../shared/types";

function compactHomePath(fullPath: string): string {
  return fullPath.replace(/^\/home\/[^/]+/, "~").replace(/^\/Users\/[^/]+/, "~");
}

export type StageMode = "chat" | "terminal";

interface AgentToolbarProps {
  worktree: WorktreeInfo | null;
  stageMode: StageMode;
  tasks: WorkspaceTask[];
  inspectorOpen: boolean;
  remoteRunning: boolean;
  onStageModeChange: (mode: StageMode) => void;
  onToggleInspector: () => void;
  /** Omitted when the host shell has no phone access; the Mobile button is then hidden. */
  onOpenRemote?: () => void;
  onOpenQuickSearch: () => void;
  onRunTask: (task: WorkspaceTask) => void;
  onSpawnPreset: (preset: AgentPresetId) => void;
}

export function AgentToolbar({
  worktree,
  stageMode,
  tasks,
  inspectorOpen,
  remoteRunning,
  onStageModeChange,
  onToggleInspector,
  onOpenRemote,
  onOpenQuickSearch,
  onRunTask,
  onSpawnPreset,
}: AgentToolbarProps) {
  const [tasksOpen, setTasksOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!tasksOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setTasksOpen(false);
      }
    };
    window.addEventListener("mousedown", onDocClick);
    return () => window.removeEventListener("mousedown", onDocClick);
  }, [tasksOpen]);

  return (
    <header className="toolbar">
      <div className="toolbar-wt">
        {worktree ? (
          <>
            <span className="toolbar-branch">
              <GitBranch size={12} color="var(--primary-hover)" />
              {worktree.branch}
            </span>
            <span className="toolbar-path" title={worktree.path}>
              {compactHomePath(worktree.path)}
            </span>
          </>
        ) : (
          <span className="toolbar-path">Select or add a repository worktree</span>
        )}
      </div>

      <div className="preset-bar">
        <div className="seg-group" style={{ marginRight: 4 }}>
          <button
            className={`seg-btn ${stageMode === "chat" ? "active" : ""}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
            onClick={() => onStageModeChange("chat")}
          >
            <MessageSquare size={12} />
            <span>Chat</span>
          </button>
          <button
            className={`seg-btn ${stageMode === "terminal" ? "active" : ""}`}
            style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
            onClick={() => onStageModeChange("terminal")}
          >
            <Terminal size={12} />
            <span>Terminal</span>
          </button>
        </div>

        {worktree && stageMode === "terminal" && (
          <div className="preset-strip">
            {AGENT_PRESETS.map((preset) => (
              <button
                key={preset.id}
                className={`preset-btn ${preset.id === "manta-native" ? "primary" : ""}`}
                title={preset.description}
                onClick={() => onSpawnPreset(preset.id)}
              >
                {preset.id === "shell" ? <Terminal size={13} /> : <Sparkles size={13} />}
                <span>{preset.shortLabel}</span>
              </button>
            ))}
          </div>
        )}

        {worktree && tasks.length > 0 && (
          <div className="task-menu-wrap" ref={menuRef}>
            <button
              className={`icon-btn ${tasksOpen ? "split-toggle active" : ""}`}
              style={{ marginBottom: 0 }}
              title="Run project tasks (package.json / Cargo / Makefile / manta.json)"
              onClick={() => setTasksOpen((v) => !v)}
            >
              <Play size={13} />
              <span>Tasks</span>
            </button>
            {tasksOpen && (
              <div className="task-popover">
                <div className="task-popover-head">Workspace Tasks</div>
                {tasks.map((t) => (
                  <button
                    key={`${t.source}:${t.name}`}
                    className="task-row"
                    onClick={() => {
                      setTasksOpen(false);
                      onRunTask(t);
                    }}
                  >
                    <span className="task-name">{t.name}</span>
                    <span className="task-src">{t.source}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {worktree && (
          <button
            className="icon-btn"
            onClick={onOpenQuickSearch}
            title="Quick Open / Cross-file Search (Ctrl+P / Ctrl+Shift+F)"
          >
            <Search size={14} />
          </button>
        )}

        {onOpenRemote && (
          <button
            className={`icon-btn ${remoteRunning ? "split-toggle active" : ""}`}
            style={{ marginBottom: 0 }}
            onClick={onOpenRemote}
            title="Manta Remote — Control agents from your phone (Hapi mode)"
          >
            <span className={`status-dot ${remoteRunning ? "live" : ""}`} />
            <Smartphone size={13} />
            <span>Mobile</span>
          </button>
        )}

        <button
          className="icon-btn"
          onClick={onToggleInspector}
          title={inspectorOpen ? "Hide Inspector (Ctrl+Shift+I)" : "Show Inspector (Ctrl+Shift+I)"}
        >
          {inspectorOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
        </button>
      </div>
    </header>
  );
}
