import fs from "node:fs";
import path from "node:path";

/** Ensures `relPath` stays strictly inside `worktreePath` (blocks `..` and symlink escapes, including via symlinked parent dirs). */
export function resolveSafePath(worktreePath: string, relPath = ""): string {
  const rootReal = fs.realpathSync(worktreePath);
  const candidate = path.resolve(rootReal, relPath || ".");
  const rel = path.relative(rootReal, candidate);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Path escapes worktree root: ${relPath}`);
  }
  if (fs.existsSync(candidate)) {
    const realTarget = fs.realpathSync(candidate);
    const realRel = path.relative(rootReal, realTarget);
    if (realRel.startsWith("..") || path.isAbsolute(realRel)) {
      throw new Error(`Symlink escapes worktree root: ${relPath}`);
    }
    return realTarget;
  }
  let probe = path.dirname(candidate);
  while (probe && probe !== path.dirname(probe)) {
    if (fs.existsSync(probe)) {
      const realAncestor = fs.realpathSync(probe);
      const ancestorRel = path.relative(rootReal, realAncestor);
      if (ancestorRel.startsWith("..") || path.isAbsolute(ancestorRel)) {
        throw new Error(`Symlink parent escapes worktree root: ${relPath}`);
      }
      const tail = path.relative(probe, candidate);
      return path.resolve(realAncestor, tail);
    }
    probe = path.dirname(probe);
  }
  return candidate;
}
