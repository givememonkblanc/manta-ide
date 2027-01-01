import type { CheckResult } from "./check";
import type { EnvironmentReport } from "./environment";
import type {
  ChatBackendId,
  ChatImageAttachment,
  ChatMode,
  ChatStreamEvent,
  ChatThread,
} from "./chat";
import type { AgentPresetId } from "./presets";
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

/** One agreed rule. `kind` says whether a machine can check it. */
export interface ProjectRule {
  id: string;
  text: string;
  kind: "guideline" | "paths-allowed" | "paths-forbidden" | "command";
  paths?: string[];
  run?: string;
  why?: string;
}

/** A rule change an agent proposed; it takes effect only when a person approves it. */
export interface RuleProposal {
  scope: "project" | "global";
  file: string;
  reason: string;
  summary: string;
  remove?: string | null;
  rule?: ProjectRule | null;
}

/** What another session says it is working on (or uncommitted work found in its folder). */
export interface SessionClaim {
  agent: string;
  intent: string;
  paths: string[];
  files: string[];
  workdir: string;
  branch: string;
  idleMinutes: number;
  stale: boolean;
  /** False when the session never declared its work and was found by its uncommitted changes. */
  registered: boolean;
}

export interface RuleScopeStatus {
  exists: boolean;
  rules: ProjectRule[];
  pending: RuleProposal[];
}

export interface ProjectStatus {
  global: RuleScopeStatus;
  project?: RuleScopeStatus;
  sessions?: { own: SessionClaim | null; others: SessionClaim[] };
}

export interface IdeCapabilities {
  /** Native file dialog for attaching images to chat. */
  imagePicker: boolean;
  /** Chat can talk to Claude Code, Codex, Antigravity and OpenCode directly (native shell only). */
  directAgents?: boolean;
}

export interface IdeApi {
  computer?<T>(request: Record<string,unknown>): Promise<T>;
  capabilities: IdeCapabilities;
  // Repos & Git Worktrees
  listRepos(): Promise<RepoState[]>;
  createFolderTeam?(root:string):Promise<import("./workspace").WorktreeInfo>;
  reviewFolderFile?(root:string,work:string,file:string,expected?:string):Promise<{before:string|null;after:string;conflict:boolean;applied:boolean;verified:boolean}>;
  /** Opens the OS folder picker next to the most recent project (or the home folder). */
  pickRepoFolder(title?: string): Promise<string | null>;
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
  readImage?(worktreePath: string, relPath: string): Promise<string | null>;
  listAllFiles(worktreePath: string, query?: string): Promise<string[]>;
  searchFiles(worktreePath: string, query: string): Promise<SearchMatch[]>;
  hasNodeModules?(worktreePath:string): Promise<boolean>;
  share?(worktreePath:string, op:import("./sharing").Action, target?:import("./sharing").Request): Promise<import("./sharing").Result>;
  aws?(worktreePath: string, op: import("./managed").Op, target: import("./managed").Request): Promise<import("./managed").Reply>;
  cloudHosts?(): Promise<string[]>;
  cloud?(worktreePath: string, op: import("./cloud").Operation, target: import("./cloud").Target): Promise<import("./cloud").Response>;
  deliveryPlan?(worktreePath: string): Promise<import("./delivery").Plan>;
  listTasks(worktreePath: string): Promise<WorkspaceTask[]>;
  runTask(worktreePath: string, task: WorkspaceTask, direct?: boolean): Promise<TerminalSessionInfo>;
  readFile(worktreePath: string, relPath: string): Promise<{ content: string; truncated: boolean }>;
  writeFile(worktreePath: string, relPath: string, content: string): Promise<void>;
  /**
   * Agent documents (thought records) of the project a worktree belongs to. They are kept in
   * Manta's private store, outside the worktree, so they are never committed with the code.
   * Native shell only; rejects when the Manta CLI is missing or too old.
   */
  docsList?(worktreePath: string, relDir?: string): Promise<FileTreeEntry[]>;
  docsRead?(worktreePath: string, relPath: string): Promise<{ content: string; truncated: boolean }>;
  docsWrite?(worktreePath: string, relPath: string, content: string): Promise<void>;
  /** Rules, pending rule proposals and other sessions of the project (from `manta rules status`). */
  rulesStatus?(worktreePath: string): Promise<ProjectStatus>;
  /** The person approves or discards a proposed rule change. */
  rulesApprove?(worktreePath: string, scope: "project" | "global", file: string): Promise<string>;
  rulesReject?(worktreePath: string, scope: "project" | "global", file: string): Promise<string>;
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
  gitMergeBaseFile(source: string, target: string, path: string): Promise<string | null>;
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

  // Modern Web-Style Structured Agent Chat
  chatList(worktreePath?: string): Promise<ChatThread[]>;
  padoCommands?(name?:string): Promise<PadoWorker[] | {agent:string;matches:string[];source:string}>;
  padoForeground?(cwd:string,action:"list"|"start"|"resume"|"switch"|"verify"|"stop"|"history"|"evidence"|"status"|"snapshot"|"verify-copy",id?:string,agent?:string,access?:"read"|"write",message?:string):Promise<unknown>;
  teamSources?(worktreePath: string): Promise<Array<{link:string; label:string; preview:string}>>;
  chatCreate(worktreePath: string, backend?: ChatBackendId, mode?: ChatMode, padoSource?: string): Promise<ChatThread>;
  chatSetMode(threadId: string, mode: ChatMode): Promise<ChatThread | null>;
  /** `context` goes to the agent ahead of the text but is not shown as part of the message. */
  chatSend(threadId: string, text: string, images?: ChatImageAttachment[], context?: string): Promise<ChatThread>;
  /** Commits on the current branch, newest first; `since` is an ISO timestamp. */
  gitLog?(
    worktreePath: string,
    since?: string,
    limit?: number,
  ): Promise<Array<{ hash: string; subject: string; author: string; date: string }>>;
  chatCancel(threadId: string): Promise<void>;
  chatDelete(threadId: string): Promise<void>;
  chatPickImage(): Promise<ChatImageAttachment | null>;
  onChatEvent(cb: (ev: ChatStreamEvent) => void): () => void;
  /** Native shell only: can Manta native chat reach a model (API key, saved sign-in, local server)? */
  checkModelConnection?(): Promise<{
    connected: boolean;
    /** Where the connection comes from, e.g. `env:OPENAI_API_KEY`, `saved:chatgpt (OAuth)`, `local:ollama`. */
    sources: string[];
    configDir: string;
    engines?: {
      codexInstalled: boolean;
      codexSignedIn: boolean;
      agyInstalled: boolean;
      claudeInstalled?: boolean;
      opencodeInstalled?: boolean;
    };
  }>;
  checkUpdate?(): Promise<{
    current: string;
    latest?: string;
    url?: string;
    status?: string;
    updateAvailable: boolean;
  }>;

  /**
   * One question to pado, the groupware the agents work in (`/api/home`, `/api/orders`, …).
   * With `body` it is a change (an order, a decision). Native shell only.
   */
  pado?<T = unknown>(path: string, query?: Record<string, string>, body?: unknown): Promise<T>;
  /** Opens a terminal that looks in on a session pado holds. Closing it leaves the session running. */
  padoAttach?(name: string, cwd?: string, cols?: number, rows?: number): Promise<TerminalSessionInfo>;
}

export interface PadoWorker {
  engine:string; label:string; installed:boolean; transport:string;
  requiresWrite:boolean; canWrite:boolean; verify:boolean; pathVariable:string;
}
export interface PadoJob {
  id:string; goal:string; engine:string; running:boolean; completed?:boolean; review?:boolean|null;
}
