import type { AgentPresetId } from "./presets";

export interface WorktreeInfo {
  folderTeam?:boolean; copied?:number; total?:number;
  path: string;
  branch: string;
  head: string;
  isMain: boolean;
  dirtyCount: number;
}

export interface RepoState {
  path: string;
  name: string;
  isGit: boolean;
  worktrees: WorktreeInfo[];
}

export interface GitChangeEntry {
  path: string;
  status: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
}

export interface BranchChangeEntry {
  path: string;
  /** A (added), M (modified/renamed), D (deleted) relative to the base. */
  status: string;
}

export interface BranchSummary {
  base: string;
  ahead: number;
  behind: number;
  files: number;
}

/** What to do with a worktree's branch on removal: keep it, delete only if merged, or delete regardless. */
export type BranchCleanup = "none" | "safe" | "force";

export type MergeStrategy = "no-ff" | "squash";

export interface MergeResult {
  base: string;
  branch: string;
  merged: boolean;
  /** Files with conflicts when `merged` is false (the merge was aborted, nothing changed). */
  conflicts: string[];
  /** True when the worktree and its branch were removed after merging. */
  cleaned: boolean;
  /** Last commit of the removed branch; recover with `git branch <name> <sha>`. */
  branchTip?: string;
  /** Present on success; together they let the merge be undone while that is still safe. */
  repoPath?: string;
  worktreePath?: string;
  preMergeHead?: string;
  mergedHead?: string;
}

export interface UndoMergeParams {
  repoPath: string;
  base: string;
  branch: string;
  preMergeHead: string;
  mergedHead: string;
  branchTip?: string;
  worktreePath?: string;
}

export interface UndoMergeResult {
  undone: boolean;
  /** Set when the merge had removed the worktree and it was recreated. */
  restoredWorktreePath: string | null;
}

export interface FileTreeEntry {
  name: string;
  relPath: string;
  isDir: boolean;
}

export interface SearchMatch {
  relPath: string;
  line: number;
  text: string;
}

export interface WorkspaceTask {
  /** Command chosen using the execution host PATH. */
  resolved?: boolean;
  name: string;
  command: string;
  source: "manta" | "package.json" | "cargo" | "Makefile";
}

export interface CreateWorktreeParams {
  repoPath: string;
  branchName: string;
  baseRef?: string;
  setupScript?: string;
}

export type InspectorTabId = "changes" | "files" | "preview" | "thoughts";

export type SplitDirection = "horizontal" | "vertical";

/** No prompts, check output or credentials in the on-disk work index. */
export interface WorkCopy {
  root:string; path:string; branch:string; base:string; start:string;
  flow?: { id:string; plan:string; build:string; verify:string; auto:boolean; stage:"plan"|"build"|"verify";
    stamp?:string; fixes:number; updated:number; checked?:boolean; paused?:boolean };
  time:number; label:string; applied?:number; restored?:number; undo?:UndoMergeParams;
  check?:{head:string;passed:boolean;duration:number;time:number};
}

export interface UiLayoutState {
  agents?: {
  awsTargets?: Record<string, import("./managed").Settings>;
  cloudTargets?: Record<string, import("./cloud").Target>;
    releases?: import("./delivery").Receipt[];
    copies?: WorkCopy[];
    acceptedFiles?: import("./handoff").Handoff[];
    handoffs?: import('./handoff').Handoff[];
    desktops?: Record<string,{columns:number;order:string[];hidden:string[];split:number}>;
    briefs: Record<string,{text:string; enabled:boolean}>;
    seen: string[];
    history: {key:string; path:string; engine:string; state:string; time:number; ticket:string}[];
  };
  activeWorktreePath?: string | null;
  sidebarWidth?: number;
  inspectorWidth?: number;
  inspectorTab?: InspectorTabId;
  previewUrl?: string;
  splitDirection?: SplitDirection;
  savedTabs?: Array<{ worktreePath: string; preset: AgentPresetId }>;
}
