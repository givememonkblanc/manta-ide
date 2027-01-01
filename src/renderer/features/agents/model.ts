import type { ChatThread, RepoState, TerminalSessionInfo, WorktreeInfo } from "../../../shared/types";
import type { IdeApi } from "../../../shared/api";

export type State = "approval" | "question" | "error" | "review" | "running" | "idle" | "closed";
export type Pulse = { tail: string; time: number; seq: number; tokens?: number; usd?: number };
export type Agent = {
  key: string; id: string; path: string; title: string; engine: string;
  kind: "chat" | "terminal"; state: State; created: number; time: number;
  detail: string; ticket: string; tokens?: number; usd?: number;
};

export function output(previous: Pulse | undefined, data: string, seq: number, time: number): Pulse {
  if (previous && previous.seq >= seq) return previous;
  const tail = ((previous?.tail ?? "") + data.slice(-4096))
    .replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\r/g, "\n").replace(/[\x00-\x09\x0b-\x1f]/g, "").slice(-1200);
  const tokens = [...tail.matchAll(/\btotal tokens\s*[:=]\s*([\d,]+)(?![\d.,kKmM])/gi)].at(-1);
  const cost = [...tail.matchAll(/\btotal cost\s*[:=]\s*\$([\d.]+)/gi)].at(-1);
  const n = Number(tokens?.[1].replace(/,/g,"")), price = Number(cost?.[1]);
  return {tail, time, seq, tokens:Number.isSafeInteger(n) ? n : previous?.tokens,
    usd:Number.isFinite(price) ? price : previous?.usd};
}

export function terminal(s: TerminalSessionInfo, pulse: Pulse | undefined, now: number): Agent {
  const time = pulse?.time ?? s.createdAt;
  const end = pulse?.tail.trim().split(/\n+/).slice(-3).join(" ").slice(-230) ?? "";
  const prompt = /(\[y\/n\]|\(y\/n\)|allow once|yes,? and don.t ask|승인하시겠|do you want to (?:allow|proceed)|permission required)/i;
  let state: State = "running";
  if (!s.running) state = s.exitCode === null ? "closed" : s.exitCode ? "error" : "review";
  else if (s.preset !== "shell" && now-time >= 1500) {
    if (prompt.test(end)) state = "approval";
    else if (/[?？]\s*[>❯›]?$/.test(end)) state = "question";
    else if (now-time > 30000) state = "idle";
  }
  const key = "pty/" + s.id + "/" + s.createdAt;
  return {key,id:s.id,path:s.worktreePath,title:s.title,engine:s.preset,kind:"terminal",
    created:s.createdAt,time,state,detail:s.running ? (s.preset==="shell" ? s.title : end.slice(-100)) : "exit " + (s.exitCode ?? "—"),
    ticket:[key,state,s.running ? (state==="approval" || state==="question" ? pulse?.seq : "") : s.exitCode].join("/"),
    tokens:s.preset==="shell"?undefined:pulse?.tokens,usd:s.preset==="shell"?undefined:pulse?.usd};
}

export function conversation(t: ChatThread): Agent {
  const last = t.messages.at(-1);
  const key = "chat/" + t.id + "/" + t.createdAt;
  const state: State = t.busy ? "running" : last?.error==="Task stopped by user" ? "idle" : last?.error ? "error" :
    last?.role !== "assistant" ? "idle" : /[?？]\s*$/.test(last.content) ? "question" : "review";
  return {key,id:t.id,path:t.worktreePath,title:t.title,engine:t.backend,kind:"chat",
    created:t.createdAt,time:last?.createdAt ?? t.createdAt,state,
    ticket:[key,state,last?.id].join("/"),
    detail:(last?.error || last?.toolCalls?.find(c=>c.status==="running")?.name || last?.content || t.mode).slice(0,110)};
}

export function attention(a:Agent) {
  return ["error","review","question","approval"].includes(a.state);
}

export type Tree = WorktreeInfo & { repo:RepoState };
export type Scan = { tree:Tree; files:string[]; partial:boolean };
export type Overlap = { file:string; trees:Tree[] };
export function overlaps(scans:Scan[]):Overlap[] {
  const index = new Map<string,Overlap>();
  for (const {tree,files} of scans) for (const file of new Set(files)) {
    const key = JSON.stringify([tree.repo.path,file]);
    if (!index.has(key)) index.set(key,{file,trees:[]});
    index.get(key)!.trees.push(tree);
  }
  return [...index.values()].filter(group=>group.trees.length>1);
}

// Bound Git concurrency even with many parallel worktrees. A failed branch read
// should not mask uncommitted changes we can still see.
export async function scanTrees(trees:Tree[], api:Pick<IdeApi,"gitStatus"|"gitBranchChanges">, signal:AbortSignal) {
  const scans:Scan[] = [];
  let next = 0;
  async function worker() {
    while (next<trees.length && !signal.aborted) {
      const tree = trees[next++];
      const main = tree.repo.worktrees.find(w=>w.isMain);
      let partial = false;
      const files = new Set<string>();
      try { for (const entry of await api.gitStatus(tree.path)) files.add(entry.path); }
      catch { partial = true; }
      if (!tree.isMain && !tree.folderTeam && !signal.aborted) {
        try { for (const entry of await api.gitBranchChanges(tree.path,main?.branch || undefined)) files.add(entry.path); }
        catch { partial = true; }
      }
      scans.push({tree,files:[...files],partial});
    }
  }
  await Promise.all([worker(),worker(),worker()]);
  return scans.sort((a,b)=>a.tree.path.localeCompare(b.tree.path));
}

export type Ledger = NonNullable<import("../../../shared/workspace").UiLayoutState["agents"]>;
export function sharedContext(ledger:Ledger,root?:string) {
  const brief = root && ledger.briefs[root];
  return brief && brief.enabled && brief.text.trim() ? "[Project brief]\n" + brief.text.trim() : "";
}
