import { useCallback, useEffect, useState } from "react";

import type { ProjectStatus } from "../../shared/api";
import { usePolling } from "../lib/poll";

/**
 * Rules, pending rule proposals and other sessions of the project a worktree belongs to.
 * Agents maintain all of it through `manta`; the IDE only shows it and lets the person approve.
 */
export function useProjectStatus(worktreePath: string | null, watch: boolean) {
  const [status, setStatus] = useState<ProjectStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!worktreePath || !window.ide.rulesStatus) {
      setStatus(null);
      return;
    }
    try {
      setStatus(await window.ide.rulesStatus(worktreePath));
      setError(null);
    } catch (err) {
      setStatus(null);
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [worktreePath]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  // Agents change these while the person watches; keep the view current, slowly when not looked at.
  usePolling(refresh, watch ? 5000 : 30000, Boolean(worktreePath && window.ide.rulesStatus));

  const decide = useCallback(
    async (scope: "project" | "global", file: string, approve: boolean) => {
      if (!worktreePath) return;
      const call = approve ? window.ide.rulesApprove : window.ide.rulesReject;
      if (!call) return;
      try {
        await call(worktreePath, scope, file);
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      }
      await refresh();
    },
    [worktreePath, refresh],
  );

  const pending = [...(status?.project?.pending ?? []), ...(status?.global.pending ?? [])];
  const overlapping = (status?.sessions?.others ?? []).filter((s) => !s.stale);
  return { status, error, refresh, decide, pending, overlapping };
}
