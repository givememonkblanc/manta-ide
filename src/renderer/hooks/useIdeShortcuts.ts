import { useEffect } from "react";

interface ShortcutHandlers {
  activeSessionId: string | null;
  onTogglePalette: () => void;
  onOpenQuickFiles: () => void;
  onOpenQuickGrep: () => void;
  onSpawnDefaultAgent: () => void;
  onCloseActiveSession: (id: string) => void;
  onToggleSidebar: () => void;
  onToggleInspector: () => void;
  onToggleSplit: () => void;
}

/** Global IDE keyboard shortcuts (Ctrl/Cmd+K/P + Ctrl/Cmd+Shift + F/T/W/B/I/\). */
export function useIdeShortcuts(h: ShortcutHandlers): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && !e.shiftKey && key === "k") {
        e.preventDefault();
        h.onTogglePalette();
        return;
      }
      if (mod && !e.shiftKey && key === "p") {
        e.preventDefault();
        h.onOpenQuickFiles();
        return;
      }
      if (!mod || !e.shiftKey) return;
      if (key === "f") {
        e.preventDefault();
        h.onOpenQuickGrep();
      } else if (key === "t") {
        e.preventDefault();
        h.onSpawnDefaultAgent();
      } else if (key === "w" && h.activeSessionId) {
        e.preventDefault();
        h.onCloseActiveSession(h.activeSessionId);
      } else if (key === "b") {
        e.preventDefault();
        h.onToggleSidebar();
      } else if (key === "i") {
        e.preventDefault();
        h.onToggleInspector();
      } else if (key === "\\" || key === "|") {
        e.preventDefault();
        h.onToggleSplit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    h.activeSessionId,
    h.onTogglePalette,
    h.onOpenQuickFiles,
    h.onOpenQuickGrep,
    h.onSpawnDefaultAgent,
    h.onCloseActiveSession,
    h.onToggleSidebar,
    h.onToggleInspector,
    h.onToggleSplit,
  ]);
}
