import { useCallback, useEffect, useMemo, useState } from "react";

import {
  AGENT_PRESETS,
  type InspectorTabId,
  type RemoteServerStatus,
  type RepoState,
  type SharedMediaItem,
  type SplitDirection,
  type WorktreeInfo,
} from "../shared/types";
import { ChatPane } from "./features/chat/ChatPane";
import { InspectorPanel } from "./features/inspector/InspectorPanel";
import { CommandPalette, type PaletteCommand } from "./features/modals/CommandPalette";
import { DeleteWorktreeModal } from "./features/modals/DeleteWorktreeModal";
import { CompareModal } from "./features/fanout/CompareModal";
import { FanoutModal } from "./features/fanout/FanoutModal";
import { UndoMergeBar } from "./features/modals/UndoMergeBar";
import { EnvironmentModal } from "./features/modals/EnvironmentModal";
import { environmentVerdict } from "../shared/environment";
import { NewWorktreeModal } from "./features/modals/NewWorktreeModal";
import { QuickOpenModal, type QuickOpenMode } from "./features/modals/QuickOpenModal";
import { RemoteModal } from "./features/remote/RemoteModal";
import { Sidebar } from "./features/sidebar/Sidebar";
import { AgentToolbar, type StageMode } from "./features/terminal/AgentToolbar";
import { TerminalPane } from "./features/terminal/TerminalPane";
import { collectFanoutGroups } from "../shared/fanout";
import { useWorktreeStatus } from "./hooks/useWorktreeStatus";
import { useChatState } from "./hooks/useChatState";
import { useIdeShortcuts } from "./hooks/useIdeShortcuts";
import { usePaneResize } from "./hooks/usePaneResize";
import { useWorkspaceState } from "./hooks/useWorkspaceState";

export function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [stageMode, setStageMode] = useState<StageMode>("chat");
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>("changes");
  const [previewUrl, setPreviewUrl] = useState("http://localhost:3000/");
  const [splitDirection, setSplitDirection] = useState<SplitDirection>("horizontal");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [remoteModalOpen, setRemoteModalOpen] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState<RemoteServerStatus>({
    running: false,
    port: 0,
    localUrl: "",
    tailscaleUrl: null,
    token: "",
    mediaCount: 0,
  });
  const [sharedMedia, setSharedMedia] = useState<SharedMediaItem[]>([]);
  const [mediaToast, setMediaToast] = useState<SharedMediaItem | null>(null);
  const [quickOpenMode, setQuickOpenMode] = useState<QuickOpenMode | null>(null);

  const refreshMedia = useCallback(() => {
    void window.ide
      .mediaList()
      .then(setSharedMedia)
      .catch(() => {});
  }, []);

  useEffect(() => {
    void window.ide
      .remoteStatus()
      .then(setRemoteStatus)
      .catch(() => {});
    refreshMedia();
    return window.ide.onMediaAdded((item) => {
      setSharedMedia((prev) => [...prev.slice(-49), item]);
      setMediaToast(item);
    });
  }, [refreshMedia]);
  const [fileJumpTarget, setFileJumpTarget] = useState<{
    relPath: string;
    line?: number;
    nonce: number;
  } | null>(null);

  const [modalRepo, setModalRepo] = useState<RepoState | null>(null);
  const [envOpen, setEnvOpen] = useState(false);
  const [fanoutRepo, setFanoutRepo] = useState<RepoState | null>(null);
  const [compareKey, setCompareKey] = useState<{ repoPath: string; group: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    repoPath: string;
    worktree: WorktreeInfo;
  } | null>(null);

  const pane = usePaneResize(266, 440);
  const ws = useWorkspaceState({
    sidebarWidth: pane.sidebarWidth,
    inspectorWidth: pane.inspectorWidth,
    setSidebarWidth: pane.setSidebarWidth,
    setInspectorWidth: pane.setInspectorWidth,
    inspectorTab,
    setInspectorTab,
    previewUrl,
    setPreviewUrl,
    splitDirection,
    setSplitDirection,
    onOpenPreview: () => {
      setInspectorOpen(true);
      setInspectorTab("preview");
    },
  });

  const chat = useChatState(ws.activeWorktreePath);
  const wtStatus = useWorktreeStatus({
    repos: ws.repos,
    sessions: ws.sessions,
    threads: chat.threads,
    activeWorktreePath: ws.activeWorktreePath,
    onFocusWorktree: ws.setActiveWorktreePath,
  });

  useIdeShortcuts({
    activeSessionId: ws.activeSessionId,
    onTogglePalette: () => setPaletteOpen((v) => !v),
    onOpenQuickFiles: () => {
      if (ws.activeWorktreePath) setQuickOpenMode("files");
    },
    onOpenQuickGrep: () => {
      if (ws.activeWorktreePath) setQuickOpenMode("text");
    },
    onSpawnDefaultAgent: () => void ws.spawnPreset("manta-native"),
    onCloseActiveSession: (id) => void ws.closeSession(id),
    onToggleSidebar: () => setSidebarOpen((v) => !v),
    onToggleInspector: () => setInspectorOpen((v) => !v),
    onToggleSplit: () => void ws.toggleSplit(),
  });

  // First launch only: surface a missing git or a machine with no agent CLI, instead of failing later.
  useEffect(() => {
    const KEY = "manta.envChecked";
    try {
      if (localStorage.getItem(KEY)) return;
    } catch {
      return;
    }
    void window.ide
      .checkEnvironment()
      .then((report) => {
        try {
          localStorage.setItem(KEY, "1");
        } catch {
          /* private mode: just show it again next time */
        }
        if (environmentVerdict(report).needsAttention) setEnvOpen(true);
      })
      .catch(() => {});
  }, []);

  const fanoutGroups = useMemo(() => collectFanoutGroups(ws.repos), [ws.repos]);
  const compareGroup = compareKey
    ? (fanoutGroups.find((g) => g.repoPath === compareKey.repoPath && g.group === compareKey.group) ?? null)
    : null;

  const paletteCommands: PaletteCommand[] = useMemo(() => {
    const list: PaletteCommand[] = AGENT_PRESETS.map((preset) => ({
      id: `spawn-${preset.id}`,
      group: "Agent",
      label: `Launch ${preset.label}`,
      hint: preset.shortLabel,
      run: () => void ws.spawnPreset(preset.id),
    }));

    const openTab = (tab: InspectorTabId) => () => {
      setInspectorOpen(true);
      setInspectorTab(tab);
    };

    list.push(
      {
        id: "mode-chat",
        group: "View",
        label: "Switch to Web Chat Mode",
        run: () => setStageMode("chat"),
      },
      {
        id: "mode-terminal",
        group: "View",
        label: "Switch to Terminal PTY Mode",
        run: () => setStageMode("terminal"),
      },
      {
        id: "environment-check",
        group: "Help",
        label: "Check Environment (git, agent CLIs)",
        run: () => setEnvOpen(true),
      },
      {
        id: "quick-open-files",
        group: "Search",
        label: "Quick Open File...",
        hint: "Ctrl+P",
        run: () => {
          if (ws.activeWorktreePath) setQuickOpenMode("files");
        },
      },
      {
        id: "quick-open-grep",
        group: "Search",
        label: "Search Text Across Files...",
        hint: "Ctrl+Shift+F",
        run: () => {
          if (ws.activeWorktreePath) setQuickOpenMode("text");
        },
      },
      {
        id: "split-pane",
        group: "View",
        label: ws.splitSessionId ? "Unsplit Terminal" : "Split Terminal",
        hint: "Ctrl+Shift+\\",
        run: () => void ws.toggleSplit(),
      },
      {
        id: "split-dir",
        group: "View",
        label:
          splitDirection === "horizontal"
            ? "Switch Split to Top / Bottom"
            : "Switch Split to Left / Right",
        run: () => setSplitDirection((d) => (d === "horizontal" ? "vertical" : "horizontal")),
      },
      { id: "tab-changes", group: "Inspector", label: "Open Git Changes & Diff", run: openTab("changes") },
      { id: "tab-files", group: "Inspector", label: "Open Workspace Files & Editor", run: openTab("files") },
      { id: "tab-preview", group: "Inspector", label: "Open Embedded Web Preview", run: openTab("preview") },
      { id: "toggle-sidebar", group: "View", label: "Toggle Sidebar", hint: "Ctrl+Shift+B", run: () => setSidebarOpen((v) => !v) },
      { id: "toggle-inspector", group: "View", label: "Toggle Right Inspector", hint: "Ctrl+Shift+I", run: () => setInspectorOpen((v) => !v) },
      { id: "add-repo", group: "Workspace", label: "Add Git Repository or Folder...", run: () => void ws.addRepo() },
    );

    // Entry points for features the host shell does not provide are left out entirely.
    const caps = window.ide.capabilities;
    if (caps.remote) {
      list.push({
        id: "open-remote",
        group: "Mobile",
        label: remoteStatus.running
          ? "Manage Manta Remote (Phone Access ON)"
          : "Start Manta Remote (Hapi Mobile Mode)...",
        run: () => setRemoteModalOpen(true),
      });
    }
    if (caps.embedded) {
      list.push({ id: "tab-embedded", group: "Extensions", label: "Embedded · PlatformIO (ESP32 / STM32)", run: openTab("embedded") });
    }
    if (caps.hub) {
      list.push({ id: "tab-devices", group: "Inspector", label: "Open Remote Devices (manta-hub)", run: openTab("devices") });
    }

    for (const task of ws.tasks) {
      list.push({
        id: `task-${task.source}-${task.name}`,
        group: "Task",
        label: `Run ${task.name}`,
        hint: task.source,
        run: () => void ws.runTask(task),
      });
    }

    for (const repo of ws.repos) {
      if (repo.isGit) {
        list.push({
          id: `new-wt-${repo.path}`,
          group: "Worktree",
          label: `New Git Worktree in ${repo.name}...`,
          run: () => setModalRepo(repo),
        });
        list.push({
          id: `fanout-${repo.path}`,
          group: "Worktree",
          label: `Fan out a task to several agents in ${repo.name}...`,
          run: () => setFanoutRepo(repo),
        });
      }
      for (const wt of repo.worktrees) {
        list.push({
          id: `wt-${wt.path}`,
          group: "Switch",
          label: `${repo.name} / ${wt.branch}`,
          hint: wt.head || "folder",
          run: () => ws.setActiveWorktreePath(wt.path),
        });
      }
    }
    return list;
  }, [ws, splitDirection, remoteStatus.running]);

  return (
    <div className="ide-shell">
      {sidebarOpen && (
        <>
          <Sidebar
            width={pane.sidebarWidth}
            repos={ws.repos}
            activeWorktree={ws.activeWorktreePath}
            sessions={ws.sessions}
            unreadIds={ws.unreadIds}
            statuses={wtStatus.statuses}
            statusCounts={wtStatus.counts}
            fanoutGroups={fanoutGroups}
            onOpenFanout={setFanoutRepo}
            onOpenCompare={(g) => setCompareKey({ repoPath: g.repoPath, group: g.group })}
            onSelectWorktree={ws.setActiveWorktreePath}
            onAddRepo={() => void ws.addRepo()}
            onRemoveRepo={(p) => void ws.removeRepo(p)}
            onOpenNewWorktree={setModalRepo}
            onRequestRemoveWorktree={(repoPath, worktree) =>
              setDeleteTarget({ repoPath, worktree })
            }
            onRefresh={() => void ws.loadInitial()}
          />
          <div
            className={`pane-resizer ${pane.dragging === "left" ? "dragging" : ""}`}
            onMouseDown={() => pane.startDrag("left")}
          />
        </>
      )}

      <main className="center-pane">
        <AgentToolbar
          worktree={ws.activeWorktree}
          stageMode={stageMode}
          tasks={ws.tasks}
          inspectorOpen={inspectorOpen}
          remoteRunning={remoteStatus.running}
          onStageModeChange={setStageMode}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onOpenRemote={window.ide.capabilities.remote ? () => setRemoteModalOpen(true) : undefined}
          onOpenQuickSearch={() => setQuickOpenMode("files")}
          onRunTask={(t) => {
            setStageMode("terminal");
            void ws.runTask(t);
          }}
          onSpawnPreset={(p) => {
            setStageMode("terminal");
            void ws.spawnPreset(p);
          }}
        />
        {ws.bannerError && (
          <div style={{ padding: "8px 12px 0" }}>
            <div className="error-banner" style={{ display: "flex", justifyContent: "space-between" }}>
              <span>{ws.bannerError}</span>
              <button
                style={{ border: "none", background: "transparent", color: "inherit" }}
                onClick={() => ws.setBannerError(null)}
              >
                ✕
              </button>
            </div>
          </div>
        )}
        {stageMode === "chat" && (
          <ChatPane
            worktreePath={ws.activeWorktreePath}
            threads={chat.threads}
            activeThreadId={chat.activeThreadId}
            onSelectThread={chat.selectThread}
            onCreateThread={(b, m) => void chat.createThread(b, m)}
            onDeleteThread={(id) => void chat.deleteThread(id)}
            onSetMode={(id, m) => void chat.setMode(id, m)}
            onSendMessage={(text, imgs, b, m) => void chat.sendMessage(text, imgs, b, m)}
            onCancelTurn={(id) => void chat.cancelTurn(id)}
            onAddRepo={() => void ws.addRepo()}
            onOpenTerminal={(preset) => {
              setStageMode("terminal");
              void ws.spawnPreset(preset);
            }}
          />
        )}
        <div
          style={{
            display: stageMode === "terminal" ? "flex" : "none",
            flex: 1,
            minHeight: 0,
            flexDirection: "column",
          }}
        >
          <TerminalPane
            allSessions={ws.sessions}
            worktreePath={ws.activeWorktreePath}
            activeSessionId={ws.activeSessionId}
            splitSessionId={ws.splitSessionId}
            splitDirection={splitDirection}
            unreadIds={ws.unreadIds}
            onSelectSession={ws.selectSession}
            onRenameSession={(id, title) => void ws.renameSession(id, title)}
            onRestartSession={(id) => void ws.restartSession(id)}
            onCloseSession={(id) => void ws.closeSession(id)}
            onToggleSplit={() => void ws.toggleSplit()}
            onToggleSplitDirection={() =>
              setSplitDirection((d) => (d === "horizontal" ? "vertical" : "horizontal"))
            }
            onSpawnPreset={(p) => void ws.spawnPreset(p)}
          />
        </div>
      </main>

      {inspectorOpen && (
        <>
          <div
            className={`pane-resizer ${pane.dragging === "right" ? "dragging" : ""}`}
            onMouseDown={() => pane.startDrag("right")}
          />
          <InspectorPanel
            width={pane.inspectorWidth}
            worktreePath={ws.activeWorktreePath}
            isGit={ws.activeIsGit}
            activeTab={inspectorTab}
            previewUrl={previewUrl}
            fileJumpTarget={fileJumpTarget}
            onEmbeddedSession={(session) => {
              ws.selectCreatedSession(session);
              setStageMode("terminal");
            }}
            onTabChange={setInspectorTab}
            onPreviewUrlChange={setPreviewUrl}
            onSendCommentToAgent={(text) => {
              if (stageMode === "chat") {
                void chat.sendMessage(text, [], "manta-native", "build");
              } else {
                void ws.sendCommentToAgent(text);
              }
            }}
            onGitChanged={() => void ws.refreshRepos()}
            onWorktreeMerged={(path, cleaned) => void ws.worktreeMerged(path, cleaned)}
          />
        </>
      )}

      {mediaToast && mediaToast.dataUrl && (
        <div className="media-toast" onClick={() => setRemoteModalOpen(true)}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11.5, fontWeight: 600 }}>
              {mediaToast.caption || mediaToast.fileName}
            </span>
            <button
              style={{ border: "none", background: "transparent", color: "var(--ink-subtle)" }}
              onClick={(e) => {
                e.stopPropagation();
                setMediaToast(null);
              }}
            >
              ✕
            </button>
          </div>
          <img src={mediaToast.dataUrl} alt={mediaToast.fileName} />
        </div>
      )}

      {remoteModalOpen && (
        <RemoteModal
          status={remoteStatus}
          media={sharedMedia}
          onStatusChange={setRemoteStatus}
          onRefreshMedia={refreshMedia}
          onClose={() => setRemoteModalOpen(false)}
        />
      )}

      <UndoMergeBar onUndone={() => void ws.refreshRepos()} />
      {paletteOpen && (
        <CommandPalette commands={paletteCommands} onClose={() => setPaletteOpen(false)} />
      )}
      {quickOpenMode && ws.activeWorktreePath && (
        <QuickOpenModal
          worktreePath={ws.activeWorktreePath}
          initialMode={quickOpenMode}
          onSelectFile={(relPath, line) => {
            setInspectorOpen(true);
            setInspectorTab("files");
            setFileJumpTarget({ relPath, line, nonce: Date.now() });
          }}
          onClose={() => setQuickOpenMode(null)}
        />
      )}
      {modalRepo && (
        <NewWorktreeModal
          repo={modalRepo}
          onClose={() => setModalRepo(null)}
          onCreated={ws.createWorktree}
        />
      )}
      {envOpen && <EnvironmentModal onClose={() => setEnvOpen(false)} />}
      {fanoutRepo && (
        <FanoutModal
          repo={fanoutRepo}
          onClose={() => setFanoutRepo(null)}
          onLaunched={(group) => {
            const repoPath = fanoutRepo.path;
            void ws.loadInitial().then(() => setCompareKey({ repoPath, group }));
          }}
        />
      )}
      {compareGroup && (
        <CompareModal
          group={compareGroup}
          statuses={wtStatus.statuses}
          onClose={() => setCompareKey(null)}
          onOpenWorktree={ws.setActiveWorktreePath}
          onWorktreeMerged={(path, cleaned) => void ws.worktreeMerged(path, cleaned)}
          onChanged={() => void ws.refreshRepos()}
        />
      )}
      {deleteTarget && (
        <DeleteWorktreeModal
          repoPath={deleteTarget.repoPath}
          worktree={deleteTarget.worktree}
          onClose={() => setDeleteTarget(null)}
          onConfirm={ws.removeWorktree}
        />
      )}
    </div>
  );
}
