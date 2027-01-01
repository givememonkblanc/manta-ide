import { test, expect } from "bun:test";
import { available,resolved,saveCopy,readCopy } from "../src/renderer/features/agents/workPlan";
import type { Overlap } from "../src/renderer/features/agents/model";
import { forWorkspace, recordApplication, type Handoff } from "../src/shared/handoff";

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

test("work copy checks survive desktop restart and stay bound to one branch and project",()=>{
  const copy={path:"/copy",root:"/root",branch:"fanout/demo/codex",base:"main",start:"1234567",label:"Codex",time:1,
    check:{head:"1234568",passed:true,time:2,duration:200}};
  const ledger=JSON.parse(JSON.stringify(saveCopy({history:[],briefs:{},seen:[]},copy)));
  expect(readCopy(ledger,copy.root,copy.path,copy.branch)).toEqual(copy);
  expect(readCopy(ledger,"/other",copy.path,copy.branch)).toBeUndefined();
  expect(readCopy(ledger,copy.root,copy.path,"fanout/other/codex")).toBeUndefined();
  expect(saveCopy(ledger,{...copy,restored:3}).copies).toHaveLength(1);
});

test("restoring the original keeps file-pick evidence scoped to the same workspace",async()=>{
  const risk={file:"readme",trees:[{path:"source"},{path:"copy"}]} as Overlap;
  const accepted=recordApplication([],"demo","copy",{file:risk.file,source:{kind:"tree",id:"source",name:"A"}});
  const paths=risk.trees.map(t=>t.path);
  const api={gitMergeBaseFile:async()=>"title\ntext\n",readFile:async(path:string)=>({
    content:path==="source"?"new\ntext\n":"new\nother\n",truncated:false
  })};
  expect(await resolved(risk,forWorkspace(accepted,"demo",paths),api)).toBe(true);
  expect(await resolved(risk,forWorkspace(accepted,"other",paths),api)).toBe(false);
});
