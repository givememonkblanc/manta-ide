import fs from "node:fs";
import path from "node:path";

import type { FileTreeEntry } from "../../shared/types";
import { resolveSafePath } from "./paths";

export * from "./actions";
export * from "./branch";
export * from "./merge";
export { resolveSafePath } from "./paths";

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

const MAX_READ_BYTES = 256 * 1024;

export function listWorktreeDir(worktreePath: string, relDir = ""): FileTreeEntry[] {
  const dir = resolveSafePath(worktreePath, relDir);
  const rootReal = fs.realpathSync(worktreePath);
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const out: FileTreeEntry[] = [];

  for (const entry of entries) {
    if (entry.isDirectory() && IGNORED_DIRS.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    const relPath = path.relative(rootReal, full).split(path.sep).join("/");
    out.push({
      name: entry.name,
      relPath,
      isDir: entry.isDirectory(),
    });
  }

  out.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return out;
}

export function readWorktreeFile(
  worktreePath: string,
  relPath: string,
): { content: string; truncated: boolean } {
  const full = resolveSafePath(worktreePath, relPath);
  const stat = fs.statSync(full);
  if (!stat.isFile()) {
    throw new Error(`Not a regular file: ${relPath}`);
  }
  const fd = fs.openSync(full, "r");
  try {
    const len = Math.min(stat.size, MAX_READ_BYTES);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, 0);
    if (buf.subarray(0, Math.min(buf.length, 4096)).includes(0)) {
      return { content: `[Binary file: ${stat.size} bytes]`, truncated: false };
    }
    return {
      content: buf.toString("utf8"),
      truncated: stat.size > MAX_READ_BYTES,
    };
  } finally {
    fs.closeSync(fd);
  }
}

export function writeWorktreeFile(worktreePath: string, relPath: string, content: string): void {
  const full = resolveSafePath(worktreePath, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  const tmp = `${full}.manta-ide.tmp`;
  fs.writeFileSync(tmp, content, "utf8");
  fs.renameSync(tmp, full);
}
