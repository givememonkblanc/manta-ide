import type {
  BranchCleanup,
  RepoState,
  WorktreeInfo,
} from "../../../shared/types";
import type { FanoutGroup } from "../../../shared/fanout";
import type { WorktreeStatus } from "../../../shared/worktreeStatus";
import { CompareModal } from "../fanout/CompareModal";
import { FanoutModal } from "../fanout/FanoutModal";
import { CommandPalette, type PaletteCommand } from "./CommandPalette";
import { DeleteWorktreeModal } from "./DeleteWorktreeModal";
import { EnvironmentModal } from "./EnvironmentModal";
import { NewWorktreeModal } from "./NewWorktreeModal";
import { QuickOpenModal, type QuickOpenMode } from "./QuickOpenModal";
import { UndoMergeBar } from "./UndoMergeBar";

interface WorkspaceModalsProps {
  activeWorktreePath: string | null;
  paletteOpen: boolean;
  paletteCommands: PaletteCommand[];
  quickOpenMode: QuickOpenMode | null;
  modalRepo: RepoState | null;
  envOpen: boolean;
  fanoutDraft?: string;
  brief?: string;
  fanoutRepo: RepoState | null;
  compareGroup: FanoutGroup | null;
  deleteTarget: { repoPath: string; worktree: WorktreeInfo } | null;
  statuses: Map<string, WorktreeStatus>;
  onClosePalette: () => void;
  onCloseQuickOpen: () => void;
  onSelectFile: (relPath: string, line?: number) => void;
  onCloseNewWorktree: () => void;
  onCreateWorktree: (repoPath: string, branchName: string, baseRef: string, setupScript?: string) => Promise<void>;
  onCloseEnv: () => void;
  onCloseFanout: () => void;
  onFanoutLaunched: (repoPath: string, group: string) => void;
  onCloseCompare: () => void;
  onOpenWorktree: (path: string) => void;
  onWorktreeMerged: (path: string, cleaned: boolean) => void;
  onCloseDelete: () => void;
  onConfirmDelete: (
    repoPath: string,
    worktreePath: string,
    force: boolean,
    branchMode: BranchCleanup,
  ) => Promise<void>;
  onRefreshRepos: () => void;
}

export function WorkspaceModals(p: WorkspaceModalsProps) {
  return (
    <>
      <UndoMergeBar onUndone={p.onRefreshRepos} />
      {p.paletteOpen && (
        <CommandPalette commands={p.paletteCommands} onClose={p.onClosePalette} />
      )}
      {p.quickOpenMode && p.activeWorktreePath && (
        <QuickOpenModal
          worktreePath={p.activeWorktreePath}
          initialMode={p.quickOpenMode}
          onSelectFile={p.onSelectFile}
          onClose={p.onCloseQuickOpen}
        />
      )}
      {p.modalRepo && (
        <NewWorktreeModal
          repo={p.modalRepo}
          onClose={p.onCloseNewWorktree}
          onCreated={p.onCreateWorktree}
        />
      )}
      {p.envOpen && <EnvironmentModal onClose={p.onCloseEnv} />}
      {p.fanoutRepo && (
        <FanoutModal
          repo={p.fanoutRepo}
          initialPrompt={p.fanoutDraft} brief={p.brief}
          onClose={p.onCloseFanout}
          onLaunched={(group) => p.onFanoutLaunched(p.fanoutRepo!.path, group)}
        />
      )}
      {p.compareGroup && (
        <CompareModal
          group={p.compareGroup}
          statuses={p.statuses}
          onClose={p.onCloseCompare}
          onOpenWorktree={p.onOpenWorktree}
          onWorktreeMerged={p.onWorktreeMerged}
          onChanged={p.onRefreshRepos}
        />
      )}
      {p.deleteTarget && (
        <DeleteWorktreeModal
          repoPath={p.deleteTarget.repoPath}
          worktree={p.deleteTarget.worktree}
          onClose={p.onCloseDelete}
          onConfirm={p.onConfirmDelete}
        />
      )}
    </>
  );
}
