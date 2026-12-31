import { expect, test } from "bun:test";
import { execute, example, levels, node, parseGraph, removeNode, type Graph, type Outcome } from "../src/renderer/features/studio/graph";
import { fresh, manifest, importSpace } from "../src/renderer/features/studio/book";

const pass = {ok:true,log:"ok"};
const fail = {ok:false,log:"error"};
const run = (g:Graph, job:(i:number)=>Promise<Outcome>, ctrl = new AbortController()) =>
  execute(g,job,()=>{},ctrl.signal);
const after = (from:number,when:"pass"|"fail"|"always"="pass") => node("task",[{from,when}]);

test("parallel tasks start before either resolves and wait for the slower sibling at a join", async () => {
  const graph = example(["a","b"]);
  const calls:number[] = [];
  const resolvers:((o:Outcome)=>void)[] = [];
  graph.push(after(2),after(2,"fail"));
  const result = run(graph, async i => {
    calls.push(i);
    if (i>=2) return pass;
    return new Promise(resolve => resolvers[i]=resolve);
  });
  expect(calls).toEqual([0,1]);
  resolvers[1](fail);
  await Bun.sleep(1);
  expect(calls).toEqual([0,1]);
  resolvers[0](pass);
  expect((await result).map(r=>r.state)).toEqual(["pass","fail","fail","skipped","pass","skipped","pass"]);
  expect(calls).toEqual([0,1,6]);
});

test("success path skips failure and skipped dependencies cannot trigger always", async () => {
  const graph = example(["a","b"]);
  graph.push(after(4,"always"));
  expect((await run(graph,async()=>pass)).map(r=>r.state)).toEqual(["pass","pass","pass","pass","skipped","skipped"]);
});

test("exceptions choose failure, OR converges once while AND skips", async () => {
  const both = node("task",[{from:0,when:"pass"},{from:1,when:"pass"}]);
  const g = [node("task"),node("task"),both,{...both,any:true},after(0,"fail")];
  const calls:number[] = [];
  const out = await run(g,async i => { calls.push(i); if (!i) throw Error("timeout"); return pass; });
  expect(calls).toEqual([0,1,3,4]);
  expect(out[0].log).toContain("timeout");
  expect(out[2].state).toBe("skipped");
});

test("four task ceiling with reverse ordering and queues",async () => {
  let active=0,peak=0;
  const graph = [after(9),...Array.from({length:9},()=>node("task"))];
  const out = await run(graph,async () => {
    peak=Math.max(peak,++active);
    await Bun.sleep(3);
    active--;
    return pass;
  });
  expect(peak).toBe(4);
  expect(out.every(r=>r.state==="pass")).toBe(true);
  expect(out[0].start!).toBeGreaterThanOrEqual(out[9].end!);
});

test("stop waits for active checks but suppresses queued tasks",async()=>{
  const ctrl = new AbortController();
  const out = await run([node("task"),after(0)],async()=>{ ctrl.abort(); return pass; },ctrl);
  expect(out.map(r=>r.state)).toEqual(["pass","stopped"]);
});

test("invalid links, cycles, oversized or unknown nodes cannot launch work", async()=>{
  let calls=0;
  for(const g of [[after(1),after(0)],[after(0)],[after(-1)],[after(9)],Array(17).fill(node("task")),
    [{...node("task"),kind:"shell"}],[node("task"),node("task",[{from:0,when:"pass"},{from:0,when:"fail"}])]]) {
    await expect(run(g as Graph,async()=>{ calls++;return pass; })).rejects.toThrow();
  }
  expect(calls).toBe(0);
});

test("removing a node remaps every remaining connection",()=>{
  const graph=removeNode(example(["a","b"]),0);
  expect(levels(graph)).toEqual([0,1,2,2]);
  expect(graph[1].inputs).toEqual([{from:0,when:"always"}]);
});

test("portable graphs keep task references, discard embedded commands, and support old spaces",()=>{
  const s=fresh("demo");
  expect(importSpace(manifest(s,[]),[]).space.graph).toBeUndefined();
  s.graph=example(["","other"]);
  const raw=JSON.parse(manifest(s,[]));
  raw.graph[0].command="ignored";
  expect(importSpace(JSON.stringify(raw),[]).space.graph).toEqual(s.graph);
  expect(parseGraph(raw.graph)).toEqual(s.graph);
  raw.graph[0].inputs=[{from:2,when:"fail"}];
  expect(()=>importSpace(JSON.stringify(raw),[])).toThrow();
});
