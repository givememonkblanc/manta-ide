import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import type {
  BranchCleanup,
  CreateWorktreeParams,
  RepoState,
  WorktreeInfo,
} from "../../shared/types";

const execFileAsync = promisify(execFile);

// Canonicalize OS symlinks (macOS /var -> /private/var) and Windows 8.3 short paths.
function canonicalPath(input: string): string {
  const absolute = path.resolve(input);
  try {
    return fs.realpathSync.native(absolute);
  } catch {
    // Git also lists missing or offline worktrees.
    return absolute;
  }
}

export async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    maxBuffer: 8 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

/** Resolves any subdirectory or worktree path back to its primary repository root. */
export async function resolveRepoRoot(inputPath: string): Promise<string> {
  const resolved = path.resolve(inputPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Directory does not exist: ${resolved}`);
  }
  const commonDir = (await runGit(resolved, ["rev-parse", "--git-common-dir"])).trim();
  const absCommon = path.resolve(resolved, commonDir);
  if (path.basename(absCommon) === ".git") {
    return canonicalPath(path.dirname(absCommon));
  }
  return canonicalPath((await runGit(resolved, ["rev-parse", "--show-toplevel"])).trim());
}

export async function countDirtyFiles(worktreePath: string): Promise<number> {
  try {
    const out = await runGit(worktreePath, ["status", "--porcelain"]);
    return out
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean).length;
  } catch {
    return 0;
  }
}

/** Resolves any directory: Git repo root if inside Git, otherwise the folder itself. */
export async function resolveWorkspacePath(
  inputPath: string,
): Promise<{ root: string; isGit: boolean }> {
  const resolved = path.resolve(inputPath);
  if (!fs.existsSync(resolved)) {
    throw new Error(`Directory does not exist: ${resolved}`);
  }
  try {
    const root = await resolveRepoRoot(resolved);
    return { root, isGit: true };
  } catch {
    return { root: fs.realpathSync(resolved), isGit: false };
  }
}

/** Detects an optional worktree setup script from `.manta/setup.sh` or `manta.json`. */
export function detectWorktreeSetupScript(repoRoot: string): string | null {
  const mantaJson = path.join(repoRoot, "manta.json");
  if (fs.existsSync(mantaJson)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(mantaJson, "utf8")) as { setup?: unknown };
      if (typeof parsed.setup === "string" && parsed.setup.trim()) {
        return parsed.setup.trim();
      }
    } catch {
      // Ignore malformed manta.json.
    }
  }
  const setupSh = path.join(repoRoot, ".manta", "setup.sh");
  if (fs.existsSync(setupSh)) {
    return `bash "${setupSh}"`;
  }
  return null;
}

export async function listRepoWorktrees(repoPath: string): Promise<RepoState> {
  const { root, isGit } = await resolveWorkspacePath(repoPath);
  if (!isGit) {
    return {
      path: root,
      name: path.basename(root),
      isGit: false,
      worktrees: [
        {
          path: root,
          branch: "folder",
          head: "",
          isMain: true,
          dirtyCount: 0,
        },
      ],
    };
  }
  const raw = (await runGit(root, ["-c", "core.quotepath=false", "worktree", "list", "--porcelain"])).replace(/\r\n/g, "\n");

  const blocks = raw
    .trim()
    .split(/\n\n+/)
    .map((b) => b.trim())
    .filter(Boolean);

  const parsed: Array<Omit<WorktreeInfo, "dirtyCount">> = [];
  for (let i = 0; i < blocks.length; i++) {
    let wtPath = "";
    let head = "";
    let branch = "(detached)";
    let isBare = false;

    for (const line of blocks[i].split("\n")) {
      if (line.startsWith("worktree ")) {
        wtPath = canonicalPath(line.slice("worktree ".length).trim());
      } else if (line.startsWith("HEAD ")) {
        head = line.slice("HEAD ".length).trim().slice(0, 7);
      } else if (line.startsWith("branch ")) {
        branch = line.slice("branch ".length).trim().replace(/^refs\/heads\//, "");
      } else if (line === "bare") {
        isBare = true;
      }
    }

    if (wtPath && !isBare) {
      parsed.push({
        path: wtPath,
        branch,
        head,
        isMain: i === 0 || path.resolve(wtPath) === path.resolve(root),
      });
    }
  }

  const worktrees: WorktreeInfo[] = await Promise.all(
    parsed.map(async (wt) => ({
      ...wt,
      dirtyCount: await countDirtyFiles(wt.path),
    })),
  );

  return {
    path: root,
    name: path.basename(root),
    isGit: true,
    worktrees,
  };
}

export async function listBranches(repoPath: string): Promise<string[]> {
  const root = await resolveRepoRoot(repoPath);
  const out = await runGit(root, ["branch", "--format=%(refname:short)"]);
  return out
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function createWorktree(params: CreateWorktreeParams): Promise<string> {
  const root = await resolveRepoRoot(params.repoPath);
  const cleanBranch = params.branchName.trim();
  if (!cleanBranch || /[\s~^:?*[\]\\]/.test(cleanBranch) || cleanBranch.startsWith("-")) {
    throw new Error(`Invalid branch name: '${params.branchName}'`);
  }

  const slug = cleanBranch.replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
  const worktreesBase = path.join(path.dirname(root), `.${path.basename(root)}-worktrees`);
  const targetPath = path.join(worktreesBase, slug || "wt");

  if (fs.existsSync(targetPath)) {
    throw new Error(`Target worktree directory already exists: ${targetPath}`);
  }
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });

  // If branch already exists, attach it; otherwise create a new branch from baseRef/HEAD.
  const existing = await listBranches(root);
  if (existing.includes(cleanBranch)) {
    await runGit(root, ["worktree", "add", targetPath, cleanBranch]);
  } else {
    const base = params.baseRef?.trim() || "HEAD";
    await runGit(root, ["worktree", "add", "-b", cleanBranch, targetPath, base]);
  }

  return canonicalPath(targetPath);
}

export async function removeWorktree(
  repoPath: string,
  worktreePath: string,
  force = false,
  branchMode: BranchCleanup = "none",
  beforeRemove: () => void = () => {},
): Promise<void> {
  if (!["none", "safe", "force"].includes(branchMode)) {
    throw new Error(`Unknown branch mode: '${String(branchMode)}'`);
  }
  const root = await resolveRepoRoot(repoPath);
  const resolvedTarget = canonicalPath(worktreePath);
  if (resolvedTarget === path.resolve(root)) {
    throw new Error("Cannot remove the primary repository worktree.");
  }

  // Preflight: decide whether the branch may be deleted before touching the worktree.
  let doomedBranch: string | null = null;
  if (branchMode !== "none") {
    const branch = (await runGit(resolvedTarget, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    if (!branch || branch === "HEAD") {
      throw new Error("Worktree is on a detached HEAD; there is no branch to delete");
    }
    const rootBranch = (await runGit(root, ["rev-parse", "--abbrev-ref", "HEAD"])).trim();
    if (branch === rootBranch) {
      throw new Error(`Refusing to delete '${branch}': it is the primary worktree's branch`);
    }
    if (branchMode === "safe") {
      const merged = await runGit(root, ["merge-base", "--is-ancestor", branch, rootBranch]).then(
        () => true,
        () => false,
      );
      if (!merged) {
        throw new Error(
          `Branch '${branch}' has commits not merged into '${rootBranch}'; merge it first or choose to delete it anyway`,
        );
      }
    }
    doomedBranch = branch;
  }

  // Preflight passed: release terminals holding the directory (required on Windows).
  beforeRemove();
  const args = ["worktree", "remove"];
  if (force) args.push("--force");
  args.push(resolvedTarget);
  await runGit(root, args);
  if (doomedBranch) {
    await runGit(root, ["branch", branchMode === "force" ? "-D" : "-d", doomedBranch]);
  }
}
