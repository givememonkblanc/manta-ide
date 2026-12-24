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
