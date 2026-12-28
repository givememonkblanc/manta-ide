import { useCallback, useEffect, useState } from "react";

import {
  THOUGHTS_DIR,
  newThoughtId,
  parseThought,
  serializeThought,
  sortThoughts,
  thoughtFileName,
  type ThoughtDraft,
  type ThoughtRecord,
} from "../../shared/thoughts";

export interface ThoughtMeta {
  engine: string;
  mode: string;
  branch: string;
  /** ISO time the recorded work started; commits made since then are attached. */
  since?: string;
}

/**
 * Thought records of the project a worktree belongs to. They are read from and written to
 * Manta's private documents store — never the worktree — so they cannot be committed with code.
 */
export function useThoughts(worktreePath: string | null) {
  const [records, setRecords] = useState<ThoughtRecord[]>([]);
  /** Why records cannot be used here (older shell, Manta CLI missing); null when they can. */
  const [unavailable, setUnavailable] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!worktreePath) {
      setRecords([]);
      return;
    }
    const { docsList, docsRead } = window.ide;
    if (!docsList || !docsRead) {
      setRecords([]);
      setUnavailable("unsupported");
      return;
    }
    try {
      const entries = await docsList(worktreePath, THOUGHTS_DIR);
      const files = entries.filter((e) => !e.isDir && e.name.endsWith(".md"));
      const loaded = await Promise.all(
        files.map(async (f) => {
          try {
            const { content } = await docsRead(worktreePath, `${THOUGHTS_DIR}/${f.name}`);
            return parseThought(content);
          } catch {
            return null;
          }
        }),
      );
      setRecords(sortThoughts(loaded.filter((r): r is ThoughtRecord => r !== null)));
      setUnavailable(null);
    } catch (err) {
      setRecords([]);
      setUnavailable(err instanceof Error ? err.message : String(err));
    }
  }, [worktreePath]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const save = useCallback(
    async (draft: ThoughtDraft, meta: ThoughtMeta): Promise<ThoughtRecord | null> => {
      if (!worktreePath || !window.ide.docsWrite) return null;
      let commits: string[] = [];
      if (window.ide.gitLog && meta.since) {
        try {
          // Oldest first, like the story they tell.
          commits = (await window.ide.gitLog(worktreePath, meta.since, 30)).map((c) => c.hash).reverse();
        } catch {
          commits = [];
        }
      }
      // Agents often switch branches while working; ask Git for the branch as it is now.
      let branch = meta.branch;
      try {
        const repos = await window.ide.listRepos();
        branch = repos.flatMap((r) => r.worktrees).find((w) => w.path === worktreePath)?.branch ?? branch;
      } catch {
        // keep the last known branch
      }
      const record: ThoughtRecord = {
        ...draft,
        title: draft.title || "Untitled",
        id: newThoughtId(),
        createdAt: new Date().toISOString(),
        engine: meta.engine,
        mode: meta.mode,
        branch,
        commits,
      };
      await window.ide.docsWrite(worktreePath, thoughtFileName(record.id), serializeThought(record));
      await refresh();
      return record;
    },
    [worktreePath, refresh],
  );

  return { records, refresh, save, unavailable };
}
