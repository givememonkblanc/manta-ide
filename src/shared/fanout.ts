/**
 * Fan-out: one prompt sent to several agents, each in its own worktree, so the results can be
 * compared side by side. Group membership lives in the branch name (`fanout/<group>/<agent>`), so
 * it survives restarts and needs no extra state, and anyone can see it with plain `git branch`.
 */
import type { RepoState, WorktreeInfo } from "./workspace";

export const FANOUT_PREFIX = "fanout/";

export type FanoutAgentKind = "chat" | "terminal";

export interface FanoutAgent {
  /** Stable id used in the branch name, e.g. `chat-manta-native`, `codex`. */
  id: string;
  label: string;
  kind: FanoutAgentKind;
  /** Terminal preset or chat backend to launch. */
  target: string;
}

/** ASCII-only slug: worktree directories derive from it and non-ASCII would collide there. */
export function slugify(text: string, max = 28): string {
  const slug = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
  return slug || "task";
}

export function fanoutBranch(group: string, agentId: string): string {
  return `${FANOUT_PREFIX}${group}/${agentId}`;
}

export function parseFanoutBranch(branch: string): { group: string; agentId: string } | null {
  if (!branch.startsWith(FANOUT_PREFIX)) return null;
  const rest = branch.slice(FANOUT_PREFIX.length).split("/");
  if (rest.length !== 2 || !rest[0] || !rest[1]) return null;
  return { group: rest[0], agentId: rest[1] };
}

/** Picks a group name whose branches do not exist yet (`fix-login`, `fix-login-2`, ...). */
export function uniqueGroupName(base: string, existingBranches: readonly string[]): string {
  const taken = new Set(
    existingBranches.map((b) => parseFanoutBranch(b)?.group).filter((g): g is string => !!g),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export interface FanoutMember {
  agentId: string;
  worktree: WorktreeInfo;
}

export interface FanoutGroup {
  repoPath: string;
  group: string;
  members: FanoutMember[];
}

/** Finds every fan-out group among a repository's worktrees (groups with a single member are kept). */
export function collectFanoutGroups(repos: readonly RepoState[]): FanoutGroup[] {
  const groups: FanoutGroup[] = [];
  for (const repo of repos) {
    const byGroup = new Map<string, FanoutGroup>();
    for (const wt of repo.worktrees) {
      const parsed = parseFanoutBranch(wt.branch);
      if (!parsed) continue;
      let g = byGroup.get(parsed.group);
      if (!g) {
        g = { repoPath: repo.path, group: parsed.group, members: [] };
        byGroup.set(parsed.group, g);
        groups.push(g);
      }
      g.members.push({ agentId: parsed.agentId, worktree: wt });
    }
  }
  return groups;
}
