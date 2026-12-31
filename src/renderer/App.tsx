import { useEffect, useMemo, useRef, useState } from "react";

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
import { Portal, usePadoBadge, usePadoHello } from "./features/portal/Portal";
import { Rail, type ShellPage } from "./features/portal/Rail";
import { portalStrings } from "./features/portal/strings";
import { Sidebar } from "./features/sidebar/Sidebar";
import { AgentToolbar, type StageMode } from "./features/terminal/AgentToolbar";
import { TerminalPane } from "./features/terminal/TerminalPane";
import { useChatState } from "./hooks/useChatState";
import { useThoughts } from "./hooks/useThoughts";
import { useProjectStatus } from "./hooks/useProjectStatus";
import { useIdeShortcuts } from "./hooks/useIdeShortcuts";
import { usePaneResize } from "./hooks/usePaneResize";
import { useWorkspaceState } from "./hooks/useWorkspaceState";
import { useWorktreeStatus } from "./hooks/useWorktreeStatus";
import { currentStrings, setLang, useLang, useStrings, type UiLang } from "./i18n";
import { measureTerminalLatency } from "./lib/latencyProbe";

import { Activity, GitBranch, GitCompareArrows, TerminalSquare, FolderOpen } from "lucide-react";
import { DeskRail } from "./features/desk/DeskRail";
import { initialTheme, loadPreference, savePreference, parsePack, type Pack } from "./features/desk/preferences";

export function App() {
  const lang = useLang();
  const [theme, setTheme] = useState(initialTheme);
  const [scheduled, setScheduled] = useState(false);
  const [pack, setPack] = useState<Pack | null>(() => {
    try { return parsePack(loadPreference("pack") ?? ""); } catch { return null; }
  });
  const [sidebarOpen, setSidebarOpen] = useState(() => loadPreference("sidebar") !== "off");
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    loadPreference("inspector") !== "off" && window.innerWidth >= 1060,
  );
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = theme === "system" ? (mq.matches ? "dark" : "light") : theme;
    };
    apply();
    savePreference("theme", theme);
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);
  useEffect(() => savePreference("sidebar", sidebarOpen ? "on" : "off"), [sidebarOpen]);
  useEffect(() => savePreference("inspector", inspectorOpen ? "on" : "off"), [inspectorOpen]);
  const [stageMode, setStageMode] = useState<StageMode>("chat");
  // Pado is the groupware the agents work in. When this computer has it, the IDE opens on it;
  // when it can also hold sessions, agent work starts only by an order.
  const hello = usePadoHello();
  const hasPado = Boolean(hello);
  const ordersFirst = Boolean(hello && hello.sessions);
  const [page, setPage] = useState<ShellPage>("work");
  const [orderSignal, setOrderSignal] = useState(0);
  const padoBadge = usePadoBadge(hasPado);
  useEffect(() => {
    if (hasPado) setPage("home");
  }, [hasPado]);
  useEffect(() => {
    if (ordersFirst) setStageMode("terminal");
  }, [ordersFirst]);
  const newOrder = () => {
    setPage((p) => (p === "work" ? "orders" : p));
    setOrderSignal((n) => n + 1);
  };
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
  const [fanoutRepo, selectFanoutRepo] = useState<RepoState | null>(null);
  const [compareKey, setCompareKey] = useState<{ repoPath: string; group: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    repoPath: string;
    worktree: WorktreeInfo;
  } | null>(null);

  const pane = usePaneResize(252, 380);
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

  const strings = useStrings();
  const toggleLang = () => {
    const next: UiLang = lang === "ko" ? "en" : "ko";
    setLang(next);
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
        ws.setBannerNotice(currentStrings().updateAvailable(res.latest, res.url || ""));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const chat = useChatState(ws.activeWorktreePath);
  const thoughts = useThoughts(ws.activeWorktreePath);
  const project = useProjectStatus(ws.activeWorktreePath, inspectorOpen && inspectorTab === "thoughts");
  // Say once when another session turns up on this project, instead of at merge time.
  const overlapSeenRef = useRef(0);
  useEffect(() => {
    const n = project.overlapping.length;
    if (n > overlapSeenRef.current) ws.setBannerNotice(strings.overlapNotice(n));
    overlapSeenRef.current = n;
  }, [project.overlapping.length]);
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
    onSpawnDefaultAgent: () => (ordersFirst ? newOrder() : void ws.spawnPreset("manta-native")),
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
    const ps = portalStrings(lang);
    const list: PaletteCommand[] = AGENT_PRESETS.filter((p) => !ordersFirst || p.id === "shell").map((preset) => ({
      id: `spawn-${preset.id}`,
      group: strings.groupAgent,
      label: strings.cmdLaunch(strings.presetLabel[preset.id]),
      hint: preset.shortLabel,
      run: () => void ws.spawnPreset(preset.id),
    }));
    const openTab = (tab: InspectorTabId) => () => {
      setInspectorOpen(true);
      setInspectorTab(tab);
    };

    if (hasPado) {
      const go = (id: ShellPage, label: string) =>
        list.push({ id: `page-${id}`, group: "Pado", label, run: () => setPage(id) });
      go("home", ps.home);
      go("orders", ps.orders);
      go("approvals", ps.approvals);
      go("seats", ps.seats);
      go("work", ps.work);
      if (ordersFirst) list.push({ id: "new-order", group: "Pado", label: ps.newOrder, run: newOrder });
    }
    if (!ordersFirst) {
      list.push({ id: "mode-chat", group: strings.groupView, label: strings.cmdModeChat, run: () => setStageMode("chat") });
    }
    list.push(
      { id: "mode-terminal", group: strings.groupView, label: strings.cmdModeTerminal, run: () => setStageMode("terminal") },
      { id: "environment-check", group: strings.groupHelp, label: strings.cmdEnvCheck, run: () => setEnvOpen(true) },
      {
        id: "measure-latency",
        group: strings.groupHelp,
        label: strings.cmdMeasureLatency,
        run: () => {
          const sessionId = ws.activeSessionId;
          if (stageMode !== "terminal" || !sessionId) {
            ws.setBannerNotice(strings.latencyNeedsTerminal);
            return;
          }
          ws.setBannerNotice(strings.latencyRunning);
          void measureTerminalLatency(sessionId).then((report) =>
            ws.setBannerNotice(report ? strings.latencyResult(report) : strings.latencyNeedsTerminal),
          );
        },
      },
      {
        id: "quick-open-files",
        group: strings.groupSearch,
        label: strings.cmdQuickOpen,
        hint: "Ctrl+P",
        run: () => { if (ws.activeWorktreePath) setQuickOpenMode("files"); },
      },
      {
        id: "quick-open-grep",
        group: strings.groupSearch,
        label: strings.cmdSearchText,
        hint: "Ctrl+Shift+F",
        run: () => { if (ws.activeWorktreePath) setQuickOpenMode("text"); },
      },
      {
        id: "split-pane",
        group: strings.groupView,
        label: ws.splitSessionId ? strings.cmdUnsplit : strings.cmdSplit,
        hint: "Ctrl+Shift+\\",
        run: () => void ws.toggleSplit(),
      },
      {
        id: "split-dir",
        group: strings.groupView,
        label: splitDirection === "horizontal" ? strings.cmdSplitTopBottom : strings.cmdSplitLeftRight,
        run: () => setSplitDirection((d) => (d === "horizontal" ? "vertical" : "horizontal")),
      },
      { id: "tab-changes", group: strings.groupInspector, label: strings.cmdOpenChanges, run: openTab("changes") },
      { id: "tab-files", group: strings.groupInspector, label: strings.cmdOpenFiles, run: openTab("files") },
      { id: "tab-preview", group: strings.groupInspector, label: strings.cmdOpenPreview, run: openTab("preview") },
      { id: "toggle-sidebar", group: strings.groupView, label: strings.cmdToggleSidebar, hint: "Ctrl+Shift+B", run: () => setSidebarOpen((v) => !v) },
      { id: "toggle-inspector", group: strings.groupView, label: strings.cmdToggleInspector, hint: "Ctrl+Shift+I", run: () => setInspectorOpen((v) => !v) },
      { id: "add-repo", group: strings.groupWorkspace, label: strings.cmdAddRepo, run: () => void ws.addRepo(strings.openedFolder) },
    );

    for (const task of ws.tasks) {
      list.push({
        id: `task-${task.source}-${task.name}`,
        group: strings.groupTask,
        label: strings.cmdRunTask(task.name),
        hint: task.source,
        run: () => void ws.runTask(task),
      });
    }
    for (const repo of ws.repos) {
      if (repo.isGit) {
        list.push(
          { id: `new-wt-${repo.path}`, group: strings.groupWorktree, label: strings.cmdNewWorktreeIn(repo.name), run: () => setModalRepo(repo) },
          { id: `fanout-${repo.path}`, group: strings.groupWorktree, label: strings.cmdFanoutIn(repo.name), run: () => setFanoutRepo(repo) },
        );
      }
      for (const wt of repo.worktrees) {
        list.push({
          id: `wt-${wt.path}`,
          group: strings.groupSwitch,
          label: `${repo.name} / ${wt.branch}`,
          hint: wt.head || strings.folderHint,
          run: () => ws.setActiveWorktreePath(wt.path),
        });
      }
    }
    return list;
  }, [ws, splitDirection, strings, stageMode, hasPado, ordersFirst, lang]);

  const currentRepo = ws.repos.find(r => r.worktrees.some(w => w.path === ws.activeWorktreePath));
  const [fanoutDraft, setFanoutDraft] = useState("");
  const setFanoutRepo = (repo: RepoState | null, draft = "") => {
    setFanoutDraft(draft);
    selectFanoutRepo(repo);
  };
  const parallel = (draft = "") => {
    if (ordersFirst) newOrder();
    else if (currentRepo?.isGit) setFanoutRepo(currentRepo, draft);
    else handleAddRepo();
  };
  const ko = lang === "ko";
  return (
    <div className="ide-shell">
      {hasPado && <Rail page={page} lang={lang} badge={padoBadge} onPage={setPage} />}
      {hasPado && page !== "work" && (
        <Portal page={page} lang={lang} canOrder={ordersFirst} orderSignal={orderSignal} onPage={setPage} />
      )}
      <div className="work-area" style={{ display: page === "work" ? "flex" : "none" }}>
      <DeskRail
        root={ws.activeWorktreePath} groups={fanoutGroups} git={!!currentRepo?.isGit}
        sidebar={sidebarOpen} inspector={inspectorOpen} showBrand={!hasPado}
        toggleSidebar={() => setSidebarOpen(v => !v)} toggleInspector={() => setInspectorOpen(v => !v)}
        openCommands={() => setPaletteOpen(true)} search={() => setQuickOpenMode("text")}
        create={parallel} compare={g => setCompareKey({ repoPath: g.repoPath, group: g.group })}
        env={() => setEnvOpen(true)} openFolder={handleAddRepo}
        reset={() => {
          pane.setSidebarWidth(252); pane.setInspectorWidth(380);
          setSidebarOpen(true); setInspectorOpen(window.innerWidth >= 1060);
        }}
        theme={theme} setTheme={setTheme} pack={pack}
        setPack={value => { setPack(value); savePreference("pack", value ? JSON.stringify(value) : ""); }}
        onSchedule={setScheduled}
      />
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
          ordersFirst={ordersFirst}
          onNewOrder={newOrder}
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
            pack={pack}
            onParallel={currentRepo?.isGit && !ordersFirst ? parallel : undefined}
            projectName={currentRepo?.name}
            worktreePath={ws.activeWorktreePath}
            threads={chat.threads}
            activeThreadId={chat.activeThreadId}
            onSelectThread={chat.selectThread}
            onCreateThread={(b, m) => void chat.createThread(b, m)}
            onDeleteThread={(id) => void chat.deleteThread(id)}
            onSetMode={(id, m) => void chat.setMode(id, m)}
            onSendMessage={(text, imgs, b, m, ctx) => void chat.sendMessage(text, imgs, b, m, ctx)}
            thoughts={thoughts.records}
            branch={ws.activeWorktree?.branch ?? ""}
            onSaveThought={thoughts.unavailable ? undefined : thoughts.save}
            onNotice={ws.setBannerNotice}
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
            ordersFirst={ordersFirst}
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
            thoughts={thoughts.records}
            thoughtsUnavailable={thoughts.unavailable}
            projectStatus={project.status}
            pendingCount={project.pending.length}
            onDecideProposal={(scope, file, approve) => void project.decide(scope, file, approve)}
            onTabChange={(tab) => {
              if (tab === "thoughts") {
                void thoughts.refresh();
                void project.refresh();
              }
              setInspectorTab(tab);
            }}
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

      <footer className="desk-status">
        <button onClick={handleAddRepo} title={currentRepo?.path ?? strings.addRepoTitle}>
          <FolderOpen size={14}/>{currentRepo?.name || strings.openFolderOrGit}
        </button>
        {ws.activeWorktree && <span title={ws.activeWorktree.path}>
          <GitBranch size={13}/>{ws.activeWorktree.branch}
        </span>}
        <div className="desk-fill"/>
        {scheduled && <span className="schedule-badge">{ko ? "반복 검사 켜짐" : "Checks scheduled"}</span>}
        <button onClick={() => setEnvOpen(true)}><Activity size={14}/>{ko ? "환경 진단" : "Environment"}</button>
        <span><TerminalSquare size={14}/>{ws.sessions.filter(s => s.running).length}</span>
        <span><GitCompareArrows size={14}/>{fanoutGroups.length}</span>
        <button onClick={() => setPaletteOpen(true)}>Ctrl K</button>
      </footer>
      </div>

      <WorkspaceModals
        activeWorktreePath={ws.activeWorktreePath}
        paletteOpen={paletteOpen}
        paletteCommands={paletteCommands}
        quickOpenMode={quickOpenMode}
        modalRepo={modalRepo}
        envOpen={envOpen}
        fanoutRepo={fanoutRepo}
        fanoutDraft={fanoutDraft}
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
