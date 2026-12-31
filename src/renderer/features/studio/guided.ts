import type { RepoState, UndoMergeParams, WorkspaceTask } from "../../../shared/types";
import { node, example, type Graph } from "./graph";

export interface Trial {
  path:string;
  branch:string;
  base:string;
  start:string;
  undo?:UndoMergeParams;
}

export function verifyState(repo:RepoState, trial:Trial, tested?:string) {
  const base = repo.worktrees.find(w => w.isMain);
  const copy = repo.worktrees.find(w => w.path === trial.path);
  if (!base || !copy || !base.head || !copy.head || base.head !== trial.start ||
      base.branch !== trial.base || copy.branch !== trial.branch || base.dirtyCount || copy.dirtyCount ||
      (tested !== undefined && (copy.head !== tested || tested === base.head))) return false;
  return true;
}

export function templates(tasks:WorkspaceTask[], siblings:string[]) {
  const find = (pattern:RegExp) => {
    const task = tasks.find(o => pattern.test(o.name));
    return task && task.source + "/" + task.name;
  };
  const test = find(/^(?:(?:cargo|make) )?test$/i);
  const build = find(/^(?:(?:cargo|make) )?build$/i);
  const lint = find(/^(?:lint|check|cargo clippy|typecheck|make lint)$/i);
  const sequence = (names:(string|undefined)[]): Graph | null => names.every(Boolean) ?
    names.map((task,i) => ({ ...node("task",i ? [{from:i-1,when:"pass"}] : []),task:task! })) : null;
  return {
    regression:sequence([test]),
    quality:sequence([lint,test]),
    release:sequence([test,build]),
    parallel:test && siblings.length ? example(["",...siblings]) : null,
  };
}

export function localPreview(raw:string) {
  const u = new URL(raw);
  if (!["http:","https:"].includes(u.protocol) ||
      !["localhost","127.0.0.1","[::1]"].includes(u.hostname) || u.username || u.password)
    throw Error("localhost");
  return u.href;
}
