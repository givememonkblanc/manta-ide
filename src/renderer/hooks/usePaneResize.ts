import { useEffect, useState } from "react";

export function usePaneResize(
  initialSidebar: number,
  initialInspector: number,
) {
  const [sidebarWidth, setSidebarWidth] = useState(initialSidebar);
  const [inspectorWidth, setInspectorWidth] = useState(initialInspector);
  const [dragging, setDragging] = useState<"left" | "right" | null>(null);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: MouseEvent) => {
      if (dragging === "left") {
        setSidebarWidth(Math.max(210, Math.min(420, e.clientX)));
      } else {
        setInspectorWidth(Math.max(300, Math.min(720, window.innerWidth - e.clientX)));
      }
    };
    const onUp = () => setDragging(null);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging]);

  return {
    sidebarWidth,
    setSidebarWidth,
    inspectorWidth,
    setInspectorWidth,
    dragging,
    startDrag: setDragging,
  };
}
