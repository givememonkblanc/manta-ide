import { expect, test } from "bun:test";
import { attention, conversation, output, overlaps, scanTrees, sharedContext, terminal, type Tree } from "../src/renderer/features/agents/model";
import { changedLines } from "../src/renderer/features/agents/ranges";
import { handoff, handoffContext } from "../src/renderer/features/agents/handoff";
import { execute, node, parseGraph, type Graph } from "../src/renderer/features/studio/graph";
import type { ChatStreamEvent, ChatThread, TerminalSessionInfo } from "../src/shared/types";

const session:TerminalSessionInfo={id:"a",title:"dev",preset:"claude",worktreePath:"/app",running:true,exitCode:null,createdAt:100};
const thread:ChatThread={id:"t",title:"dev",backend:"manta-native",worktreePath:"/app",mode:"plan",busy:false,
  createdAt:1,messages:[{id:"r1",createdAt:10,role:"assistant",content:"Ready?"}]};

test("terminal silence alone never requests approval and shells ignore prompt heuristics",()=>{
  const p=output(undefined,"done",1,123);
  expect(terminal(session,p,60000).state).toBe("idle");
  const q=output(p,"\x1b[32mAllow once [y/n]\x1b[0m",2,500);
  expect(terminal(session,q,900).state).toBe("running");
  expect(terminal(session,q,3000).state).toBe("approval");
  expect(attention(terminal({...session,preset:"shell"},q,3000))).toBeFalse();
  expect(terminal({...session,running:false,exitCode:3},q,3000).state).toBe("error");
  expect(terminal({...session,running:false,exitCode:0},q,3000).state).toBe("review");
});

test("usage only counts explicit totals, tolerates split output and ignores stale buffers",()=>{
  const a=output(undefined,"Total tok",4,1000);
  const b=output(a,"ens: 12,500\nTotal cost: $0.074\n",5,2000);
  expect(b.tokens).toBe(12500);
  expect(b.usd).toBe(0.074);
  expect(output(b,"old",2,3000)).toBe(b);
  expect(output(b,"x".repeat(5000),6,4000).tokens).toBe(12500);
  expect(output(undefined,"Budget $3.20 · 125 tokens",1,1).usd).toBeUndefined();
});

test("inbox acknowledgements distinguish new questions, failures, and reused terminal IDs",()=>{
  const first=conversation(thread);
  expect(first.state).toBe("question");
  expect(conversation({...thread,busy:true}).state).toBe("running");
  expect(conversation({...thread,messages:[{...thread.messages[0],error:"failed"}]}).state).toBe("error");
  expect(conversation({...thread,messages:[{...thread.messages[0],id:"r2"}]}).ticket).not.toBe(first.ticket);
  expect(terminal(session,undefined,100).key).not.toBe(terminal({...session,createdAt:200},undefined,300).key);
});

test("brief requires explicit opt-in and stays scoped to its repository",()=>{
  const l={history:[],seen:[],briefs:{"/repo":{enabled:true,text:"keep UI"},"/other":{enabled:false,text:"private"}}};
  expect(sharedContext(l,"/repo")).toContain("keep UI");
  expect(sharedContext(l,"/other")).toBe("");
  expect(sharedContext(l,"/repo/sub")).toBe("");
});

const tree=(root:string,path:string):Tree=>({repo:{path:root,name:root,isGit:true,worktrees:[]},
  path,branch:path,dirtyCount:0,isMain:root===path,head:"root"});
test("overlap joins committed and uncommitted paths per repository, preserving partial reads",async()=>{
  const trees=[tree("a","a"),tree("a","b"),tree("a","c"),tree("z","z")];
  const scans=await scanTrees(trees,{
    gitStatus:async path=>path==="b"?[]:[{path:"test.ts",status:"M",staged:false,unstaged:true,untracked:false}],
    gitBranchChanges:async path=>{if(path==="c")throw Error("detached");return [{path:"test.ts",status:"M"}];}
  },new AbortController().signal);
  expect(scans.find(s=>s.tree.path==="c")?.partial).toBeTrue();
  const hits=overlaps(scans);
  expect(hits.length).toBe(1);
  expect(hits[0].trees.map(t=>t.path)).toEqual(["a","b","c"]);
});
test("diff line hints omit context and preserve deletion anchors",()=>{
  expect(changedLines("--- a\n+++ b\n@@ -1,3 +1,4 @@\n a\n-old\n+new\n+line\n c\n@@ -8,2 +9 @@\n c\n-last")).toBe("2–3, −1 @ 10");
  expect(changedLines("Binary files differ")).toBe("");
});

test("only direct predecessor replies are forwarded and each is bounded",()=>{
  const input=node("agent",[{from:1,when:"pass"}]);
  const ctx=handoffContext("my brief",input,new Map([[0,"other reply"],[1,"x".repeat(5000)]]));
  expect(ctx).toContain("my brief");
  expect(ctx).not.toContain("other reply");
  expect(ctx.endsWith("x".repeat(4000))).toBeTrue();
  expect(ctx).not.toContain("x".repeat(4001));
});

test("native handoff waits for the matching completed turn and removes listeners",async()=>{
  let off=false;
  const result=await handoff({chatCreate:async()=>thread,chatCancel:async()=>{},
    onChatEvent:fn=>{setTimeout(()=>{
      fn({type:"turn-done",threadId:"other",thread:{...thread,messages:[]}});
      fn({type:"turn-done",threadId:"t",thread});
    },5);return ()=>{off=true;};},
    chatSend:async()=>({...thread,busy:true})},"/app","manta-native","inspect","brief",new AbortController().signal);
  expect(result).toEqual({ok:true,log:"Ready?"});
  expect(off).toBeTrue();
});
test("Electron handoff rejects assistant errors, cancellation stops only its own thread",async()=>{
  const control=new AbortController();
  let cancelled="";
  const api={chatCreate:async()=>thread,chatCancel:async(id:string)=>{cancelled=id;},
    onChatEvent:(_fn:(event:ChatStreamEvent)=>void)=>()=>{},
    chatSend:async()=>({...thread,messages:[{...thread.messages[0],error:"failure"}]})};
  expect((await handoff(api,"/app","manta-native","check","",control.signal)).ok).toBeFalse();
  const wait=handoff({...api,chatSend:async()=>{control.abort();return thread;}},"/app","manta-native","check","",control.signal);
  await expect(wait).rejects.toThrow("Cancelled");
  expect(cancelled).toBe("t");
});

test("parallel agent nodes support conditions and reject unknown provider names",async()=>{
  const graph:Graph=[{...node("agent"),engine:"manta-native"},{...node("agent"),engine:"codex"},
    {...node("agent",[{from:0,when:"pass"},{from:1,when:"pass"}]),engine:"claude"},
    node("task",[{from:1,when:"fail"}])];
  const states=await execute(graph,async i=>({ok:i!==1,log:"ok"}),()=>{},new AbortController().signal);
  expect(states.map(r=>r.state)).toEqual(["pass","fail","skipped","pass"]);
  expect(()=>parseGraph([{...graph[0],engine:"shell"}])).toThrow();
  expect(()=>parseGraph([{...graph[0],engine:["codex"]}])).toThrow();
});
