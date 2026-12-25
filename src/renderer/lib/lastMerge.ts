import { useSyncExternalStore } from "react";

import type { MergeResult } from "../../shared/types";

/**
 * The most recent successful merge, kept so the app can offer "Undo" from anywhere (the merge
 * dialog closes right after merging). In memory only: a restart drops the offer, which is fine
 * because the backend refuses to undo once the base branch has moved on.
 */
let current: MergeResult | null = null;
const listeners = new Set<() => void>();

const emit = () => listeners.forEach((l) => l());

export function announceMerge(result: MergeResult): void {
  if (!result.merged || !result.repoPath || !result.preMergeHead || !result.mergedHead) return;
  current = result;
  emit();
}

export function dismissMerge(): void {
  if (current === null) return;
  current = null;
  emit();
}

export function useLastMerge(): MergeResult | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}
