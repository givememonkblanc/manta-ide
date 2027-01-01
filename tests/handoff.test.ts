import { expect, test } from "bun:test";
import { nextAction, forWorkspace, nextDesktop, recordApplication, type Application } from "../src/shared/handoff";
import { invalidateCheck, lastCommand, recordCheck, runProjectCheck, lastCheck } from "../src/renderer/features/studio/checkHistory";

const a:Application={source:{kind:"desktop",id:"one",name:"Codex"},file:"score.cjs"};
const b:Application={source:{kind:"desktop",id:"two",name:"OpenCode"},file:"score.cjs"};
const c:Application={source:{kind:"tree",id:"/branch",name:"review"},file:"index.ts"};

test("basic mode offers one next step based on the last check of this commit",()=>{
  expect(nextAction("a")).toBe("check");
  expect(nextAction("b",{head:"a",passed:true})).toBe("check");
  expect(nextAction("",{head:"",passed:true})).toBe("check");
  expect(nextAction("b",{head:"b",passed:false})).toBe("fix");
  expect(nextAction("b",{head:"b",passed:true})).toBe("finish");
});

test("a review groups sources on the same destination without duplicating reapplied files",()=>{
  let items=recordApplication([],"space","/main",a);
  items=recordApplication(items,"space","/main",b);
  items=recordApplication(items,"space","/main",c);
  items=recordApplication(items,"space","/main",a);
  expect(items).toEqual([{space:"space",path:"/main",recent:[a,c,b]}]);
});

test("switching workspaces or removing a destination never retargets the review",()=>{
  let items=recordApplication([],"space","/main",a);
  items=recordApplication(items,"other","/main",b);
  items=recordApplication(items,"space","/copy",c);
  expect(forWorkspace(items,"space",["/main"])[0].recent).toEqual([a]);
  expect(forWorkspace(items,"other",["/main"])[0].recent).toEqual([b]);
  expect(forWorkspace(items,"space",["/copy"])[0].recent).toEqual([c]);
  expect(forWorkspace(items,"space",["/new"])).toEqual([]);
});

test("next review skips stopped, unrelated and visited machines",()=>{
  const list=[
    {id:"off",path:"/main",state:"paused"},
    {id:"other",path:"/copy",state:"running"},
    {id:"one",path:"/main",state:"running"},
    {id:"two",path:"/main",state:"running"},
  ];
  expect(nextDesktop(list,"/main",["one"])?.id).toBe("two");
  expect(nextDesktop(list,"/main",["one","two"])).toBeUndefined();
});

const pass={exitCode:0,output:"ok",timedOut:false,durationMs:20};
test("merging more changes clears the old result but allows a manual retry in the same folder",()=>{
  recordCheck("/first","h","test",pass);
  recordCheck("/second","h","build",{...pass,exitCode:1,output:"failure"});
  expect(lastCheck("/first")?.passed).toBe(true);
  invalidateCheck("/first");
  expect(lastCheck("/first")).toBeUndefined();
  expect(lastCommand("/first")).toBe("test");
  expect(lastCheck("/second")?.passed).toBe(false);
  expect(lastCheck("/second")?.output).toBe("failure");
});

test("a check finishing after another application cannot certify the new file",async()=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,"window");
  let release!:(value:typeof pass)=>void;
  const pending=new Promise<typeof pass>(resolve=>{release=resolve;});
  try {
    Object.defineProperty(globalThis,"window",{configurable:true,value:{ide:{runCheck:()=>pending}}});
    const first=runProjectCheck("/changed","h","test");
    invalidateCheck("/changed");
    release(pass);
    await first;
    expect(lastCheck("/changed")).toBeUndefined();
    await runProjectCheck("/changed","h","build");
    expect(lastCheck("/changed")?.command).toBe("build");
    expect(lastCheck("/changed")?.passed).toBe(true);
  } finally {
    if (previous) Object.defineProperty(globalThis,"window",previous);
    else Reflect.deleteProperty(globalThis,"window");
  }
});
