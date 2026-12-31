import { useEffect, useRef, useState } from "react";
import {
  ClipboardList,
  GitBranch,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Search,
  Sparkles,
  Terminal,
} from "lucide-react";

import {
  AGENT_PRESETS,
  type AgentPresetId,
  type WorktreeInfo,
  type WorkspaceTask,
} from "../../../shared/types";
import { getStrings, type UiLang } from "../../i18n";
import { portalStrings } from "../portal/strings";

function compactHomePath(fullPath: string): string {
  return fullPath.replace(/^\/home\/[^/]+/, "~").replace(/^\/Users\/[^/]+/, "~");
}

export type StageMode = "chat" | "terminal";

interface AgentToolbarProps {
  worktree: WorktreeInfo | null;
  stageMode: StageMode;
  tasks: WorkspaceTask[];
  inspectorOpen: boolean;
  lang: UiLang;
  onToggleLang: () => void;
  onStageModeChange: (mode: StageMode) => void;
  onToggleInspector: () => void;
  onOpenQuickSearch: () => void;
  onRunTask: (task: WorkspaceTask) => void;
  onSpawnPreset: (preset: AgentPresetId) => void;
  /** Agents are started by an order, not from here: only a shell can be opened. */
  ordersFirst?: boolean;
  onNewOrder?: () => void;
}

export function AgentToolbar({
  worktree,
  stageMode,
  tasks,
  inspectorOpen,
  lang,
  onToggleLang,
  onStageModeChange,
  onToggleInspector,
  onOpenQuickSearch,
  onRunTask,
  onSpawnPreset,
  ordersFirst = false,
  onNewOrder,
}: AgentToolbarProps) {
  const ps = portalStrings(lang);
  const s = getStrings(lang);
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
              {compactHomePath(worktree.path).split(/[\\/]/).pop()}
            </span>
          </>
        ) : (
          <span className="toolbar-path">{s.toolbarEmpty}</span>
        )}
      </div>

      <div className="preset-bar">
        {worktree && !ordersFirst && (
          <div className="seg-group" style={{ marginRight: 4 }}>
            <button
              className={`seg-btn ${stageMode === "chat" ? "active" : ""}`}
              style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
              onClick={() => onStageModeChange("chat")}
            >
              <MessageSquare size={12} />
              <span>{s.chatTab}</span>
            </button>
            <button
              className={`seg-btn ${stageMode === "terminal" ? "active" : ""}`}
              style={{ display: "inline-flex", alignItems: "center", gap: 5 }}
              onClick={() => onStageModeChange("terminal")}
            >
              <Terminal size={12} />
              <span>{s.terminalTab}</span>
            </button>
          </div>
        )}

        {worktree && stageMode === "terminal" && (
          <div className="preset-strip">
            {AGENT_PRESETS.filter((p) => !ordersFirst || p.id === "shell").map((preset) => (
              <button
                key={preset.id}
                className={`preset-btn ${preset.id === "manta-native" ? "primary" : ""}`}
                title={s.presetDescription[preset.id]}
                onClick={() => onSpawnPreset(preset.id)}
              >
                {preset.id === "shell" ? <Terminal size={13} /> : <Sparkles size={13} />}
                <span>{preset.shortLabel}</span>
              </button>
            ))}
            {ordersFirst && onNewOrder && (
              <button className="preset-btn primary" title={ps.agentViaOrder} onClick={onNewOrder}>
                <ClipboardList size={13} />
                <span>{ps.newOrder}</span>
              </button>
            )}
          </div>
        )}

        {worktree && tasks.length > 0 && (
          <div className="task-menu-wrap" ref={menuRef}>
            <button
              className={`icon-btn ${tasksOpen ? "split-toggle active" : ""}`}
              style={{ marginBottom: 0 }}
              title={s.tasksTitle}
              onClick={() => setTasksOpen((v) => !v)}
            >
              <Play size={13} />
              <span>{s.tasksTab}</span>
            </button>
            {tasksOpen && (
              <div className="task-popover">
                <div className="task-popover-head">{s.tasksHead}</div>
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
            title={s.quickSearchTitle}
          >
            <Search size={14} />
          </button>
        )}

        <button
          className="icon-btn"
          onClick={onToggleLang}
          title={s.toggleLangTitle}
          style={{ fontSize: 11, fontWeight: 600 }}
        >
          {lang === "ko" ? "EN" : "한국어"}
        </button>

        {worktree && (
          <button
            className="icon-btn"
            onClick={onToggleInspector}
            title={inspectorOpen ? s.hideInspector : s.showInspector}
          >
            {inspectorOpen ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </button>
        )}
      </div>
    </header>
  );
}
