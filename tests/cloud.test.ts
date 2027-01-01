import {test,expect} from "bun:test";
import {approvedTarget,suggest,validTarget} from "../src/shared/cloud";

test("suggest a loopback trial without connecting to any SSH destination",()=>{
  const target=suggest("My App!",{kind:"static",folder:"out",dockerfile:false,evidence:"out",stateful:false});
  expect(target.host).toBe("local");
  expect(target.folder).toBe("out");
  expect(validTarget(target)).toBe(true);
  expect(validTarget({...target,host:"deploy@staging.example"})).toBe(true);
  for(const patch of [{host:"-oProxyCommand"},{host:"a b"},{port:"80"},{port:"65536"},
    {internal:"0"},{folder:"../source"},{probe:"//outside"},{name:"../app"}]){
    expect(validTarget({...target,...patch})).toBe(false);
  }
});

test("approval binds a reviewed artifact to the QA snapshot",()=>{
  const target=suggest("board");
  const preview={snapshot:"v2",digest:"artifact",files:["index.html"]};
  expect(()=>approvedTarget(target,preview,"v1")).toThrow();
  expect(()=>approvedTarget(target,{...preview,files:[]},"v2")).toThrow();
  expect(()=>approvedTarget(target,{...preview,digest:undefined},"v2")).toThrow();
  expect(approvedTarget(target,preview,"v2")).toEqual({...target,digest:"artifact",snapshot:"v2"});
});
