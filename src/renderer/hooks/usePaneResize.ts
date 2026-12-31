import { useEffect, useState } from "react";

export function usePaneResize(
  initialSidebar: number,
  initialInspector: number,
  dockLeft = false,
) {
  const [sidebarWidth, setSidebarWidth] = useState(initialSidebar);
  const [inspectorWidth, setInspectorWidth] = useState(initialInspector);
  const [dragging, setDragging] = useState<"left" | "right" | null>(null);

  useEffect(() => {
    if (!dragging) return;
    const sidebarLeft = document.querySelector(".sidebar")?.getBoundingClientRect().left ?? 0;
    const edge = document.querySelector(".inspector")?.getBoundingClientRect().left ?? 0;
    const onMove = (e: MouseEvent) => {
      if (dragging === "left") {
        setSidebarWidth(Math.max(210, Math.min(Math.min(420, window.innerWidth * 0.32), e.clientX - sidebarLeft)));
      } else {
        setInspectorWidth(Math.max(300, Math.min(Math.min(720, window.innerWidth * 0.45), dockLeft ? e.clientX - edge : window.innerWidth - e.clientX)));
      }
    };
    const onUp = () => setDragging(null);
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging, dockLeft]);

  return {
    sidebarWidth,
    setSidebarWidth,
    inspectorWidth,
    setInspectorWidth,
    dragging,
    startDrag: setDragging,
  };
}
