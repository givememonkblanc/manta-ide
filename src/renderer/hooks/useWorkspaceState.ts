import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type {
  AgentPresetId,
  BranchCleanup,
  InspectorTabId,
  RepoState,
  SplitDirection,
  TerminalSessionInfo,
  UiLayoutState,
  WorktreeInfo,
  WorkspaceTask,
} from "../../shared/types";
import { currentStrings, useLang } from "../i18n";

import { focusPath, scope, type Space } from "../features/studio/book";

interface UseWorkspaceStateOptions {
  space: Space;
  include: (path: string) => void;
  sidebarWidth: number;
  inspectorWidth: number;
  setSidebarWidth: (w: number) => void;
  setInspectorWidth: (w: number) => void;
  inspectorTab: InspectorTabId;
  setInspectorTab: (t: InspectorTabId) => void;
  previewUrl: string;
  setPreviewUrl: (u: string) => void;
  splitDirection: SplitDirection;
  setSplitDirection: (d: SplitDirection) => void;
  onOpenPreview: () => void;
}

export function useWorkspaceState(opts: UseWorkspaceStateOptions) {
  const [ledger,setLedger] = useState<NonNullable<UiLayoutState["agents"]>>({briefs:{},seen:[],history:[]});
  const [catalog, setRepos] = useState<RepoState[]>([]);
  const [ready, setReady] = useState(false);
  const repos = useMemo(() => scope(catalog, opts.space), [catalog, opts.space.id, opts.space.paths]);
  const lang=useLang();
  const [requested, setActiveWorktreePath] = useState<string | null>(opts.space.focus);
  const activeWorktreePath = focusPath(repos, requested);
  const [taskList, setTaskList] = useState<{ path: string; tasks: WorkspaceTask[] } | null>(null);
  const tasks = taskList?.path === activeWorktreePath ? taskList.tasks : [];
  const [allSessions, setSessions] = useState<TerminalSessionInfo[]>([]);
  const sessions = useMemo(() => allSessions.filter(s => repos.some(r =>
    r.worktrees.some(w => w.path === s.worktreePath))), [allSessions, repos]);
  const [activeSessionByWt, setActiveSessionByWt] = useState<Record<string, string>>({});
  const [splitSessionByWt, setSplitSessionByWt] = useState<Record<string, string | null>>({});
  const [unreadIds, setUnreadIds] = useState<Set<string>>(new Set());
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [openingFolder, setOpeningFolder] = useState(false);

  const noticeTimerRef = useRef<number | null>(null);
  const showNotice = useCallback((msg: string) => {
    setBannerNotice(msg);
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => {
      setBannerNotice(null);
      noticeTimerRef.current = null;
    }, 4000);
  }, []);

  const restoredLayoutRef = useRef(false);

  const loadInitial = useCallback(async () => {
    try {
      const [repoList, termList, layout] = await Promise.all([
        window.ide.listRepos(),
        window.ide.listTerminals(),
        window.ide.getLayout().catch((): UiLayoutState => ({})),
      ]);
      setRepos(repoList);
      setSessions(termList);

      if (!restoredLayoutRef.current) {
        restoredLayoutRef.current = true;
        if (layout.agents?.briefs && Array.isArray(layout.agents.history) && Array.isArray(layout.agents.seen))
          setLedger(layout.agents);
        if (!opts.space.layout) {
          if (typeof layout.sidebarWidth === "number") opts.setSidebarWidth(layout.sidebarWidth);
          if (typeof layout.inspectorWidth === "number") opts.setInspectorWidth(layout.inspectorWidth);
          if (layout.inspectorTab) opts.setInspectorTab(layout.inspectorTab);
          if (layout.previewUrl) opts.setPreviewUrl(layout.previewUrl);
          if (layout.splitDirection) opts.setSplitDirection(layout.splitDirection);
        }

        if (termList.length === 0 && Array.isArray(layout.savedTabs) && layout.savedTabs.length > 0) {
          const validTabs = layout.savedTabs
            .filter((t) => repoList.some((r) => r.worktrees.some((w) => w.path === t.worktreePath)))
            .slice(0, 8);
          const restored: TerminalSessionInfo[] = [];
          for (const t of validTabs) {
            try {
              restored.push(await window.ide.spawnTerminal(t.worktreePath, t.preset, 110, 32));
            } catch {
              // Skip tabs whose command is unavailable.
            }
          }
          if (restored.length > 0) setSessions(restored);
        }
      }

      setReady(true);
      setActiveWorktreePath((prev) => {
        if (prev && repoList.some((r) => r.worktrees.some((w) => w.path === prev))) {
          return prev;
        }
        if (
          layout.activeWorktreePath &&
          repoList.some((r) => r.worktrees.some((w) => w.path === layout.activeWorktreePath))
        ) {
          return layout.activeWorktreePath;
        }
        return repoList[0]?.worktrees[0]?.path ?? null;
      });
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const refreshRepos = useCallback(async () => {
    try {
      setRepos(await window.ide.listRepos());
    } catch {
      // Non-fatal background refresh error.
    }
  }, []);

  const activeEntry = useMemo((): { repo: RepoState; worktree: WorktreeInfo } | null => {
    if (!activeWorktreePath) return null;
    for (const r of repos) {
      const found = r.worktrees.find((w) => w.path === activeWorktreePath);
      if (found) return { repo: r, worktree: found };
    }
    return null;
  }, [repos, activeWorktreePath]);

  const activeWorktree = activeEntry?.worktree ?? null;
  const activeIsGit = activeEntry?.repo.isGit ?? true;

  const activeSessionId = useMemo(() => {
    if (!activeWorktreePath) return null;
    const wtSessions = sessions.filter((s) => s.worktreePath === activeWorktreePath);
    if (wtSessions.length === 0) return null;
    const saved = activeSessionByWt[activeWorktreePath];
    if (saved && wtSessions.some((s) => s.id === saved)) return saved;
    return wtSessions[wtSessions.length - 1].id;
  }, [activeWorktreePath, sessions, activeSessionByWt]);

  const splitSessionId = useMemo(() => {
    if (!activeWorktreePath) return null;
    const saved = splitSessionByWt[activeWorktreePath] ?? null;
    if (!saved || saved === activeSessionId) return null;
    return sessions.some((s) => s.id === saved && s.worktreePath === activeWorktreePath)
      ? saved
      : null;
  }, [activeWorktreePath, splitSessionByWt, activeSessionId, sessions]);

  const visibleIdsRef = useRef<Set<string>>(new Set());
  visibleIdsRef.current = new Set(
    [activeSessionId, splitSessionId].filter((id): id is string => Boolean(id)),
  );

  useEffect(() => {
    if (!activeSessionId && !splitSessionId) return;
    setUnreadIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const id of [activeSessionId, splitSessionId]) {
        if (id && next.delete(id)) changed = true;
      }
      return changed ? next : prev;
    });
  }, [activeSessionId, splitSessionId]);

  useEffect(() => {
    void loadInitial();
    const unsubData = window.ide.onTerminalData(({ sessionId }) => {
      if (!visibleIdsRef.current.has(sessionId)) {
        setUnreadIds((prev) => {
          if (prev.has(sessionId)) return prev;
          const next = new Set(prev);
          next.add(sessionId);
          return next;
        });
      }
    });
    const unsubExit = window.ide.onTerminalExit(({ sessionId, exitCode }) => {
      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? { ...s, running: false, exitCode } : s)),
      );
    });
    const unsubState = window.ide.onStateChanged(() => void loadInitial());
    const unsubPreview = window.ide.onPreviewOpen((url) => {
      opts.setPreviewUrl(url);
      opts.onOpenPreview();
    });
    return () => {
      unsubData();
      unsubExit();
      unsubState();
      unsubPreview();
    };
  }, [loadInitial]);

  const lastSeen=useRef(ledger.seen);
  useEffect(() => {
    if (!restoredLayoutRef.current || !ready) return;
    const persist = () => {
      const savedTabs = allSessions
        .filter((s) => s.running)
        .slice(0, 8)
        .map((s) => ({ worktreePath: s.worktreePath, preset: s.preset }));
      void window.ide.saveLayout({
        activeWorktreePath,
        sidebarWidth: opts.sidebarWidth,
        inspectorWidth: opts.inspectorWidth,
        inspectorTab: opts.inspectorTab,
        previewUrl: opts.previewUrl,
        splitDirection: opts.splitDirection,
        savedTabs, agents:ledger,
      });
    };
    // Record a review immediately, even if the user closes the window next.
    if (lastSeen.current !== ledger.seen) {
      lastSeen.current=ledger.seen;
      persist();
      return;
    }
    const t=setTimeout(persist,500);
    return () => clearTimeout(t);
  }, [
    activeWorktreePath,
    opts.sidebarWidth,
    opts.inspectorWidth,
    opts.inspectorTab,
    opts.previewUrl,
    opts.splitDirection,
    allSessions, ledger, ready,
  ]);

  useEffect(() => {
    if (!activeWorktreePath) {
      setTaskList(null);
      return;
    }
    let active = true;
    void window.ide
      .listTasks(activeWorktreePath)
      .then((list) => {
        if (active) setTaskList({ path: activeWorktreePath, tasks: list });
      })
      .catch(() => {
        if (active) setTaskList(null);
      });
    return () => {
      active = false;
    };
  }, [activeWorktreePath]);

  const spawnPreset = useCallback(
    async (preset: AgentPresetId) => {
      if (!activeWorktreePath) return;
      setBannerError(null);
      try {
        if (preset!=="shell" && preset!=="manta-native" && window.ide.checkEnvironment) {
          const id=preset.replace(/^manta-/,"");
          const report=await window.ide.checkEnvironment();
          const tool=report.tools.find(t=>t.id===id);
          if(tool && !tool.found){
            const ko=lang==="ko";
            setBannerError(tool.label+(ko?"을 찾지 못했어요. 환경 진단에서 설치 방법을 확인하거나 다른 AI를 선택하세요.":" is unavailable. Check Environment or choose another agent."));
            return;
          }
        }
        const created = await window.ide.spawnTerminal(activeWorktreePath, preset, 110, 32);
        setSessions((prev) => [...prev, created]);
        setActiveSessionByWt((prev) => ({ ...prev, [activeWorktreePath]: created.id }));
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    },
    [activeWorktreePath,lang],
  );

  const closeSession = useCallback(
    async (sessionId: string) => {
      await window.ide.closeTerminal(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setUnreadIds((prev) => {
        if (!prev.has(sessionId)) return prev;
        const next = new Set(prev);
        next.delete(sessionId);
        return next;
      });
      if (activeWorktreePath && splitSessionByWt[activeWorktreePath] === sessionId) {
        setSplitSessionByWt((prev) => ({ ...prev, [activeWorktreePath]: null }));
      }
    },
    [activeWorktreePath, splitSessionByWt],
  );

  const toggleSplit = useCallback(async () => {
    if (!activeWorktreePath || !activeSessionId) return;
    if (splitSessionId) {
      setSplitSessionByWt((prev) => ({ ...prev, [activeWorktreePath]: null }));
      return;
    }
    const other = sessions.find(
      (s) => s.worktreePath === activeWorktreePath && s.id !== activeSessionId,
    );
    if (other) {
      setSplitSessionByWt((prev) => ({ ...prev, [activeWorktreePath]: other.id }));
      return;
    }
    try {
      const companion = await window.ide.spawnTerminal(activeWorktreePath, "shell", 80, 32);
      setSessions((prev) => [...prev, companion]);
      setSplitSessionByWt((prev) => ({ ...prev, [activeWorktreePath]: companion.id }));
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : String(err));
    }
  }, [activeWorktreePath, activeSessionId, splitSessionId, sessions]);

  const selectSession = useCallback(
    (sessionId: string, path = activeWorktreePath) => {
      if (!path) return;
      if (path !== activeWorktreePath) {
        setActiveSessionByWt(prev => ({...prev,[path]:sessionId}));
        return;
      }
      if (splitSessionId === sessionId) {
        setSplitSessionByWt((prev) => ({ ...prev, [activeWorktreePath]: activeSessionId }));
      }
      setActiveSessionByWt((prev) => ({ ...prev, [activeWorktreePath]: sessionId }));
    },
    [activeWorktreePath, splitSessionId, activeSessionId],
  );

  const addRepo = useCallback(async (onOpenedName?: (name: string) => string) => {
    setBannerError(null);
    setBannerNotice(null);
    setOpeningFolder(true);
    try {
      const picked = await window.ide.pickRepoFolder(currentStrings().pickFolderDialogTitle);
      if (!picked) return;
      // The dialog is closed; say what is happening while Git state is read.
      const pickedName = picked.split(/[\\/]/).filter(Boolean).pop() ?? picked;
      setBannerNotice(currentStrings().loadingFolder(pickedName));
      const updated = await window.ide.addRepo(picked);
      setRepos(updated);
      const added =
        updated.find((r) => r.worktrees.some((w) => w.path === picked)) ?? updated.at(-1);
      if (added) opts.include(added.path);
      if (added?.worktrees[0]) setActiveWorktreePath(added.worktrees[0].path);
      if (added) {
        showNotice((onOpenedName ?? currentStrings().openedFolder)(added.name));
        return added;
      }
    } catch (err) {
      setBannerNotice(null);
      setBannerError(err instanceof Error ? err.message : String(err));
    } finally {
      setOpeningFolder(false);
    }
  }, [showNotice, opts.include]);

  const removeRepo = useCallback(
    async (repoPath: string) => {
      const removedName = repos.find((r) => r.path === repoPath)?.name;
      const updated = await window.ide.removeRepo(repoPath);
      setRepos(updated);
      if (removedName) showNotice(currentStrings().removedFromList(removedName));
      if (
        activeWorktreePath &&
        !updated.some((r) => r.worktrees.some((w) => w.path === activeWorktreePath))
      ) {
        setActiveWorktreePath(updated[0]?.worktrees[0]?.path ?? null);
      }
    },
    [activeWorktreePath, repos, showNotice],
  );

  const createWorktree = useCallback(
    async (repoPath: string, branchName: string, baseRef: string, setupScript?: string) => {
      const { repos: updated, createdPath } = await window.ide.createWorktree({
        repoPath,
        branchName,
        baseRef,
        setupScript,
      });
      setRepos(updated);
      setActiveWorktreePath(createdPath);
    },
    [],
  );

  const removeWorktree = useCallback(
    async (repoPath: string, worktreePath: string, force: boolean, branchMode: BranchCleanup) => {
      const updated = await window.ide.removeWorktree(repoPath, worktreePath, force, branchMode);
      setRepos(updated);
      setSessions((prev) => prev.filter((s) => s.worktreePath !== worktreePath));
      if (activeWorktreePath === worktreePath) {
        setActiveWorktreePath(updated[0]?.worktrees[0]?.path ?? null);
      }
    },
    [activeWorktreePath],
  );

  /** Syncs UI state after a merge; when the worktree was cleaned up, move focus to its repo's main worktree. */
  const worktreeMerged = useCallback(
    async (worktreePath: string, cleaned: boolean) => {
      const owner = repos.find((r) => r.worktrees.some((w) => w.path === worktreePath));
      const updated = await window.ide.listRepos();
      setRepos(updated);
      if (!cleaned) return;
      setSessions((prev) => prev.filter((s) => s.worktreePath !== worktreePath));
      if (activeWorktreePath === worktreePath) {
        const next = updated.find((r) => r.path === owner?.path) ?? updated[0];
        setActiveWorktreePath(next?.worktrees.find((w) => w.isMain)?.path ?? next?.worktrees[0]?.path ?? null);
      }
    },
    [repos, activeWorktreePath],
  );

  const sendCommentToAgent = useCallback(
    async (comment: string) => {
      if (activeSessionId) {
        window.ide.writeTerminal(activeSessionId, comment);
        return;
      }
      if (!activeWorktreePath) return;
      const created = await window.ide.spawnTerminal(activeWorktreePath, "manta-native", 110, 32);
      setSessions((prev) => [...prev, created]);
      setActiveSessionByWt((prev) => ({ ...prev, [activeWorktreePath]: created.id }));
      setTimeout(() => window.ide.writeTerminal(created.id, comment), 500);
    },
    [activeSessionId, activeWorktreePath],
  );

  const selectCreatedSession = useCallback((session: TerminalSessionInfo) => {
    setSessions((prev) => [...prev, session]);
    setActiveSessionByWt((prev) => ({ ...prev, [session.worktreePath]: session.id }));
  }, []);

  const runTask = useCallback(
    async (task: WorkspaceTask) => {
      if (!activeWorktreePath) return;
      setBannerError(null);
      try {
        selectCreatedSession(await window.ide.runTask(activeWorktreePath, task));
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    },
    [activeWorktreePath, selectCreatedSession],
  );

  const renameSession = useCallback(async (sessionId: string, title: string) => {
    const updated = await window.ide.renameTerminal(sessionId, title);
    if (!updated) return;
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? updated : s)));
  }, []);

  const restartSession = useCallback(
    async (sessionId: string) => {
      setBannerError(null);
      try {
        const restarted = await window.ide.restartTerminal(sessionId);
        setSessions((prev) => [...prev.filter((s) => s.id !== sessionId), restarted]);
        const path = restarted.worktreePath;
        if (path) {
          setActiveSessionByWt((prev) => ({ ...prev, [path]: restarted.id }));
          if (splitSessionByWt[path] === sessionId) {
            setSplitSessionByWt((prev) => ({ ...prev, [path]: restarted.id }));
          }
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : String(err));
      }
    },
    [splitSessionByWt],
  );

  return {
    ledger, setLedger, catalog, ready, repos, allSessions,
    tasks,
    sessions,
    activeWorktreePath,
    setActiveWorktreePath,
    activeWorktree,
    activeIsGit,
    activeSessionId,
    splitSessionId,
    unreadIds,
    bannerError,
    setBannerError,
    bannerNotice,
    setBannerNotice,
    openingFolder,
    loadInitial,
    refreshRepos,
    spawnPreset,
    runTask,
    selectCreatedSession,
    renameSession,
    restartSession,
    closeSession,
    toggleSplit,
    selectSession,
    addRepo,
    removeRepo,
    createWorktree,
    removeWorktree,
    worktreeMerged,
    sendCommentToAgent,
  };
}
