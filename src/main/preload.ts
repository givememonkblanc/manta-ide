import { contextBridge, ipcRenderer } from "electron";

import type {
  AgentPresetId,
  ChatBackendId,
  ChatImageAttachment,
  ChatMode,
  ChatStreamEvent,
  CreateWorktreeParams,
  HubConfig,
  HubNodeCommand,
  IdeApi,
  SharedMediaItem,
  TerminalExitEvent,
  TerminalOutputEvent,
  UiLayoutState,
  WorkspaceTask,
  UndoMergeParams,
} from "../shared/types";

const api: IdeApi = {
  capabilities: { remote: true, hub: true, embedded: true, imagePicker: true },
  inspectEmbedded: (dir) => ipcRenderer.invoke("embedded:inspect", dir),
  createEmbedded: (dir, board) => ipcRenderer.invoke("embedded:create", dir, board),
  runEmbedded: (dir, action, environment, port) => ipcRenderer.invoke("embedded:run", dir, action, environment, port),
  listRepos: () => ipcRenderer.invoke("repos:list"),
  pickRepoFolder: () => ipcRenderer.invoke("repos:pick"),
  addRepo: (repoPath: string) => ipcRenderer.invoke("repos:add", repoPath),
  removeRepo: (repoPath: string) => ipcRenderer.invoke("repos:remove", repoPath),
  createWorktree: (params: CreateWorktreeParams) => ipcRenderer.invoke("worktrees:create", params),
  removeWorktree: (repoPath: string, worktreePath: string, force?: boolean, branchMode?: string) =>
    ipcRenderer.invoke("worktrees:remove", repoPath, worktreePath, force, branchMode),
  listBranches: (repoPath: string) => ipcRenderer.invoke("worktrees:branches", repoPath),
  detectSetupScript: (repoPath: string) => ipcRenderer.invoke("worktrees:detect-setup", repoPath),

  listDir: (worktreePath: string, relDir?: string) =>
    ipcRenderer.invoke("files:list", worktreePath, relDir),
  listAllFiles: (worktreePath: string) => ipcRenderer.invoke("files:list-all", worktreePath),
  searchFiles: (worktreePath: string, query: string) =>
    ipcRenderer.invoke("files:search", worktreePath, query),
  listTasks: (worktreePath: string) => ipcRenderer.invoke("tasks:list", worktreePath),
  runTask: (worktreePath: string, task: WorkspaceTask) =>
    ipcRenderer.invoke("tasks:run", worktreePath, task),
  readFile: (worktreePath: string, relPath: string) =>
    ipcRenderer.invoke("files:read", worktreePath, relPath),
  writeFile: (worktreePath: string, relPath: string, content: string) =>
    ipcRenderer.invoke("files:write", worktreePath, relPath, content),
  runCheck: (worktreePath: string, command: string, timeoutMs?: number) =>
    ipcRenderer.invoke("check:run", worktreePath, command, timeoutMs),
  checkEnvironment: () => ipcRenderer.invoke("env:check"),
  gitBranchSummary: (worktreePath: string, base?: string) =>
    ipcRenderer.invoke("git:branch-summary", worktreePath, base),
  gitBranchChanges: (worktreePath: string, base?: string) =>
    ipcRenderer.invoke("git:branch-changes", worktreePath, base),
  gitBranchDiff: (worktreePath: string, relPath?: string, base?: string) =>
    ipcRenderer.invoke("git:branch-diff", worktreePath, relPath, base),
  mergeWorktree: (worktreePath: string, strategy: string, message?: string, cleanup?: boolean) =>
    ipcRenderer.invoke("git:merge", worktreePath, strategy, message, cleanup),
  undoMerge: (params: UndoMergeParams) => ipcRenderer.invoke("git:undo-merge", params),
  gitStatus: (worktreePath: string) => ipcRenderer.invoke("git:status", worktreePath),
  gitDiff: (worktreePath: string, relPath?: string) =>
    ipcRenderer.invoke("git:diff", worktreePath, relPath),
  gitStage: (worktreePath: string, relPath?: string) =>
    ipcRenderer.invoke("git:stage", worktreePath, relPath),
  gitUnstage: (worktreePath: string, relPath?: string) =>
    ipcRenderer.invoke("git:unstage", worktreePath, relPath),
  gitDiscard: (worktreePath: string, relPath: string) =>
    ipcRenderer.invoke("git:discard", worktreePath, relPath),
  gitCommit: (worktreePath: string, message: string) =>
    ipcRenderer.invoke("git:commit", worktreePath, message),
  gitPush: (worktreePath: string) => ipcRenderer.invoke("git:push", worktreePath),
  gitPull: (worktreePath: string) => ipcRenderer.invoke("git:pull", worktreePath),
  gitCreatePr: (worktreePath: string, title: string, body?: string) =>
    ipcRenderer.invoke("git:create-pr", worktreePath, title, body),

  getLayout: () => ipcRenderer.invoke("layout:get"),
  saveLayout: (layout: UiLayoutState) => ipcRenderer.invoke("layout:save", layout),

  readClipboardText: () => ipcRenderer.invoke("clipboard:read"),
  writeClipboardText: (text: string) => ipcRenderer.invoke("clipboard:write", text),

  listTerminals: () => ipcRenderer.invoke("pty:list"),
  spawnTerminal: (worktreePath: string, preset: AgentPresetId, cols?: number, rows?: number) =>
    ipcRenderer.invoke("pty:spawn", worktreePath, preset, cols, rows),
  getTerminalBuffer: (sessionId: string) => ipcRenderer.invoke("pty:buffer", sessionId),
  writeTerminal: (sessionId: string, data: string) => {
    ipcRenderer.send("pty:write", sessionId, data);
  },
  resizeTerminal: (sessionId: string, cols: number, rows: number) => {
    ipcRenderer.send("pty:resize", sessionId, cols, rows);
  },
  renameTerminal: (sessionId: string, title: string) =>
    ipcRenderer.invoke("pty:rename", sessionId, title),
  restartTerminal: (sessionId: string) => ipcRenderer.invoke("pty:restart", sessionId),
  closeTerminal: (sessionId: string) => ipcRenderer.invoke("pty:close", sessionId),

  onTerminalData: (cb: (ev: TerminalOutputEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: TerminalOutputEvent) => cb(payload);
    ipcRenderer.on("pty:data", listener);
    return () => ipcRenderer.removeListener("pty:data", listener);
  },
  onTerminalExit: (cb: (ev: TerminalExitEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: TerminalExitEvent) => cb(payload);
    ipcRenderer.on("pty:exit", listener);
    return () => ipcRenderer.removeListener("pty:exit", listener);
  },
  onStateChanged: (cb: () => void) => {
    const listener = () => cb();
    ipcRenderer.on("ide:state-changed", listener);
    return () => ipcRenderer.removeListener("ide:state-changed", listener);
  },
  onPreviewOpen: (cb: (url: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, url: string) => cb(url);
    ipcRenderer.on("ide:preview-open", listener);
    return () => ipcRenderer.removeListener("ide:preview-open", listener);
  },
  onMediaAdded: (cb: (item: SharedMediaItem) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, item: SharedMediaItem) => cb(item);
    ipcRenderer.on("ide:media-added", listener);
    return () => ipcRenderer.removeListener("ide:media-added", listener);
  },

  remoteStatus: () => ipcRenderer.invoke("remote:status"),
  remoteStart: (port?: number) => ipcRenderer.invoke("remote:start", port),
  remoteStop: () => ipcRenderer.invoke("remote:stop"),
  mediaList: () => ipcRenderer.invoke("media:list"),

  chatList: (worktreePath?: string) => ipcRenderer.invoke("chat:list", worktreePath),
  chatCreate: (worktreePath: string, backend?: ChatBackendId, mode?: ChatMode) =>
    ipcRenderer.invoke("chat:create", worktreePath, backend, mode),
  chatSetMode: (threadId: string, mode: ChatMode) =>
    ipcRenderer.invoke("chat:set-mode", threadId, mode),
  chatSend: (threadId: string, text: string, images?: ChatImageAttachment[]) =>
    ipcRenderer.invoke("chat:send", threadId, text, images),
  chatCancel: (threadId: string) => ipcRenderer.invoke("chat:cancel", threadId),
  chatDelete: (threadId: string) => ipcRenderer.invoke("chat:delete", threadId),
  chatPickImage: () => ipcRenderer.invoke("chat:pick-image"),
  onChatEvent: (cb: (ev: ChatStreamEvent) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, ev: ChatStreamEvent) => cb(ev);
    ipcRenderer.on("chat:event", listener);
    return () => ipcRenderer.removeListener("chat:event", listener);
  },

  hubGetConfig: () => ipcRenderer.invoke("hub:get-config"),
  hubSetConfig: (cfg: HubConfig) => ipcRenderer.invoke("hub:set-config", cfg),
  hubStartLocal: (backend?: "agy" | "codex" | "auto") =>
    ipcRenderer.invoke("hub:start-local", backend),
  hubStopLocal: () => ipcRenderer.invoke("hub:stop-local"),
  hubListDevices: () => ipcRenderer.invoke("hub:devices"),
  hubGetScreen: (nodeId: string) => ipcRenderer.invoke("hub:screen", nodeId),
  hubSendCommand: (nodeId: string, cmd: HubNodeCommand) =>
    ipcRenderer.invoke("hub:command", nodeId, cmd),
  hubGetChat: () => ipcRenderer.invoke("hub:chat-list"),
  hubPostChat: (device: string | undefined, message: string) =>
    ipcRenderer.invoke("hub:chat-post", device, message),
  hubResolveHelp: (nodeId: string) => ipcRenderer.invoke("hub:resolve-help", nodeId),
};

contextBridge.exposeInMainWorld("ide", api);
