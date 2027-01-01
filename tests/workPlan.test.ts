import { test, expect } from "bun:test";
import { available,resolved } from "../src/renderer/features/agents/workPlan";
import type { Overlap } from "../src/renderer/features/agents/model";
import type { Handoff } from "../src/shared/handoff";

test("signed-in Codex is preferred, disconnected providers are not the default",()=>{
  const engines={codexInstalled:true,codexSignedIn:true,agyInstalled:false,opencodeInstalled:true};
  const info={connected:false,configDir:"",sources:[],engines};
  expect(available(info).map(a=>a.target)).toEqual(["codex","opencode"]);
  engines.codexSignedIn=false;
  expect(available(info).map(a=>a.target)).toEqual(["opencode"]);
  expect(available()).toEqual([]);
});

test("only a fully accepted incoming edit disappears, and a new edit resurfaces",async()=>{
  const risk={file:"a",trees:[{path:"a"},{path:"b"}]} as Overlap;
  const items:Handoff[]=[{space:"w",path:"b",recent:[{file:"a",source:{kind:"tree",id:"a",name:"a"}}]}];
  let content="first\n2\n3\n";
  const api={gitMergeBaseFile:async()=>"1\n2\n3\n",readFile:async(path:string)=>({
    content:path==="b"?"first\n2\nthird\n":content,truncated:false
  })};
  expect(await resolved(risk,[],api)).toBe(false);
  expect(await resolved(risk,items,api)).toBe(true);
  content="first\nsecond\n3\n";
  expect(await resolved(risk,items,api)).toBe(false);
});
