import { useRef, useState } from "react";
import { RefreshCw } from "lucide-react";

import type { InspectorTabId } from "../../../shared/types";
import { getStrings, type UiLang } from "../../i18n";
import { ChangesTab } from "./changes/ChangesTab";
import { FilesTab } from "./files/FilesTab";
import { PreviewTab } from "./preview/PreviewTab";
import { ThoughtsTab } from "./thoughts/ThoughtsTab";
import type { ThoughtRecord } from "../../../shared/thoughts";
import type { ProjectStatus } from "../../../shared/api";

interface InspectorPanelProps {
  width: number;
  onDock: (left: boolean) => void;
  worktreePath: string | null;
  isGit: boolean;
  activeTab: InspectorTabId;
  previewUrl: string;
  fileJumpTarget?: { relPath: string; line?: number; nonce: number } | null;
  lang?: UiLang;
  thoughts?: ThoughtRecord[];
  thoughtsUnavailable?: string | null;
  projectStatus?: ProjectStatus | null;
  pendingCount?: number;
  onDecideProposal?: (scope: "project" | "global", file: string, approve: boolean) => void;
  onTabChange: (tab: InspectorTabId) => void;
  onPreviewUrlChange: (url: string) => void;
  onSendCommentToAgent: (comment: string) => void;
  onGitChanged: () => void;
  onWorktreeMerged: (worktreePath: string, cleaned: boolean) => void;
}

export function InspectorPanel({
  width, onDock,
  worktreePath,
  isGit,
  activeTab,
  previewUrl,
  fileJumpTarget,
  lang = "en",
  thoughts = [],
  thoughtsUnavailable = null,
  projectStatus = null,
  pendingCount = 0,
  onDecideProposal,
  onTabChange,
  onPreviewUrlChange,
  onSendCommentToAgent,
  onGitChanged,
  onWorktreeMerged,
}: InspectorPanelProps) {
  const start = useRef<number | null>(null);
  const [changeCount, setChangeCount] = useState(0);
  const [refreshTick, setRefreshTick] = useState(0);

  return (
    <aside className="inspector" style={{ width }}>
      <div className="inspector-tabs"
        onPointerDown={e => {
          if (e.button !== 0 || (e.target as Element).closest("button")) return;
          start.current = e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onLostPointerCapture={() => { start.current = null; }}
        onPointerUp={e => {
          if (start.current === null || Math.abs(start.current - e.clientX) < 20) return;
          const rect = e.currentTarget.closest(".work-area")?.getBoundingClientRect();
          if (rect) onDock(e.clientX < rect.left + rect.width / 2);
        }}>
        <div className="seg-group">
          {isGit && <button
            className={`seg-btn ${activeTab === "changes" ? "active" : ""}`}
            onClick={() => onTabChange("changes")}
          >
            {changeCount > 0 ? `${getStrings(lang).changesTab} (${changeCount})` : getStrings(lang).changesTab}
          </button>}
          <button
            className={`seg-btn ${activeTab === "files" ? "active" : ""}`}
            onClick={() => onTabChange("files")}
          >
            {getStrings(lang).filesTab}
          </button>
          <button
            className={`seg-btn ${activeTab === "preview" ? "active" : ""}`}
            onClick={() => onTabChange("preview")}
          >
            {getStrings(lang).previewTab}
          </button>
          <button
            className={`seg-btn ${activeTab === "thoughts" ? "active" : ""}`}
            onClick={() => onTabChange("thoughts")}
          >
            {getStrings(lang).statusTab}
            {pendingCount > 0 && <span className="tab-badge">{pendingCount}</span>}
          </button>
        </div>
        <button
          className="icon-btn"
          onClick={() => setRefreshTick((t) => t + 1)}
          title={getStrings(lang).refreshInspector}
        >
          <RefreshCw size={13} />
        </button>
      </div>

      {activeTab === "preview" ? (
        <PreviewTab url={previewUrl} onUrlChange={onPreviewUrlChange} />
      ) : activeTab === "thoughts" ? (
        <ThoughtsTab
          records={thoughts}
          unavailable={thoughtsUnavailable}
          status={projectStatus}
          onDecide={onDecideProposal}
        />
      ) : !worktreePath ? (
        <div className="empty-stage" style={{ fontSize: 12 }}>
          {getStrings(lang).noActiveWorktree}
        </div>
      ) : activeTab === "changes" && isGit ? (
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
        <FilesTab key={worktreePath}
          worktreePath={worktreePath}
          refreshTick={refreshTick}
          jumpTarget={fileJumpTarget}
          onFileSaved={onGitChanged}
        />
      )}
    </aside>
  );
}
