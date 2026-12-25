import path from "node:path";

import { type BrowserWindow, dialog, ipcMain } from "electron";

import type { BranchCleanup, CreateWorktreeParams, RepoState, UiLayoutState } from "../../shared/types";
import {
  createWorktree,
  detectWorktreeSetupScript,
  listBranches,
  removeWorktree,
  resolveWorkspacePath,
} from "../git/worktrees";
import type { PtyManager } from "../pty/manager";
import type { PersistedState, WorkspaceStore } from "../store";

export interface RepoIpcDeps {
  getWindow: () => BrowserWindow | null;
  store: WorkspaceStore;
  getState: () => PersistedState;
  setState: (next: PersistedState) => void;
  loadAllRepos: () => Promise<RepoState[]>;
  ptyManager: PtyManager;
  notifyStateChanged: () => void;
}

export function registerRepoIpc(deps: RepoIpcDeps): void {
  ipcMain.handle("repos:list", () => deps.loadAllRepos());

  ipcMain.handle("repos:pick", async () => {
    const win = deps.getWindow();
    if (!win) return null;
    const picked = await dialog.showOpenDialog(win, {
      title: "Select a Git Repository or Folder",
      properties: ["openDirectory"],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;
    return picked.filePaths[0];
  });

  ipcMain.handle("repos:add", async (_ev, repoPath: string) => {
    const { root } = await resolveWorkspacePath(repoPath);
    const cur = deps.getState();
    if (!cur.repoPaths.includes(root)) {
      const next = { ...cur, repoPaths: [...cur.repoPaths, root] };
      deps.setState(next);
      deps.store.save(next);
    }
    return deps.loadAllRepos();
  });

  ipcMain.handle("repos:remove", async (_ev, repoPath: string) => {
    const resolved = path.resolve(repoPath);
    const cur = deps.getState();
    const next = {
      ...cur,
      repoPaths: cur.repoPaths.filter((p) => path.resolve(p) !== resolved),
    };
    deps.setState(next);
    deps.store.save(next);
    return deps.loadAllRepos();
  });

  ipcMain.handle("worktrees:branches", (_ev, repoPath: string) => listBranches(repoPath));
  ipcMain.handle("worktrees:detect-setup", (_ev, repoPath: string) =>
    detectWorktreeSetupScript(repoPath),
  );

  ipcMain.handle("worktrees:create", async (_ev, params: CreateWorktreeParams) => {
    const createdPath = await createWorktree(params);
    const setupCmd = params.setupScript?.trim();
    if (setupCmd) {
      const setupSession = deps.ptyManager.spawn(createdPath, "shell", 110, 32);
      setTimeout(() => deps.ptyManager.write(setupSession.id, `${setupCmd}\n`), 300);
      deps.notifyStateChanged();
    }
    const repos = await deps.loadAllRepos();
    return { repos, createdPath };
  });

  ipcMain.handle(
    "worktrees:remove",
    async (
      _ev,
      repoPath: string,
      worktreePath: string,
      force = false,
      branchMode: BranchCleanup = "none",
    ) => {
      await removeWorktree(repoPath, worktreePath, force, branchMode, () =>
        deps.ptyManager.closeAllForWorktree(worktreePath),
      );
      return deps.loadAllRepos();
    },
  );

  ipcMain.handle("layout:get", () => deps.getState().layout ?? {});
  ipcMain.handle("layout:save", (_ev, layout: UiLayoutState) => {
    const cur = deps.getState();
    const next = { ...cur, layout: { ...(cur.layout ?? {}), ...layout } };
    deps.setState(next);
    deps.store.save(next);
  });
}
