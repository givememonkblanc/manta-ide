import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import type { SearchMatch } from "../../shared/types";
import { resolveSafePath } from "./paths";

const execFileAsync = promisify(execFile);

const IGNORED_DIRS = new Set([
  ".git",
  ".pio",
  "node_modules",
  "target",
  "dist",
  ".next",
  "__pycache__",
  ".venv",
]);

/** Lists up to `limit` relative file paths inside a worktree for instant Ctrl+P Quick Open. */
export function listAllWorktreeFiles(worktreePath: string, limit = 2500): string[] {
  const rootReal = fs.realpathSync(worktreePath);
  const results: string[] = [];

  const walk = (dir: string) => {
    if (results.length >= limit) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= limit) return;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile()) {
        const rel = path.relative(rootReal, path.join(dir, entry.name)).split(path.sep).join("/");
        results.push(rel);
      }
    }
  };

  walk(rootReal);
  results.sort();
  return results;
}

/** Searches literal text across workspace files (`git grep` when available, safe JS fallback otherwise). */
export async function searchWorktreeText(
  worktreePath: string,
  query: string,
  limit = 120,
): Promise<SearchMatch[]> {
  const needle = query.trim();
  if (needle.length < 2) return [];
  const rootReal = resolveSafePath(worktreePath, "");

  // Fast path: `git grep -n -I -F -i --untracked` (respects .gitignore AND searches newly created untracked files)
  try {
    const { stdout } = await execFileAsync(
      "git",
      ["-c", "core.quotepath=false", "grep", "-n", "-I", "-F", "-i", "--untracked", "--", needle],
      { cwd: rootReal, maxBuffer: 4 * 1024 * 1024 },
    );
    const out: SearchMatch[] = [];
    for (const line of stdout.split("\n")) {
      if (!line) continue;
      const firstColon = line.indexOf(":");
      const secondColon = firstColon >= 0 ? line.indexOf(":", firstColon + 1) : -1;
      if (firstColon < 0 || secondColon < 0) continue;
      const relPath = line.slice(0, firstColon);
      const lineNumber = Number(line.slice(firstColon + 1, secondColon));
      const preview = line.slice(secondColon + 1).trim().slice(0, 180);
      if (Number.isFinite(lineNumber)) {
        out.push({ relPath, line: lineNumber, text: preview });
      }
      if (out.length >= limit) break;
    }
    return out;
  } catch (err) {
    // Exit code 1 from `git grep` means "valid git repo, 0 matches".
    const code = (err as { code?: number }).code;
    if (code === 1) return [];
  }

  // Fallback for non-Git folders: scan text files safely.
  const files = listAllWorktreeFiles(rootReal, 1000);
  const lower = needle.toLowerCase();
  const matches: SearchMatch[] = [];

  for (const relPath of files) {
    if (matches.length >= limit) break;
    const full = path.join(rootReal, relPath);
    try {
      const stat = fs.statSync(full);
      if (stat.size > 256 * 1024) continue;
      const buf = fs.readFileSync(full);
      if (buf.subarray(0, Math.min(buf.length, 1024)).includes(0)) continue;
      const lines = buf.toString("utf8").split("\n");
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].toLowerCase().includes(lower)) {
          matches.push({ relPath, line: i + 1, text: lines[i].trim().slice(0, 180) });
          if (matches.length >= limit) break;
        }
      }
    } catch {
      // Skip unreadable files.
    }
  }
  return matches;
}
