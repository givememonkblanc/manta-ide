import type { InspectorTabId, RepoState, SplitDirection } from "../../../shared/types";

import { parseGraph, type Graph } from "./graph";

export const steps = ["agents", "test", "compare", "review", "files", "preview"] as const;
export type Step = typeof steps[number];
export type Layout = {
  left: boolean; right: boolean; dockLeft: boolean; sidebar: number; inspector: number;
  mode: "chat" | "terminal"; tab: InspectorTabId; split: SplitDirection;
};
export type Space = {
  id: string; name: string; paths: string[]; tabs: string[]; focus: string | null;
  graph?: Graph; preview?: string; layout?: Layout; custom?: Layout; flow: Step[];
};
export const spaceId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)),
  byte => byte.toString(16).padStart(2,"0")).join("");

export const fresh = (name: string, paths: string[] = []): Space => ({
  id: spaceId(), name, paths, tabs: [], focus: null, flow: ["agents", "test", "compare", "review"],
});
export const key = "manta.studio.v1";
export function readBook() {
  try {
    const { spaces, id }: { spaces: Space[]; id: string } = JSON.parse(localStorage.getItem(key) || "");
    if (spaces[0].id === "all" && spaces.every(s => Array.isArray(s.paths) && Array.isArray(s.tabs) &&
      Array.isArray(s.flow) && s.flow.every(step => steps.includes(step))) && spaces.some(s => s.id === id))
      return { spaces:spaces.map(s => {
        try { return s.graph ? {...s,graph:parseGraph(s.graph)} : s; }
        catch { return {...s,graph:undefined}; }
      }), id };
  } catch { /* First launch or unavailable storage. */ }
  return { spaces: [{ ...fresh("All"), id: "all" }], id: "all" };
}

export function scope(repos: RepoState[], space: Space) {
  return space.id === "all" ? repos : repos.filter(repo => space.paths.includes(repo.path));
}

export function focusPath(repos: RepoState[], requested: string | null) {
  return repos.some(r => r.worktrees.some(w => w.path === requested)) ? requested :
    repos.find(r => r.worktrees.length)?.worktrees[0]?.path ?? null;
}

// Portable manifests contain project names, never local paths, URLs, scripts or credentials.
export function manifest(space: Space, repos: RepoState[], template = false) {
  return JSON.stringify({ version: 1, name: space.name, projects: template ? [] : scope(repos, space).map(r => r.name),
    layout: space.layout, flow: space.flow, graph: space.graph }, null, 2);
}

export function importSpace(input: string, repos: RepoState[]) {
  if (input.length > 65536) throw Error("size");
  const { version, name, projects, flow, graph, layout: l } = JSON.parse(input);
  if (version !== 1 || typeof name !== "string" || !name.trim() || name.length > 64 ||
    !Array.isArray(projects) || !projects.every(p => typeof p === "string") ||
    !Array.isArray(flow) || flow.length > 16 || !flow.every(s => steps.includes(s))) throw Error("format");
  const unique = repos.filter(r => projects.includes(r.name) && repos.filter(x => x.name === r.name).length === 1);
  const space = fresh(name.trim(), unique.map(r => r.path));
  space.flow = flow;
  if (graph !== undefined) space.graph = parseGraph(graph);
  if (l) {
    const { left, right, dockLeft, sidebar, inspector, mode, tab, split } = l;
    if (![left,right,dockLeft].every(v => typeof v === "boolean") ||
      !Number.isFinite(sidebar) || sidebar < 180 || sidebar > 600 ||
      !Number.isFinite(inspector) || inspector < 240 || inspector > 960 ||
      !["chat","terminal"].includes(mode) || !["changes","files","preview","thoughts"].includes(tab) ||
      !["horizontal","vertical"].includes(split)) throw Error("layout");
    space.layout = { left, right, dockLeft, sidebar, inspector, mode, tab, split };
  }
  return { space, missing: projects.filter(name => !unique.some(r => r.name === name)) as string[] };
}
