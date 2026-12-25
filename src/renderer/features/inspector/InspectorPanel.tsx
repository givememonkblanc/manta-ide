import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";

import { EmbeddedTab } from "./embedded/EmbeddedTab";
import type { InspectorTabId, TerminalSessionInfo } from "../../../shared/types";
import { ChangesTab } from "./changes/ChangesTab";
import { DevicesTab } from "./devices/DevicesTab";
import { FilesTab } from "./files/FilesTab";
import { PreviewTab } from "./preview/PreviewTab";

interface InspectorPanelProps {
  width: number;
  worktreePath: string | null;
  isGit: boolean;
  activeTab: InspectorTabId;
  previewUrl: string;
  fileJumpTarget?: { relPath: string; line?: number; nonce: number } | null;
  onTabChange: (tab: InspectorTabId) => void;
  onPreviewUrlChange: (url: string) => void;
  onSendCommentToAgent: (comment: string) => void;
  onGitChanged: () => void;
  onWorktreeMerged: (worktreePath: string, cleaned: boolean) => void;
  onEmbeddedSession: (session: TerminalSessionInfo) => void;
}

export function InspectorPanel({
  width,
  worktreePath,
  isGit,
  activeTab,
  previewUrl,
  fileJumpTarget,
  onTabChange,
  onPreviewUrlChange,
  onSendCommentToAgent,
  onGitChanged,
  onWorktreeMerged,
  onEmbeddedSession,
}: InspectorPanelProps) {
  const caps = window.ide.capabilities;
  const [changeCount, setChangeCount] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  // A layout saved by another shell may restore a tab this shell does not provide.
  useEffect(() => {
    if ((activeTab === "devices" && !caps.hub) || (activeTab === "embedded" && !caps.embedded)) {
      onTabChange("changes");
    }
  }, [activeTab, caps.hub, caps.embedded, onTabChange]);

  return (
    <aside className="inspector" style={{ width }}>
      <div className="inspector-tabs">
        <div className="seg-group">
          <button
            className={`seg-btn ${activeTab === "changes" ? "active" : ""}`}
            onClick={() => onTabChange("changes")}
          >
            {changeCount > 0 ? `Changes (${changeCount})` : "Changes"}
          </button>
          <button
            className={`seg-btn ${activeTab === "files" ? "active" : ""}`}
            onClick={() => onTabChange("files")}
          >
            Files
          </button>
          <button
            className={`seg-btn ${activeTab === "preview" ? "active" : ""}`}
            onClick={() => onTabChange("preview")}
          >
            Preview
          </button>
          {caps.hub && (
            <button
              className={`seg-btn ${activeTab === "devices" ? "active" : ""}`}
              onClick={() => onTabChange("devices")}
            >
              Devices
            </button>
          )}
          {caps.embedded && (
            <button
              className={`seg-btn ${activeTab === "embedded" ? "active" : ""}`}
              onClick={() => onTabChange("embedded")}
            >
              Embedded
            </button>
          )}
        </div>
        <button
          className="icon-btn"
          onClick={() => setRefreshTick((t) => t + 1)}
          title="Refresh inspector"
        >
          <RefreshCw size={13} />
        </button>
      </div>

      {activeTab === "devices" ? (
        <DevicesTab />
      ) : activeTab === "preview" ? (
        <PreviewTab url={previewUrl} onUrlChange={onPreviewUrlChange} />
      ) : !worktreePath ? (
        <div className="empty-stage" style={{ fontSize: 12 }}>
          No active worktree selected.
        </div>
      ) : activeTab === "embedded" ? (
        <EmbeddedTab key={worktreePath} dir={worktreePath} refreshTick={refreshTick} onSession={onEmbeddedSession} />
      ) : activeTab === "changes" ? (
        <ChangesTab
          worktreePath={worktreePath}
          isGit={isGit}
          refreshTick={refreshTick}
          onCountChange={setChangeCount}
          onSendCommentToAgent={onSendCommentToAgent}
          onGitChanged={onGitChanged}
          onWorktreeMerged={onWorktreeMerged}
        />
      ) : (
        <FilesTab
          worktreePath={worktreePath}
          refreshTick={refreshTick}
          jumpTarget={fileJumpTarget}
          onFileSaved={onGitChanged}
        />
      )}
    </aside>
  );
}
