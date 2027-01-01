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
import { available } from "./features/agents/workPlan";
import type { ChatBackendId } from "../shared/chat";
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

import { getTrial } from "./features/studio/SafePanel";
import { Studio } from "./features/studio/Studio";
import { readBook, key, type Layout, type Space } from "./features/studio/book";
import "./styles/studio.css";
import { forWorkspace, recordApplication } from "../shared/handoff";
import { WorkContext } from "./features/studio/Work";
import { invalidateCheck, lastCommand, recordCheck } from "./features/studio/checkHistory";
import { useFleet } from "./features/computers/useFleet";
import { Computers, type DesktopRequest } from "./features/computers/Computers";
import { CommandDesk } from "./features/command/CommandDesk";
import { AgentHub } from "./features/agents/AgentHub";
import { useAgents } from "./features/agents/useAgents";
import { sharedContext, type Tree } from "./features/agents/model";
import { SelectiveMerge } from "./features/fanout/SelectiveMerge";

export function App() {
  const [commandDesk, showDesk] = useState(()=>!!window.ide.padoForeground);
  const [fixDraft,setFixDraft]=useState<{path:string;text:string}>();
  useEffect(()=>{if(fixDraft)setFixDraft(undefined);},[fixDraft]);
  const [helpRequest,requestHelp]=useState<{path:string;direct?:()=>void;page:"protect"|"checks"|"overview"|"guide"|"report"}>();
  const [basic, setBasic] = useState(() => loadPreference("mode") !== "advanced");
  useEffect(()=>{ if(helpRequest) requestHelp(undefined); },[helpRequest]);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [overview,setOverview] = useState(basic);
  const [flowSignal,setFlowSignal] = useState(0);
  const [selection,setSelection] = useState<{tree:Tree;target?:string;file?:string}>();
  const pickTree = selection?.tree;
  const [pickCommand,setPickCommand] = useState("");
  const [desktopRequest,requestDesktop]=useState<DesktopRequest>();
  const [live,setLive]=useState(false);
  const editor = ()=>{setHistoryOpen(false);setLive(false);setOverview(false);};
  const [book, setBook] = useState(readBook);
  const space = book.spaces.find(s => s.id === book.id)!;
  const [dockLeft, setDockLeft] = useState(space.layout?.dockLeft ?? false);
  const change = (patch: Partial<Space>) => setBook(b => ({ ...b,
    spaces: b.spaces.map(s => s.id === space.id ? { ...s, ...patch } : s) }));
  const lang = useLang();
  const [theme, setTheme] = useState(initialTheme);
  const [scheduled, setScheduled] = useState(false);
  const [pack, setPack] = useState<Pack | null>(() => {
    try { return parsePack(loadPreference("pack") ?? ""); } catch { return null; }
  });
  const [sidebarOpen, setSidebarOpen] = useState(() => space.layout?.left ?? (loadPreference("sidebar") !== "off"));
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    (space.layout?.right ?? (loadPreference("inspector") !== "off")) && window.innerWidth >= 1060,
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
  const [stageMode, setStageMode] = useState<StageMode>(space.layout?.mode ?? "chat");
  // Keep the selected workspace on screen when Pado finishes loading.
  // The rail still exposes orders and approvals on machines with Pado.
  const hello = usePadoHello();
  const hasPado = Boolean(hello);
  const ordersFirst = Boolean(hello && hello.sessions);
  const [page, setPage] = useState<ShellPage>("work");
  const [orderSignal, setOrderSignal] = useState(0);
  const padoBadge = usePadoBadge(hasPado, ordersFirst);
  const showRail = hasPado && (!basic || page !== "work" || ordersFirst || padoBadge > 0);
  useEffect(() => {
    if (ordersFirst) setStageMode("terminal");
  }, [ordersFirst]);
  const newOrder = () => {
    setPage((p) => (p === "work" ? "orders" : p));
    setOrderSignal((n) => n + 1);
  };
  const [inspectorTab, setInspectorTab] = useState<InspectorTabId>(space.layout?.tab ?? (basic ? "files" : "changes"));
  const [previewUrl, setPreviewUrl] = useState(space.preview ?? "http://localhost:3000/");
  const [splitDirection, setSplitDirection] = useState<SplitDirection>(space.layout?.split ?? "horizontal");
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

  const pane = usePaneResize(space.layout?.sidebar ?? 252, space.layout?.inspector ?? 380, dockLeft);
  const ws = useWorkspaceState({
    space,
    include: path => {
      if (space.id !== "all" && !space.paths.includes(path)) change({ paths: [...space.paths, path] });
    },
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
      editor();
      setInspectorOpen(true);
      setInspectorTab("preview");
    },
  });

  const layout: Layout = { left: sidebarOpen, right: inspectorOpen, dockLeft, sidebar: pane.sidebarWidth,
    inspector: pane.inspectorWidth, mode: stageMode, tab: inspectorTab, split: splitDirection };
  const arrange = (l: Layout) => {
    setSidebarOpen(l.left); setInspectorOpen(l.right); setDockLeft(l.dockLeft);
    pane.setSidebarWidth(l.sidebar); pane.setInspectorWidth(l.inspector);
    setStageMode(ordersFirst ? "terminal" : l.mode); setInspectorTab(l.tab); setSplitDirection(l.split);
  };
  useEffect(() => {
    if (!ws.ready) return;
    const focus = ws.activeWorktreePath;
    const valid = new Set(ws.repos.flatMap(r => r.worktrees.map(w => w.path)));
    const tabs = space.tabs.filter(p => valid.has(p));
    if (focus && !tabs.includes(focus)) tabs.push(focus);
    if (space.preview !== previewUrl || space.focus !== focus || JSON.stringify(space.layout) !== JSON.stringify(layout) ||
        JSON.stringify(tabs) !== JSON.stringify(space.tabs)) change({ focus, tabs, layout, preview:previewUrl });
  });
  useEffect(() => {
    if (!ws.ready) return;
    try { localStorage.setItem(key, JSON.stringify(book)); }
    catch { ws.setBannerError(lang === "ko" ? "작업 공간 저장 실패" : "Cannot save workspace"); }
  }, [book, ws.ready]);
  const strings = useStrings();
  const toggleLang = () => {
    const next: UiLang = lang === "ko" ? "en" : "ko";
    setLang(next);
  };
  const canLeave = () => {
    if (!document.querySelector(".code-editor,.chat-attach-strip") &&
        !document.querySelector<HTMLTextAreaElement>(".chat-textarea")?.value) return true;
    ws.setBannerError(lang === "ko" ? "파일 편집을 마치거나 채팅 초안을 비워 주세요." : "Finish editing or clear the draft first.");
    return false;
  };
  const selectTree = (path: string) => {
    if (path === ws.activeWorktreePath || canLeave()) { editor(); ws.setActiveWorktreePath(path); }
  };
  const handleAddRepo = () => {
    if (!canLeave()) return;
    void ws.addRepo(strings.openedFolder).then(repo=>{
      if (!repo || !basic) return;
      setHistoryOpen(false);setLive(false);setOverview(true);
      setStageMode(ordersFirst ? "terminal" : "chat");
      setInspectorTab("files");
    });
  };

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
  function openFile(relPath:string,line?:number){
    if(document.querySelector(".code-editor")){
      ws.setBannerError(lang==="ko"?"먼저 수정한 파일을 저장하거나 닫아 주세요.":"Save or close the edited file first.");
      return;
    }
    editor();
    setFileJumpTarget({relPath,line,nonce:Date.now()});
  }
  function toChat(text:string){
    if(!ws.activeWorktreePath)return;
    setFileJumpTarget(null);
    setStageMode("chat");
    setFixDraft({path:ws.activeWorktreePath,text});
  }
  const hub = overview && !!ws.activeWorktreePath;
  const emptyHome = basic && !ws.activeWorktreePath;
  useEffect(()=>setHistoryOpen(false),[space.id,basic]);
  const showWork=(history=false)=>{
    if(hub || canLeave()){setLive(false);setOverview(true);setHistoryOpen(history);}
  };
  const fleetState=useFleet(hub && !!window.ide.computer && (!basic || live),live);
  const agents = useAgents(ws,chat.threads,hub||commandDesk);
  useEffect(()=>window.ide.onChatEvent(e=>{
    if (e.type==="turn-done" && e.thread?.mode==="build") invalidateCheck(e.thread.worktreePath);
  }),[]);
  const toggleHub = ()=>{ if(live && hub)setLive(false); else if (hub || canLeave()){setLive(false);setOverview(!hub);} };
  const toggleLive = ()=>{if(hub || canLeave()){setOverview(true);setLive(!(hub && live));}};
  const thoughts = useThoughts(ws.activeWorktreePath);
  useEffect(()=>setFileJumpTarget(null),[ws.activeWorktreePath]);
  useEffect(()=>{
    if(basic && ws.activeWorktreePath && !ws.activeIsGit && inspectorTab==="changes") setInspectorTab("files");
  },[ws.activeWorktreePath,basic,ws.activeIsGit]);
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
    onFocusWorktree: selectTree,
  });

  useIdeShortcuts({
    activeSessionId: hub ? null : ws.activeSessionId,
    onTogglePalette: () => setPaletteOpen((v) => !v),
    onOpenQuickFiles: () => {
      editor();
      if (ws.activeWorktreePath) setQuickOpenMode("files");
    },
    onOpenQuickGrep: () => {
      editor();
      if (ws.activeWorktreePath) setQuickOpenMode("text");
    },
    onSpawnDefaultAgent: () => { editor(); setStageMode("terminal"); if (ordersFirst) newOrder(); else void ws.spawnPreset("manta-native"); },
    onCloseActiveSession: (id) => void ws.closeSession(id),
    onToggleSidebar: () => setSidebarOpen((v) => !v),
    onToggleInspector: () => setInspectorOpen((v) => !v),
    onToggleSplit: () => void ws.toggleSplit(),
  });

  useEffect(() => {
    const KEY = "manta.envChecked";
    // Verify the packaged CLI after every upgrade, even for returning users.
    void window.ide
      .checkEnvironment()
      .then((report) => {
        if (report.cliError) {
          setEnvOpen(true);
          return;
        }
        try {
          if (localStorage.getItem(KEY)) return;
          localStorage.setItem(KEY, "1");
        } catch {
          // Ignore private-mode storage failures.
        }
        if (!basic && environmentVerdict(report).needsAttention) setEnvOpen(true);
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
          run: () => selectTree(wt.path),
        });
      }
    }
    if (ws.activeWorktreePath) list.unshift({id:"agent-hub",group:strings.groupWorkspace,
      label:hub && !live ? (lang==="ko"?"IDE 열기":"Open IDE") : (lang==="ko"?"에이전트 관리":"Agent overview"),run:toggleHub});
    return list.map(cmd=>cmd.id==="agent-hub" ? cmd : {...cmd,run:()=>{editor();cmd.run();}});
  }, [hub,live,ws, splitDirection, strings, stageMode, hasPado, ordersFirst, lang]);

  const currentRepo = ws.repos.find(r => r.worktrees.some(w => w.path === ws.activeWorktreePath));
  const brief = sharedContext(ws.ledger,currentRepo?.path);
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
  const items=forWorkspace(ws.ledger.handoffs ?? [],space.id,agents.trees.map(w=>w.path));
  const destination=(path:string)=>{
    if (agents.trees.some(w=>w.path===path)) return true;
    ws.setBannerError(ko?"이 작업본을 현재 작업 공간에 먼저 추가하세요.":"Add the destination to this workspace first.");
    return false;
  };
  const startDesktop=(request:DesktopRequest)=>{
    requestDesktop(request);
    setLive(true);
    setOverview(true);
  };
  return (
    <WorkContext.Provider value={{
      basic,items,
      acceptedFiles:forWorkspace(ws.ledger.acceptedFiles ?? [],space.id,agents.trees.map(w=>w.path)),
      applied:(path,entry,check)=>{
        invalidateCheck(path);
        const tree=agents.trees.find(w=>w.path===path);
        if (check && tree) recordCheck(path,tree.head,check.command,check.result);
        ws.setLedger(l=>({...l,
          handoffs:recordApplication(l.handoffs ?? [],space.id,path,entry),
          acceptedFiles:entry.source.kind==="tree"
            ? recordApplication(l.acceptedFiles ?? [],space.id,path,entry) : l.acceptedFiles,
        }));
        agents.refresh();
        void ws.refreshRepos();
      },
      inspect:(path,page)=>{
        if (!destination(path) || (path!==ws.activeWorktreePath && !canLeave())) return false;
        setSelection(undefined);
        setCompareKey(null);
        editor();
        ws.setActiveWorktreePath(path);
        requestHelp({path,page});
        return true;
      },
      resume:(path,{source,file})=>{
        if (!destination(path) || !canLeave()) return false;
        if (source.kind==="desktop" && window.ide.computer) {
          startDesktop({op:"review",id:source.id,path,file});
          return true;
        }
        const tree=agents.trees.find(w=>w.path===source.id && w.repo.worktrees.some(v=>v.path===path));
        if (!tree) {
          ws.setBannerError(ko?"원본 작업본을 찾지 못했습니다.":"Source worktree unavailable.");
          return false;
        }
        setPickCommand(lastCommand(path));
        setSelection({tree,target:path,file});
        return true;
      },
      draftFix:ordersFirst ? undefined : (path,text)=>{
        if (path!==ws.activeWorktreePath || !canLeave()) return false;
        editor();
        setStageMode("chat");
        setFixDraft({path,text});
        return true;
      },
      finish:path=>ws.setLedger(l=>({...l,handoffs:l.handoffs?.filter(i=>i.path!==path || i.space!==space.id)})),
    }}>
    {window.ide.padoForeground && <CommandDesk ws={ws} data={agents} ko={ko} visible={commandDesk} blocked={scheduled}
      spaces={book.spaces.map(s=>s.name)} space={space.name}
      switchSpace={name=>{const s=book.spaces.find(v=>v.name===name);if(s){setBook(b=>({...b,id:s.id}));if(s.layout)arrange(s.layout)}}}
      classic={(path,a,view)=>{
        setPage("work");showDesk(false);
        if(path)ws.setActiveWorktreePath(path);
        if(a||view==="editor"){
          editor();
          if(a?.kind==="terminal"){ws.selectSession(a.id,a.path);setStageMode("terminal")}
          else if(a){chat.selectThread(a.id,a.path);setStageMode("chat")}
        }else{setHistoryOpen(false);setOverview(true);setLive(view==="live");if(view==="settings")setEnvOpen(true)}
      }}/>}
    <div className="ide-shell" style={commandDesk?{display:"none"}:undefined}>
      {showRail && <Rail page={page} lang={lang} badge={padoBadge} onPage={setPage} />}
      {hasPado && page !== "work" && (
        <Portal page={page} lang={lang} canOrder={ordersFirst} orderSignal={orderSignal} onPage={setPage} />
      )}
      <div className={"studio-shell" + (basic ? " basic" : "")} style={{ display: page === "work" ? "flex" : "none" }}>
      {window.ide.padoForeground&&<button type="button" style={{alignSelf:"flex-start",margin:"4px 12px",fontSize:12}} onClick={()=>{if(canLeave())showDesk(true)}}>← {ko?"총괄 대시보드":"Dashboard"}</button>}
      <Studio portal={hasPado && !showRail ? ()=>setPage("home") : undefined} live={live&&hub} toggleLive={toggleLive} hub={hub&&!live} toggleHub={basic?()=>showWork():toggleHub} history={hub&&!live&&historyOpen} showHistory={()=>showWork(true)} editor={editor} flowSignal={flowSignal}
        attention={agents.inbox.length+agents.risks.length} brief={brief} request={helpRequest} threads={chat.threads}
        env={()=>setEnvOpen(true)}
        preview={url=>{editor();setPreviewUrl(url);setInspectorOpen(true);setInspectorTab("preview");}}
        resume={id=>{editor();chat.selectThread(id);setStageMode("chat");}}
        ask={async (question,context)=>{
          editor();
          const info=await window.ide.checkModelConnection?.();
          const ready=window.ide.capabilities.directAgents?available(info)[0]:undefined;
          const thread=await chat.createThread((ready?.target as ChatBackendId) || "manta-native","plan");
          if (!thread) throw Error(ko?"AI 연결을 확인해 주세요.":"Check the AI connection.");
          setStageMode("chat");
          void window.ide.chatSend(thread.id,question,[],[brief,context].filter(Boolean).join("\n\n")).catch(e=>ws.setBannerError(String(e)));
        }}
        basic={basic} toggleMode={() => {
          savePreference("mode",basic ? "advanced" : "basic"); setBasic(!basic); if (canLeave()){setLive(false);setOverview(!basic);}
        }} chatting={chat.threads.some(th=>th.busy)} {...{ book, setBook, space, change, layout, arrange, ws, ko, ordersFirst, scheduled }}
        statuses={wtStatus.statuses} groups={fanoutGroups} create={()=>parallel()} add={handleAddRepo}
        compare={setCompareKey} resetTarget={url => { setFileJumpTarget(null); setPreviewUrl(url ?? "http://localhost:3000/"); }} />
      {emptyHome && <section className="agent-hub"><div className="ah-inner home">
        <div className="home-empty">
          <img width={52} height={52} src="./manta-icon.png" alt="Manta"/>
          <h1>{ko?"AI에게 일을 맡기세요":"Delegate work to your AI agents"}</h1>
          <p>{ko?"작업할 폴더를 선택하고 원하는 결과를 적어 주세요.":"Open an empty or existing folder and describe what to build."}<br/>
            {ko?"여러 AI의 진행 상황을 보고, 질문에 답하고, 결과를 한곳에서 확인할 수 있어요.":"Track progress, answer questions and review results in one place."}</p>
          <button className="ah-primary" disabled={!ws.ready || ws.openingFolder} onClick={handleAddRepo}>
            {ws.openingFolder ? (ko?"여는 중…":"Opening…"):<><FolderOpen size={16}/>{ko?"작업 폴더 선택":"Open a folder"}</>}</button>
          <small>{ko?"Codex · Claude Code · Antigravity · OpenCode":"Codex · Claude Code · Antigravity · OpenCode"}</small>
          {ws.bannerError && <p role="alert">{ws.bannerError}</p>}
        </div>
      </div></section>}
      {hub && live && !basic && currentRepo && <Computers fleetState={fleetState} request={desktopRequest} consumed={()=>requestDesktop(undefined)} key={"live:"+space.id} space={space.id} {...{ws,ko,editor}}/>}
      {hub && (!live || basic) && currentRepo && <AgentHub addFolder={handleAddRepo} forceComputers={!!desktopRequest} fleetState={fleetState}
        page={live?"live":historyOpen?"history":"work"} env={()=>setEnvOpen(true)} home={()=>showWork()}
        computers={live && window.ide.computer ? <Computers fleetState={fleetState} root={currentRepo.path} request={desktopRequest} consumed={()=>requestDesktop(undefined)} key={"live:"+space.id} space={space.id} {...{ws,ko,editor}}/> : null}
        blocked={scheduled} desktop={startDesktop} toggleLive={toggleLive} key={"agents:"+space.id} {...{ko,ws,ordersFirst,editor}} data={agents} current={currentRepo}
        groups={fanoutGroups} parallel={()=>parallel()} compare={setCompareKey} pick={(tree,target,file)=>{setPickCommand(target?lastCommand(target):"");setSelection({tree,target,file});}}
        workflow={()=>setFlowSignal(n=>n+1)}
        newChat={()=>{editor();setStageMode("chat");void chat.createThread().catch(e=>ws.setBannerError(String(e)));}}
        launch={preset=>{editor();setStageMode("terminal");void ws.spawnPreset(preset);}}
        open={(path,a,changes)=>{
          ws.setActiveWorktreePath(path);
          if (a?.kind==="chat" && !ordersFirst) {chat.selectThread(a.id,path);setStageMode("chat");}
          if (a?.kind==="terminal") {ws.selectSession(a.id,path);setStageMode("terminal");}
          if(!a && !changes && !ordersFirst) setStageMode("chat");
          if (changes) {setInspectorOpen(true);setInspectorTab("changes");}
          editor();
        }}/>}
      {pickTree && <div className="modal-backdrop compare-backdrop"><div className="compare-card">
        <SelectiveMerge group={{repoPath:pickTree.repo.path,group:pickTree.repo.name,
          members:pickTree.repo.worktrees.map(worktree=>({worktree,agentId:worktree.branch || worktree.path}))}}
          initialSource={pickTree.path} initialTarget={selection?.target} initialFile={selection?.file} standalone command={pickCommand} onCommand={setPickCommand}
          onVerified={agents.refresh} onChanged={()=>{agents.refresh();void ws.refreshRepos();}}
          onBack={()=>setSelection(undefined)}/>
      </div></div>}
      <div className={"work-area" + (dockLeft ? " dock-left" : "")} style={{ display: hub || emptyHome ? "none" : "flex" }}>
      <DeskRail
        root={ws.activeWorktreePath} head={ws.activeWorktree?.head} groups={fanoutGroups} git={!!currentRepo?.isGit}
        sidebar={sidebarOpen} inspector={inspectorOpen} basic={basic} showBrand={!showRail}
        toggleSidebar={() => setSidebarOpen(v => !v)} toggleInspector={() => setInspectorOpen(v => !v)}
        openCommands={() => setPaletteOpen(true)} search={() => setQuickOpenMode("text")}
        create={()=>parallel()} compare={g => setCompareKey({ repoPath: g.repoPath, group: g.group })}
        env={() => setEnvOpen(true)} openFolder={handleAddRepo}
        reset={() => {
          setDockLeft(false); pane.setSidebarWidth(252); pane.setInspectorWidth(380);
          setSidebarOpen(true); setInspectorOpen(window.innerWidth >= 1060);
        }}
        theme={theme} setTheme={setTheme} pack={pack}
        setPack={value => { setPack(value); savePreference("pack", value ? JSON.stringify(value) : ""); }}
        onSchedule={setScheduled}
      />
      {sidebarOpen && (
        <>
          {basic ? <aside className="sidebar simple-projects" style={{width:pane.sidebarWidth}}>
            <div className="sidebar-header"><strong>{ko?"내 프로젝트":"My projects"}</strong>
              <button className="preset-btn" onClick={handleAddRepo} disabled={ws.openingFolder}>＋ {ko?"추가":"Add"}</button>
            </div>
            <div className="sidebar-body">
              {ws.repos.map(r=><section key={r.path}>
                <h3 title={r.path}>{r.name}</h3>
                {r.worktrees.map(w=>{
                  const copy=ws.ledger.copies?.find(c=>c.path===w.path && c.root===r.path);
                  return <button key={w.path} aria-pressed={ws.activeWorktreePath===w.path}
                  title={w.branch+" · "+w.path} onClick={()=>selectTree(w.path)}>
                  {r.isGit?<GitBranch size={14}/>:<FolderOpen size={14}/>}<span>{!r.isGit?(ko?"작업 폴더":"Folder"):w.isMain?(ko?"원본":"Original"):copy?copy.label+" · "+(ko?"작업본":"Copy"):w.branch.startsWith("safe/")?(ko?"안전 작업본":"Safe copy"):w.branch}
                  <small>{!r.isGit?(ko?"이 PC":"This PC"):copy?new Date(copy.time).toLocaleString():w.branch.startsWith("fanout/")?w.branch.split("/").slice(1).join(" · "):[w.branch,w.head].filter(Boolean).join(" · ")}</small></span>
                  {w.dirtyCount>0 && <b>{w.dirtyCount}</b>}
                </button>})}
              </section>)}
            </div>
          </aside> : <Sidebar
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
            onSelectWorktree={selectTree}
            onAddRepo={handleAddRepo}
            openingFolder={ws.openingFolder}
            lang={lang}
            onRemoveRepo={p => {
              if (p === currentRepo?.path && !canLeave()) return;
              if (space.id !== "all") change({ paths: space.paths.filter(x => x !== p) });
              else if (!book.spaces.some(s => s.paths.includes(p)) || confirm(ko ?
                "다른 워크스페이스에서도 이 프로젝트를 숨길까요?" : "Hide this project in other workspaces too?"))
                void ws.removeRepo(p);
            }}
            onOpenNewWorktree={setModalRepo}
            onRequestRemoveWorktree={(repoPath, worktree) => setDeleteTarget({ repoPath, worktree })}
            onRefresh={() => void ws.loadInitial()}
          />}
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
          git={ws.activeIsGit}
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
        <div style={{display:stageMode==="chat"?"contents":"none"}}>
          <ChatPane onFiles={()=>{setInspectorTab("files");setInspectorOpen(true);}} fixDraft={fixDraft} onEnvironment={()=>setEnvOpen(true)}
            original={!!currentRepo?.isGit && ws.activeWorktree?.isMain}
            help={basic && ws.activeWorktreePath ? (page,direct)=>requestHelp({path:ws.activeWorktreePath!,page,direct}) : undefined}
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
            onSendMessage={(text, imgs, b, m, ctx) => {
              const trial = currentRepo && getTrial(currentRepo);
              const isolated = trial && trial.path === ws.activeWorktreePath && trial.branch === ws.activeWorktree?.branch;
              const safety = ko ? "현재 작업본 안에서만 수정하세요. 요청 범위 밖의 기존 기능과 디자인은 유지하고, 원본 병합이나 푸시는 하지 마세요."
                : "Edit only this worktree. Preserve existing behavior and design outside the requested changes. Do not merge into the original or push.";
              return chat.sendMessage(text, imgs, b, m, [isolated && safety,brief,ctx].filter(Boolean).join("\n\n") || undefined);
            }}
            thoughts={thoughts.records}
            branch={ws.activeWorktree?.branch ?? ""}
            onSaveThought={thoughts.unavailable ? undefined : thoughts.save}
            onNotice={ws.setBannerNotice}
            onCancelTurn={(id) => void chat.cancelTurn(id)}
            onAddRepo={handleAddRepo}
            openingFolder={ws.openingFolder}
            lang={lang}
            onOpenTerminal={(preset) => { if(preset==="team")return; setStageMode("terminal"); void ws.spawnPreset(preset); }}
          />
        </div>
        <div style={{ display: stageMode === "terminal" ? "flex" : "none", flex: 1, minHeight: 0, flexDirection: "column" }}>
          <TerminalPane onDraft={ordersFirst?undefined:toChat} ko={ko}
            allSessions={ws.allSessions}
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
          <InspectorPanel key={ws.activeWorktreePath} onDock={setDockLeft}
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
              if (stageMode === "chat") toChat(text);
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
        {ws.activeWorktree && ws.activeIsGit && <span title={ws.activeWorktree.path}>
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
        brief={sharedContext(ws.ledger,fanoutRepo?.path)}
        compareGroup={compareGroup}
        deleteTarget={deleteTarget}
        statuses={wtStatus.statuses}
        onClosePalette={() => setPaletteOpen(false)}
        onCloseQuickOpen={() => setQuickOpenMode(null)}
        onSelectFile={(relPath, line) => {
          setInspectorOpen(true);
          setInspectorTab("files");
          openFile(relPath,line);
        }}
        onCloseNewWorktree={() => setModalRepo(null)}
        onCreateWorktree={ws.createWorktree}
        onCloseEnv={() => setEnvOpen(false)}
        onCloseFanout={() => setFanoutRepo(null)}
        onFanoutLaunched={(repoPath, group) => {
          void ws.loadInitial().then(() => setCompareKey({ repoPath, group }));
        }}
        onCloseCompare={() => setCompareKey(null)}
        onOpenWorktree={selectTree}
        onWorktreeMerged={(path, cleaned) => void ws.worktreeMerged(path, cleaned)}
        onCloseDelete={() => setDeleteTarget(null)}
        onConfirmDelete={ws.removeWorktree}
        onRefreshRepos={() => void ws.refreshRepos()}
      />
    </div>
    </WorkContext.Provider>
  );
}
