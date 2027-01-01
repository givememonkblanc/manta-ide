export function nextAction(head:string, last?:{head:string;passed:boolean}) {
  if (!last || !head || last.head!==head) return "check";
  return last.passed ? "finish" : "fix";
}

/** Recent local applications. Scope by workspace and exact destination, never by branch name. */
export type Source =
  | { kind: "desktop"; id: string; name: string }
  | { kind: "tree"; id: string; name: string };
export type Application = { source: Source; file: string };
export type Handoff = { space: string; path: string; recent: Application[] };

export function recordApplication(items: Handoff[], space: string, path: string, entry: Application): Handoff[] {
  const here = (item: Handoff) => item.space === space && item.path === path;
  const previous = items.find(here)?.recent ?? [];
  const rest = previous.filter(e => e.source.kind !== entry.source.kind ||
    e.source.id !== entry.source.id || e.file !== entry.file);
  return [{ space, path, recent: [entry, ...rest].slice(0, 40) }, ...items.filter(item => !here(item))].slice(0, 60);
}

export function forWorkspace(items: Handoff[], space: string, paths: string[]) {
  const visible = new Set(paths);
  return items.filter(item => item.space === space && visible.has(item.path) && item.recent.length);
}

/** Only offer unvisited peers writing to this exact copy during a review pass. */
export function nextDesktop<T extends { id:string; path:string; state:string }>(
  machines: T[], path: string, visited: string[],
) {
  return machines.find(m => m.state === "running" && m.path === path && !visited.includes(m.id));
}
