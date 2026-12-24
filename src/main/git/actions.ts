import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";

import type { GitChangeEntry } from "../../shared/types";
import { readWorktreeFile } from "./files";
import { resolveSafePath } from "./paths";

const execFileAsync = promisify(execFile);

export async function gitStage(worktreePath: string, relPath?: string): Promise<void> {
  const args = ["add"];
  if (relPath && relPath.trim().length > 0) {
    resolveSafePath(worktreePath, relPath);
    args.push("--", relPath);
  } else {
    args.push("-A");
  }
  await execFileAsync("git", args, { cwd: worktreePath });
}

export async function gitUnstage(worktreePath: string, relPath?: string): Promise<void> {
  const args = ["reset", "HEAD"];
  if (relPath && relPath.trim().length > 0) {
    resolveSafePath(worktreePath, relPath);
    args.push("--", relPath);
  }
  await execFileAsync("git", args, { cwd: worktreePath });
}

export async function gitDiscard(worktreePath: string, relPath: string): Promise<void> {
  const full = resolveSafePath(worktreePath, relPath);
  try {
    await execFileAsync("git", ["ls-files", "--error-unmatch", "--", relPath], {
      cwd: worktreePath,
    });
    await execFileAsync("git", ["checkout", "--", relPath], { cwd: worktreePath });
  } catch {
    if (fs.existsSync(full) && fs.statSync(full).isFile()) {
      fs.unlinkSync(full);
    }
  }
}

export async function gitCommit(worktreePath: string, message: string): Promise<string> {
  const trimmed = message.trim();
  if (!trimmed) {
    throw new Error("Commit message cannot be empty.");
  }
  const { stdout } = await execFileAsync("git", ["commit", "-m", trimmed], {
    cwd: worktreePath,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout.trim();
}

export async function gitPush(worktreePath: string): Promise<string> {
  const { stdout, stderr } = await execFileAsync("git", ["push", "-u", "origin", "HEAD"], {
    cwd: worktreePath,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return (stdout || stderr || "Pushed to origin").trim();
}

export async function gitPull(worktreePath: string): Promise<string> {
  const { stdout, stderr } = await execFileAsync("git", ["pull", "--ff-only"], {
    cwd: worktreePath,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return (stdout || stderr || "Already up to date").trim();
}

export async function gitCreatePr(
  worktreePath: string,
  title: string,
  body = "",
): Promise<string> {
  const cleanTitle = title.trim();
  if (!cleanTitle) {
    throw new Error("PR title cannot be empty.");
  }
  const { stdout } = await execFileAsync(
    "gh",
    ["pr", "create", "--title", cleanTitle, "--body", body.trim() || "Created from Manta IDE"],
    {
      cwd: worktreePath,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    },
  );
  return stdout.trim();
}

export async function getGitStatus(worktreePath: string): Promise<GitChangeEntry[]> {
  const { stdout } = await execFileAsync(
    "git",
    ["-c", "core.quotepath=false", "status", "--porcelain=v1", "-uall"],
    {
      cwd: worktreePath,
      maxBuffer: 4 * 1024 * 1024,
    },
  );

  const changes: GitChangeEntry[] = [];
  for (const line of stdout.split("\n")) {
    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    let filePath = line.slice(3).trim();
    if (filePath.includes(" -> ")) {
      filePath = filePath.split(" -> ").pop()!.trim();
    }
    if (filePath.startsWith('"') && filePath.endsWith('"')) {
      filePath = filePath.slice(1, -1);
    }
    const untracked = x === "?" && y === "?";
    const staged = !untracked && x !== " ";
    const unstaged = !untracked && y !== " ";
    const status = untracked ? "?" : (y !== " " ? y : x);
    changes.push({ path: filePath, status, staged, unstaged, untracked });
  }
  return changes;
}

export async function getGitDiff(worktreePath: string, relPath?: string): Promise<string> {
  const args = ["-c", "core.quotepath=false", "diff", "HEAD"];
  if (relPath && relPath.trim().length > 0) {
    resolveSafePath(worktreePath, relPath);
    args.push("--", relPath);
  }

  try {
    const { stdout } = await execFileAsync("git", args, {
      cwd: worktreePath,
      maxBuffer: 8 * 1024 * 1024,
    });
    if (stdout.trim().length > 0) {
      return stdout;
    }
  } catch {
    // Repo might not have HEAD yet; fall through to untracked file preview.
  }

  if (relPath) {
    try {
      const { content, truncated } = readWorktreeFile(worktreePath, relPath);
      const lines = content.split("\n").map((l) => `+${l}`);
      if (truncated) lines.push("+... (truncated)");
      return `--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${lines.length} @@\n${lines.join("\n")}`;
    } catch {
      return "";
    }
  }

  return "";
}
