import { useEffect, useRef } from "react";

/**
 * Calls `task` every `intervalMs`, but never while the previous call is still running and never
 * while the window is hidden.
 *
 * A plain `setInterval` keeps starting new runs when one takes longer than the interval (slow
 * `git status` on a large repository or a busy disk). The runs pile up, each holding one of the
 * few connections the WebView allows to the local server, and everything else — including typed
 * terminal input — queues behind them.
 */
export function usePolling(task: () => Promise<unknown>, intervalMs: number, enabled = true): void {
  const taskRef = useRef(task);
  taskRef.current = task;

  useEffect(() => {
    if (!enabled) return;
    let running = false;
    const tick = () => {
      if (running || document.hidden) return;
      running = true;
      void taskRef.current()
        .catch(() => {})
        .finally(() => {
          running = false;
        });
    };
    const timer = setInterval(tick, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs, enabled]);
}
