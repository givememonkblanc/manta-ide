import fs from "node:fs";
import { resolveSafePath } from "../git/paths";
import { runGit } from "../git/worktrees";
import { isWindows } from "../platform";
import { ipcMain } from "electron";

import {
  getGitDiff,
  getGitStatus,
  gitCommit,
  gitCreatePr,
  gitDiscard,
  gitPull,
  gitPush,
  gitStage,
  gitUnstage,
} from "../git/actions";
import { getMergeBaseFile, getBranchChanges, getBranchDiff, getBranchSummary } from "../git/branch";
import { mergeWorktree, undoMerge } from "../git/merge";
import { listWorktreeDir, readWorktreeFile, writeWorktreeFile } from "../git/files";
import { listAllWorktreeFiles, searchWorktreeText } from "../git/search";
import { discoverWorktreeTasks } from "../git/tasks";
import type { PtyManager } from "../pty/manager";
import type { MergeStrategy, UndoMergeParams, WorkspaceTask } from "../../shared/types";

export function registerGitAndFileIpc(ptyManager: PtyManager): void {
  ipcMain.handle("files:list", (_ev, worktreePath: string, relDir?: string) =>
    listWorktreeDir(worktreePath, relDir),
  );
  ipcMain.handle("files:list-all", (_ev, worktreePath: string) =>
    listAllWorktreeFiles(worktreePath),
  );
  ipcMain.handle("files:search", (_ev, worktreePath: string, query: string) =>
    searchWorktreeText(worktreePath, query),
  );
  ipcMain.handle("tasks:installed", (_ev, path:string) => {
    try {
      const dir=resolveSafePath(path,"node_modules");
      return fs.existsSync(dir) && fs.readdirSync(dir).length>0;
    } catch { return false; }
  });
  ipcMain.handle("tasks:list", (_ev, worktreePath: string) => discoverWorktreeTasks(worktreePath));
  ipcMain.handle("git:log", async (_ev, path:string, since?:string, limit=10) => {
    const count = Number.isInteger(limit) ? Math.max(1, Math.min(100, limit)) : 10;
    const raw = await runGit(path, ["log", "-n", String(count), "--format=%H%x00%s%x00%an%x00%aI",
      ...(since ? ["--since=" + since] : []), "HEAD", "--"]);
    return raw.trim().split("\n").filter(Boolean).map(line => {
      const [hash, subject, author, date] = line.split("\0");
      return { hash, subject, author, date };
    });
  });
  ipcMain.handle("tasks:run", (_ev, worktreePath: string, task: WorkspaceTask, direct?:boolean) => {
    if (direct) {
      // Start a foreground process so its exit code and lifetime belong to this task.
      const cmd = isWindows ? ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", task.command]
        : ["/bin/sh", "-c", task.command];
      return ptyManager.spawn(worktreePath, "shell", 110, 32, cmd, task.name);
    }
    const session = ptyManager.spawn(worktreePath, "shell", 110, 32, undefined, `task: ${task.name}`);
    setTimeout(() => ptyManager.write(session.id, `${task.command}\n`), 260);
    return session;
  });
  ipcMain.handle("files:read", (_ev, worktreePath: string, relPath: string) =>
    readWorktreeFile(worktreePath, relPath),
  );
  ipcMain.handle("files:write", (_ev, worktreePath: string, relPath: string, content: string) =>
    writeWorktreeFile(worktreePath, relPath, content),
  );
  ipcMain.handle("git:branch-summary", (_ev, worktreePath: string, base?: string) =>
    getBranchSummary(worktreePath, base),
  );
  ipcMain.handle("git:merge-base-file", (_ev, source: string, target: string, path: string) =>
    getMergeBaseFile(source, target, path),
  );
  ipcMain.handle("git:branch-changes", (_ev, worktreePath: string, base?: string) =>
    getBranchChanges(worktreePath, base),
  );
  ipcMain.handle("git:branch-diff", (_ev, worktreePath: string, relPath?: string, base?: string) =>
    getBranchDiff(worktreePath, relPath, base),
  );
  ipcMain.handle(
    "git:merge",
    (_ev, worktreePath: string, strategy: MergeStrategy, message?: string, cleanup = false) =>
      mergeWorktree(worktreePath, strategy, message, cleanup, () =>
        ptyManager.closeAllForWorktree(worktreePath),
      ),
  );
  ipcMain.handle("git:undo-merge", (_ev, params: UndoMergeParams) => undoMerge(params));
  ipcMain.handle("git:status", (_ev, worktreePath: string) => getGitStatus(worktreePath));
  ipcMain.handle("git:diff", (_ev, worktreePath: string, relPath?: string) =>
    getGitDiff(worktreePath, relPath),
  );
  ipcMain.handle("git:stage", (_ev, worktreePath: string, relPath?: string) =>
    gitStage(worktreePath, relPath),
  );
  ipcMain.handle("git:unstage", (_ev, worktreePath: string, relPath?: string) =>
    gitUnstage(worktreePath, relPath),
  );
  ipcMain.handle("git:discard", (_ev, worktreePath: string, relPath: string) =>
    gitDiscard(worktreePath, relPath),
  );
  ipcMain.handle("git:commit", (_ev, worktreePath: string, message: string) =>
    gitCommit(worktreePath, message),
  );
  ipcMain.handle("git:push", (_ev, worktreePath: string) => gitPush(worktreePath));
  ipcMain.handle("git:pull", (_ev, worktreePath: string) => gitPull(worktreePath));
  ipcMain.handle("git:create-pr", (_ev, worktreePath: string, title: string, body?: string) =>
    gitCreatePr(worktreePath, title, body),
  );
}
