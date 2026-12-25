import type { AgentPresetId } from "./presets";

export interface WorktreeInfo {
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

export type InspectorTabId = "changes" | "files" | "preview" | "devices" | "embedded";

export type SplitDirection = "horizontal" | "vertical";

export interface UiLayoutState {
  activeWorktreePath?: string | null;
  sidebarWidth?: number;
  inspectorWidth?: number;
  inspectorTab?: InspectorTabId;
  previewUrl?: string;
  splitDirection?: SplitDirection;
  savedTabs?: Array<{ worktreePath: string; preset: AgentPresetId }>;
}
