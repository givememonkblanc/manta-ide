import { useEffect, useMemo, useState } from "react";

import {
  AGENT_PRESETS,
  type InspectorTabId,
  type RepoState,
  type SplitDirection,
  type WorktreeInfo,
} from "../shared/types";
import { environmentVerdict } from "../shared/environment";
import { collectFanoutGroups } from "../shared/fanout";
import { ChatPane } from "./features/chat/ChatPane";
import { InspectorPanel } from "./features/inspector/InspectorPanel";
import type { PaletteCommand } from "./features/modals/CommandPalette";
import type { QuickOpenMode } from "./features/modals/QuickOpenModal";
import { WorkspaceModals } from "./features/modals/WorkspaceModals";
import { Sidebar } from "./features/sidebar/Sidebar";
import { AgentToolbar, type StageMode } from "./features/terminal/AgentToolbar";
import { TerminalPane } from "./features/terminal/TerminalPane";
import { useChatState } from "./hooks/useChatState";
import { useIdeShortcuts } from "./hooks/useIdeShortcuts";
import { usePaneResize } from "./hooks/usePaneResize";
import { useWorkspaceState } from "./hooks/useWorkspaceState";
import { useWorktreeStatus } from "./hooks/useWorktreeStatus";
import { detectInitialLang, getStrings, saveLang, type UiLang } from "./i18n";

export function App() {
  const [lang, setLang] = useState<UiLang>(detectInitialLang);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 960 : true,
  );
  const [stageMode, setStageMode] = useState<StageMode>("chat");
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>("changes");
  const [previewUrl, setPreviewUrl] = useState("http://localhost:3000/");
  const [splitDirection, setSplitDirection] = useState<SplitDirection>("horizontal");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickOpenMode, setQuickOpenMode] = useState<QuickOpenMode | null>(null);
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

  const strings = useMemo(() => getStrings(lang), [lang]);
  const toggleLang = () => {
    setLang((prev) => {
      const next: UiLang = prev === "ko" ? "en" : "ko";
      saveLang(next);
      return next;
    });
  };
  const handleAddRepo = () => void ws.addRepo(strings.openedFolder);

  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth < 900) setInspectorOpen(false);
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const KEY = "manta.updateChecked";
    try {
      if (sessionStorage.getItem(KEY)) return;
      sessionStorage.setItem(KEY, "1");
    } catch {
      return;
    }
    if (!window.ide.checkUpdate) return;
    let cancelled = false;
    void window.ide
      .checkUpdate()
      .then((res) => {
        if (cancelled || !res?.updateAvailable || !res.latest) return;
        const msg =
          lang === "ko"
            ? `새 Manta IDE 버전(${res.latest})이 출시되었습니다 — ${res.url || "GitHub Releases"}`
            : `New Manta IDE release available (${res.latest}) — ${res.url || "GitHub Releases"}`;
        ws.setBannerNotice(msg);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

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
          // Ignore private-mode storage failures.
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
      { id: "mode-chat", group: "View", label: "Switch to Web Chat Mode", run: () => setStageMode("chat") },
      { id: "mode-terminal", group: "View", label: "Switch to Terminal PTY Mode", run: () => setStageMode("terminal") },
      { id: "environment-check", group: "Help", label: "Check Environment (git, agent CLIs)", run: () => setEnvOpen(true) },
      {
        id: "quick-open-files",
        group: "Search",
        label: "Quick Open File...",
        hint: "Ctrl+P",
        run: () => { if (ws.activeWorktreePath) setQuickOpenMode("files"); },
      },
      {
        id: "quick-open-grep",
        group: "Search",
        label: "Search Text Across Files...",
        hint: "Ctrl+Shift+F",
        run: () => { if (ws.activeWorktreePath) setQuickOpenMode("text"); },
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
        label: splitDirection === "horizontal" ? "Switch Split to Top / Bottom" : "Switch Split to Left / Right",
        run: () => setSplitDirection((d) => (d === "horizontal" ? "vertical" : "horizontal")),
      },
      { id: "tab-changes", group: "Inspector", label: "Open Git Changes & Diff", run: openTab("changes") },
      { id: "tab-files", group: "Inspector", label: "Open Workspace Files & Editor", run: openTab("files") },
      { id: "tab-preview", group: "Inspector", label: "Open Embedded Web Preview", run: openTab("preview") },
      { id: "toggle-sidebar", group: "View", label: "Toggle Sidebar", hint: "Ctrl+Shift+B", run: () => setSidebarOpen((v) => !v) },
      { id: "toggle-inspector", group: "View", label: "Toggle Right Inspector", hint: "Ctrl+Shift+I", run: () => setInspectorOpen((v) => !v) },
      { id: "add-repo", group: "Workspace", label: "Add Git Repository or Folder...", run: () => void ws.addRepo() },
    );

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
        list.push(
          { id: `new-wt-${repo.path}`, group: "Worktree", label: `New Git Worktree in ${repo.name}...`, run: () => setModalRepo(repo) },
          { id: `fanout-${repo.path}`, group: "Worktree", label: `Fan out a task to several agents in ${repo.name}...`, run: () => setFanoutRepo(repo) },
        );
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
  }, [ws, splitDirection]);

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
            onAddRepo={handleAddRepo}
            openingFolder={ws.openingFolder}
            lang={lang}
            onRemoveRepo={(p) => void ws.removeRepo(p)}
            onOpenNewWorktree={setModalRepo}
            onRequestRemoveWorktree={(repoPath, worktree) => setDeleteTarget({ repoPath, worktree })}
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
          lang={lang}
          onToggleLang={toggleLang}
          onStageModeChange={setStageMode}
          onToggleInspector={() => setInspectorOpen((v) => !v)}
          onOpenQuickSearch={() => setQuickOpenMode("files")}
          onRunTask={(t) => { setStageMode("terminal"); void ws.runTask(t); }}
          onSpawnPreset={(p) => { setStageMode("terminal"); void ws.spawnPreset(p); }}
        />
        {ws.bannerNotice && (
          <div style={{ padding: "8px 12px 0" }}>
            <div className="notice-banner" role="status" style={{ display: "flex", justifyContent: "space-between" }}>
              <span>{ws.bannerNotice}</span>
              <button
                style={{ border: "none", background: "transparent", color: "inherit" }}
                onClick={() => ws.setBannerNotice(null)}
              >
                ✕
              </button>
            </div>
          </div>
        )}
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
            onAddRepo={handleAddRepo}
            openingFolder={ws.openingFolder}
            lang={lang}
            onOpenTerminal={(preset) => { setStageMode("terminal"); void ws.spawnPreset(preset); }}
          />
        )}
        <div style={{ display: stageMode === "terminal" ? "flex" : "none", flex: 1, minHeight: 0, flexDirection: "column" }}>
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
            onToggleSplitDirection={() => setSplitDirection((d) => (d === "horizontal" ? "vertical" : "horizontal"))}
            onSpawnPreset={(p) => void ws.spawnPreset(p)}
          />
        </div>
      </main>

      {inspectorOpen && ws.activeWorktreePath && (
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
            lang={lang}
            onTabChange={setInspectorTab}
            onPreviewUrlChange={setPreviewUrl}
            onSendCommentToAgent={(text) => {
              if (stageMode === "chat") void chat.sendMessage(text, [], "manta-native", "build");
              else void ws.sendCommentToAgent(text);
            }}
            onGitChanged={() => void ws.refreshRepos()}
            onWorktreeMerged={(path, cleaned) => void ws.worktreeMerged(path, cleaned)}
          />
        </>
      )}

      <WorkspaceModals
        activeWorktreePath={ws.activeWorktreePath}
        paletteOpen={paletteOpen}
        paletteCommands={paletteCommands}
        quickOpenMode={quickOpenMode}
        modalRepo={modalRepo}
        envOpen={envOpen}
        fanoutRepo={fanoutRepo}
        compareGroup={compareGroup}
        deleteTarget={deleteTarget}
        statuses={wtStatus.statuses}
        onClosePalette={() => setPaletteOpen(false)}
        onCloseQuickOpen={() => setQuickOpenMode(null)}
        onSelectFile={(relPath, line) => {
          setInspectorOpen(true);
          setInspectorTab("files");
          setFileJumpTarget({ relPath, line, nonce: Date.now() });
        }}
        onCloseNewWorktree={() => setModalRepo(null)}
        onCreateWorktree={ws.createWorktree}
        onCloseEnv={() => setEnvOpen(false)}
        onCloseFanout={() => setFanoutRepo(null)}
        onFanoutLaunched={(repoPath, group) => {
          void ws.loadInitial().then(() => setCompareKey({ repoPath, group }));
        }}
        onCloseCompare={() => setCompareKey(null)}
        onOpenWorktree={ws.setActiveWorktreePath}
        onWorktreeMerged={(path, cleaned) => void ws.worktreeMerged(path, cleaned)}
        onCloseDelete={() => setDeleteTarget(null)}
        onConfirmDelete={ws.removeWorktree}
        onRefreshRepos={() => void ws.refreshRepos()}
      />
    </div>
  );
}
