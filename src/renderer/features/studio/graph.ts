export const conditions = ["pass", "fail", "always"] as const;
export type Condition = typeof conditions[number];
export type Link = { from: number; when: Condition };
export type Node = {
  engine?: "manta-native"|"manta-codex"|"manta-agy"|"claude"|"codex"|"agy"|"opencode";
  edit?: boolean;
  kind: "task" | "agent" | "join" | "report";
  branch: string; // Empty means the active worktree. Never accept a directory from a manifest.
  task: string;
  inputs: Link[];
  any: boolean;
};
export type Graph = Node[];
export type State = "waiting" | "running" | "pass" | "fail" | "skipped" | "stopped";
export type Result = { state: State; log?: string; start?: number; end?: number };
export const limit = 16;

export function node(kind: Node["kind"], inputs: Link[] = [], branch = ""): Node {
  return { kind, branch, task: "test", inputs, any:false };
}

export function example(branches: string[]): Graph {
  const tasks = branches.slice(0, 4).map(b => node("task", [], b));
  if (!tasks.length) tasks.push(node("task"));
  const from = tasks.length;
  return [...tasks, node("join",tasks.map((_,i) => ({from:i,when:"always"}))),
    node("report",[{from,when:"pass"}]), node("report",[{from,when:"fail"}])];
}

export function levels(graph: Graph) {
  const depths: number[] = [];
  const visiting = new Set<number>();
  function visit(i: number): number {
    if (visiting.has(i) || !graph[i]) throw Error("cycle");
    if (depths[i] !== undefined) return depths[i];
    visiting.add(i);
    depths[i] = Math.max(-1,...graph[i].inputs.map(edge => visit(edge.from))) + 1;
    visiting.delete(i);
    return depths[i];
  }
  graph.forEach((_,i) => visit(i));
  return depths;
}

export function parseGraph(raw: unknown): Graph {
  if (!Array.isArray(raw) || !raw.length || raw.length > limit) throw Error("graph");
  const graph = raw.map(({kind,branch,task,inputs,any,engine,edit}): Node => {
    if ((kind==="agent" && (typeof engine!=="string" || !["manta-native","manta-codex","manta-agy","claude","codex","agy","opencode"].includes(engine))) ||
        !["agent","task","join","report"].includes(kind) || typeof any !== "boolean" ||
        typeof branch !== "string" || branch.length > 256 || typeof task !== "string" ||
        !task.trim() || task.length > (kind==="agent"?4000:256) || !Array.isArray(inputs) || inputs.length >= raw.length ||
        new Set(inputs.map(e => e.from)).size !== inputs.length) throw Error("node");
    return { kind, branch, task, any, ...(kind==="agent"?{engine,edit:edit===true}:{}), inputs:inputs.map(({from,when}: Link) => {
      if (!Number.isInteger(from) || from < 0 || from >= raw.length || !conditions.includes(when)) throw Error("link");
      return {from,when};
    }) };
  });
  levels(graph);
  return graph;
}

export function removeNode(graph: Graph, index: number) {
  return graph.filter((_,i) => i !== index).map(n => ({...n, inputs:n.inputs
    .filter(e => e.from !== index).map(e => ({...e,from:e.from > index ? e.from-1 : e.from}))}));
}

export type Outcome = { ok:boolean; log:string };

// A dependency settles once. OR also waits for all inputs, preventing a second launch on late results.
export async function execute(raw: Graph, run: (i:number) => Promise<Outcome>,
  update: (results:Result[]) => void, signal: AbortSignal) {
  const graph = parseGraph(raw);
  const results: Result[] = graph.map(() => ({state:"waiting"}));
  const pending = new Map<number, Promise<void>>();
  const publish = () => update(results.slice());
  const origin = performance.now();
  const time = () => Math.round(performance.now()-origin);
  async function launch(i:number) {
    const start = time();
    results[i] = {state:"running",start};
    publish();
    try {
      const {ok,log} = await run(i);
      results[i] = {state:ok ? "pass" : "fail",log,start,end:time()};
    } catch (error) {
      results[i] = {state:"fail",log:String(error),start,end:time()};
    }
  }
  while (true) {
    let changed = false;
    for (const [i,n] of graph.entries()) {
      if (results[i].state !== "waiting") continue;
      if (signal.aborted) { results[i] = {state:"stopped"}; changed = true; continue; }
      const states = n.inputs.map(e => results[e.from].state);
      if (states.some(s => s === "waiting" || s === "running")) continue;
      const matches = n.inputs.map(({when},j) => states[j] === when ||
        (when === "always" && (states[j] === "pass" || states[j] === "fail")));
      if (matches.length && !(n.any ? matches.some(Boolean) : matches.every(Boolean))) {
        results[i] = {state:"skipped"};
      } else if (n.kind === "task" || n.kind === "agent") {
        if (pending.size >= 4) continue;
        pending.set(i,launch(i).finally(() => pending.delete(i)));
      } else {
        results[i] = {state:n.kind === "join" && states.includes("fail") ? "fail" : "pass",end:time()};
      }
      changed = true;
    }
    publish();
    if (changed) continue;
    if (!pending.size) return results;
    await Promise.race(pending.values());
  }
}
