import { expect,test } from "bun:test";
import { ChatManager } from "../src/main/chat/manager";
import { profile,localAddress,plainOutput,intent,diagnosis } from "../src/renderer/features/studio/projectAnalysis";

const tasks=["dev","test","build"].map(name=>({name,source:"package.json" as const,command:"npm run "+name}));
test("detects package manager, frameworks and missing setup from files without running scripts",()=>{
  const a=profile(["package.json","tsconfig.json","pnpm-lock.yaml"],JSON.stringify({dependencies:{react:"18",vite:"6"}}),tasks);
  expect(a.stack).toContain("TypeScript");
  expect(a.stack).toContain("react");
  expect(a.launch[0].command).toBe("pnpm run dev");
  expect(a.install).toBe("pnpm install");
  expect(a.tests.map(v=>v.name)).toEqual(["test","build"]);
  expect(profile(["package.json"],"broken",[]).invalid).toBe(true);
  expect(profile(["Cargo.toml"],"",[]).launch[0].command).toBe("cargo run");
  expect(profile(["requirements.txt"],"",[]).launch).toHaveLength(0);
});
test("terminal cleanup and local preview discovery",()=>{
  const log="\x1b[?1004h\x1b[32mLocal: http://localhost:5412/\x1b[0m";
  expect(plainOutput(log)).toBe("Local: http://localhost:5412/");
  expect(localAddress(log)).toBe("http://localhost:5412/");
  expect(localAddress("server http://0.0.0.0:8090")).toBe("http://127.0.0.1:8090/");
  for(const url of ["https://example.net:3000","javascript:alert(1)","http://localhost:80000/","http://localhost:8000.example.org"])
    expect(localAddress(url)).toBe("");
});
test("guide maps questions and actionable errors in both languages",()=>{
  expect(intent("어제 작업하던 거 어디 있어?")).toBe("resume");
  expect(intent("Claude랑 Codex 둘 다 시켜보고 싶어")).toBe("parallel");
  expect(intent("how do I start it?")).toBe("launch");
  expect(intent("잘못 수정했는데 어떻게 되돌려?")).toBe("restore");
  expect(intent("테스트 어떻게 실행해?")).toBe("checks");
  expect(diagnosis("EADDRINUSE",true)).toContain("포트");
  expect(diagnosis("Cannot find module",false)).toContain("dependencies");
});
test("the AI guide supplies context to a plan turn without replacing the user's visible question",async()=>{
  let sent="",done=false;
  const manager=new ChatManager((_thread,prompt,cb)=>{
    sent=prompt;
    cb.onTextDelta("Open Run");
    return {promise:Promise.resolve(),cancel:()=>{}};
  });
  manager.onEvent(e=>{if(e.type==="turn-done")done=true;});
  const thread=manager.create("/test","manta-native","plan");
  const answer=await manager.send(thread.id,"How do I run?",[],"Guide context: dev");
  expect(done).toBe(true);
  expect(sent).toContain("PLAN MODE");
  expect(sent).toContain("Guide context: dev");
  expect(answer.messages[0].content).toBe("How do I run?");
  expect(answer.messages[1].content).toBe("Open Run");
});

test("a runnable check selected on the host survives project profiling",()=>{
  const one={source:"package.json" as const,name:"test",resolved:true,command:"node --test board.test.cjs"};
  const result=profile(["package.json"],'{"dependencies":{"one":"1"}}',[one]);
  expect(result.tests[0].command).toBe(one.command);
  expect(result.install).toBe("");
  expect(profile(["package.json"],"{}",[{...one,command:"bun run test"}]).tests[0].command).toBe("bun run test");
});
