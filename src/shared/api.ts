import type { CheckResult } from "./check";
import type { EnvironmentReport } from "./environment";
import type {
  ChatBackendId,
  ChatImageAttachment,
  ChatMode,
  ChatStreamEvent,
  ChatThread,
} from "./chat";
import type { HubChatEntry, HubConfig, HubDeviceView, HubNodeCommand } from "./hub";
import type { AgentPresetId } from "./presets";
import type { RemoteServerStatus, SharedMediaItem } from "./remote";
import type {
  TerminalBufferSnapshot,
  TerminalExitEvent,
  TerminalOutputEvent,
  TerminalSessionInfo,
} from "./terminal";
import type {
  BranchCleanup,
  CreateWorktreeParams,
  FileTreeEntry,
  BranchChangeEntry,
  BranchSummary,
  GitChangeEntry,
  MergeResult,
  MergeStrategy,
  UndoMergeParams,
  UndoMergeResult,
  RepoState,
  SearchMatch,
  UiLayoutState,
  WorkspaceTask,
} from "./workspace";

import type { EmbeddedAction, EmbeddedBoard, EmbeddedProject } from "./embedded";

/**
 * Features that depend on the host shell. The Electron build supports everything; the native Rust
 * shell leaves out what it has not implemented yet, and the UI hides those entry points instead of
 * showing controls that silently do nothing.
 */
export interface IdeCapabilities {
  /** Phone access via Manta Remote. */
  remote: boolean;
  /** Remote devices (manta-hub) tab. */
  hub: boolean;
  /** PlatformIO embedded tab. */
  embedded: boolean;
  /** Native file dialog for attaching images to chat. */
  imagePicker: boolean;
}

export interface IdeApi {
  capabilities: IdeCapabilities;
  inspectEmbedded(dir: string): Promise<EmbeddedProject>;
  createEmbedded(dir: string, board: EmbeddedBoard): Promise<void>;
  runEmbedded(dir: string, action: EmbeddedAction, environment: string, port: string): Promise<TerminalSessionInfo>;
  // Repos & Git Worktrees
  listRepos(): Promise<RepoState[]>;
  pickRepoFolder(): Promise<string | null>;
  addRepo(repoPath: string): Promise<RepoState[]>;
  removeRepo(repoPath: string): Promise<RepoState[]>;
  createWorktree(params: CreateWorktreeParams): Promise<{ repos: RepoState[]; createdPath: string }>;
  removeWorktree(
    repoPath: string,
    worktreePath: string,
    force?: boolean,
    branchMode?: BranchCleanup,
  ): Promise<RepoState[]>;
  listBranches(repoPath: string): Promise<string[]>;
  detectSetupScript(repoPath: string): Promise<string | null>;

  // Files & Git Inspector + Actions
  listDir(worktreePath: string, relDir?: string): Promise<FileTreeEntry[]>;
  listAllFiles(worktreePath: string): Promise<string[]>;
  searchFiles(worktreePath: string, query: string): Promise<SearchMatch[]>;
  listTasks(worktreePath: string): Promise<WorkspaceTask[]>;
  runTask(worktreePath: string, task: WorkspaceTask): Promise<TerminalSessionInfo>;
  readFile(worktreePath: string, relPath: string): Promise<{ content: string; truncated: boolean }>;
  writeFile(worktreePath: string, relPath: string, content: string): Promise<void>;
  mergeWorktree(
    worktreePath: string,
    strategy: MergeStrategy,
    message?: string,
    cleanup?: boolean,
  ): Promise<MergeResult>;
  /** Resets the base branch to before the merge, if nothing newer would be lost. Rejects otherwise. */
  undoMerge(params: UndoMergeParams): Promise<UndoMergeResult>;
  /** Runs a verification command in the worktree. Rejects when the command cannot be started. */
  runCheck(worktreePath: string, command: string, timeoutMs?: number): Promise<CheckResult>;
  checkEnvironment(): Promise<EnvironmentReport>;
  gitBranchSummary(worktreePath: string, base?: string): Promise<BranchSummary | null>;
  gitBranchChanges(worktreePath: string, base?: string): Promise<BranchChangeEntry[]>;
  gitBranchDiff(worktreePath: string, relPath?: string, base?: string): Promise<string>;
  gitStatus(worktreePath: string): Promise<GitChangeEntry[]>;
  gitDiff(worktreePath: string, relPath?: string): Promise<string>;
  gitStage(worktreePath: string, relPath?: string): Promise<void>;
  gitUnstage(worktreePath: string, relPath?: string): Promise<void>;
  gitDiscard(worktreePath: string, relPath: string): Promise<void>;
  gitCommit(worktreePath: string, message: string): Promise<string>;
  gitPush(worktreePath: string): Promise<string>;
  gitPull(worktreePath: string): Promise<string>;
  gitCreatePr(worktreePath: string, title: string, body?: string): Promise<string>;

  // Workspace Layout Persistence
  getLayout(): Promise<UiLayoutState>;
  saveLayout(layout: UiLayoutState): Promise<void>;

  // Clipboard helpers
  readClipboardText(): Promise<string>;
  writeClipboardText(text: string): Promise<void>;

  // Real PTY Terminal & Multi-Agent Sessions
  listTerminals(): Promise<TerminalSessionInfo[]>;
  spawnTerminal(
    worktreePath: string,
    preset: AgentPresetId,
    cols?: number,
    rows?: number,
  ): Promise<TerminalSessionInfo>;
  getTerminalBuffer(sessionId: string): Promise<TerminalBufferSnapshot>;
  writeTerminal(sessionId: string, data: string): void;
  resizeTerminal(sessionId: string, cols: number, rows: number): void;
  renameTerminal(sessionId: string, title: string): Promise<TerminalSessionInfo | null>;
  restartTerminal(sessionId: string): Promise<TerminalSessionInfo>;
  closeTerminal(sessionId: string): Promise<void>;

  // Streaming Events
  onTerminalData(cb: (ev: TerminalOutputEvent) => void): () => void;
  onTerminalExit(cb: (ev: TerminalExitEvent) => void): () => void;
  onStateChanged(cb: () => void): () => void;
  onPreviewOpen(cb: (url: string) => void): () => void;
  onMediaAdded(cb: (item: SharedMediaItem) => void): () => void;

  // Hapi-style Mobile Remote Server & Inline Media
  remoteStatus(): Promise<RemoteServerStatus>;
  remoteStart(port?: number): Promise<RemoteServerStatus>;
  remoteStop(): Promise<RemoteServerStatus>;
  mediaList(): Promise<SharedMediaItem[]>;

  // Modern Web-Style Structured Agent Chat
  chatList(worktreePath?: string): Promise<ChatThread[]>;
  chatCreate(worktreePath: string, backend?: ChatBackendId, mode?: ChatMode): Promise<ChatThread>;
  chatSetMode(threadId: string, mode: ChatMode): Promise<ChatThread | null>;
  chatSend(threadId: string, text: string, images?: ChatImageAttachment[]): Promise<ChatThread>;
  chatCancel(threadId: string): Promise<void>;
  chatDelete(threadId: string): Promise<void>;
  chatPickImage(): Promise<ChatImageAttachment | null>;
  onChatEvent(cb: (ev: ChatStreamEvent) => void): () => void;

  // manta-hub Remote Device Control Room
  hubGetConfig(): Promise<HubConfig & { localRunning: boolean }>;
  hubSetConfig(cfg: HubConfig): Promise<HubConfig & { localRunning: boolean }>;
  hubStartLocal(backend?: "agy" | "codex" | "auto"): Promise<HubConfig & { localRunning: boolean }>;
  hubStopLocal(): Promise<HubConfig & { localRunning: boolean }>;
  hubListDevices(): Promise<HubDeviceView[]>;
  hubGetScreen(nodeId: string): Promise<string | null>;
  hubSendCommand(nodeId: string, cmd: HubNodeCommand): Promise<{ ok: boolean; output: string }>;
  hubGetChat(): Promise<HubChatEntry[]>;
  hubPostChat(device: string | undefined, message: string): Promise<HubChatEntry>;
  hubResolveHelp(nodeId: string): Promise<void>;
}
