import { useState } from "react";
import { Columns2, RotateCw, Rows2, Search, X } from "lucide-react";

import type { SplitDirection, TerminalSessionInfo } from "../../../shared/types";

interface TerminalTabStripProps {
  tabs: TerminalSessionInfo[];
  activeSessionId: string | null;
  effectiveSplitId: string | null;
  splitDirection: SplitDirection;
  unreadIds: Set<string>;
  searchOpen: boolean;
  onSelectSession: (sessionId: string) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  onRestartSession: (sessionId: string) => void;
  onCloseSession: (sessionId: string) => void;
  onToggleSearch: () => void;
  onToggleSplit: () => void;
  onToggleSplitDirection: () => void;
}

export function TerminalTabStrip({
  tabs,
  activeSessionId,
  effectiveSplitId,
  splitDirection,
  unreadIds,
  searchOpen,
  onSelectSession,
  onRenameSession,
  onRestartSession,
  onCloseSession,
  onToggleSearch,
  onToggleSplit,
  onToggleSplitDirection,
}: TerminalTabStripProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState("");

  const commitRename = (sessionId: string) => {
    const clean = titleDraft.trim();
    setEditingId(null);
    if (clean) onRenameSession(sessionId, clean);
  };

  return (
    <div className="tab-strip">
      <div className="tab-list">
        {tabs.map((tab) => {
          const active = tab.id === activeSessionId;
          const isSplit = tab.id === effectiveSplitId;
          const hasUnread = !active && !isSplit && unreadIds.has(tab.id);
          const isEditing = editingId === tab.id;
          return (
            <div
              key={tab.id}
              className={`term-tab ${active ? "active" : ""} ${isSplit ? "split-active" : ""}`}
              onClick={() => onSelectSession(tab.id)}
              onDoubleClick={() => {
                setEditingId(tab.id);
                setTitleDraft(tab.title);
              }}
              title="Double-click to rename tab"
            >
              <span
                className={`status-dot ${hasUnread ? "unread" : tab.running ? "live" : ""}`}
              />
              {isEditing ? (
                <input
                  autoFocus
                  className="tab-rename-input"
                  value={titleDraft}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onBlur={() => commitRename(tab.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename(tab.id);
                    else if (e.key === "Escape") setEditingId(null);
                  }}
                />
              ) : (
                <span>{tab.title}</span>
              )}
              {isSplit && <span className="split-tag">split</span>}
              {!tab.running && (
                <button
                  className="tab-close"
                  title="Restart exited session"
                  onClick={(e) => {
                    e.stopPropagation();
                    onRestartSession(tab.id);
                  }}
                >
                  <RotateCw size={11} />
                </button>
              )}
              <button
                className="tab-close"
                title="Close tab (Ctrl+Shift+W)"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseSession(tab.id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <button
          className={`icon-btn split-toggle ${searchOpen ? "active" : ""}`}
          onClick={onToggleSearch}
          title="Find in terminal (Ctrl+F)"
        >
          <Search size={13} />
        </button>
        {effectiveSplitId && (
          <button
            className="icon-btn split-toggle"
            onClick={onToggleSplitDirection}
            title={
              splitDirection === "horizontal"
                ? "Switch to top/bottom split"
                : "Switch to left/right split"
            }
          >
            {splitDirection === "horizontal" ? <Rows2 size={13} /> : <Columns2 size={13} />}
          </button>
        )}
        <button
          className={`icon-btn split-toggle ${effectiveSplitId ? "active" : ""}`}
          onClick={onToggleSplit}
          title={
            effectiveSplitId
              ? "Close split pane (Ctrl+Shift+\\)"
              : "Split terminal (Ctrl+Shift+\\)"
          }
        >
          {splitDirection === "vertical" ? <Rows2 size={14} /> : <Columns2 size={14} />}
          <span>{effectiveSplitId ? "Unsplit" : "Split"}</span>
        </button>
      </div>
    </div>
  );
}
