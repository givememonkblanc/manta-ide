import { test, expect } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { ChatThread } from "../src/shared/chat";
import { TaskResult } from "../src/renderer/features/agents/TaskResult";
import { conversation } from "../src/renderer/features/agents/model";

function task(busy:boolean, error?:string):ChatThread{
  return {id:"team-task",worktreePath:"/copy",title:"original",backend:"team",mode:"build",busy,createdAt:1,
    messages:[
      {id:"1",role:"user",content:"original",createdAt:1},
      {id:"2",role:"assistant",content:"initial report",createdAt:2},
      {id:"3",role:"user",content:"clarification",createdAt:3},
      {id:"4",role:"assistant",createdAt:4,error,content:busy?"":error??"verified\n\nnode --test · exit 0",
       toolCalls:[
         {id:"team-1",name:"Codex · Plan",status:"completed",
          output:JSON.stringify({first:"opencode",firstTask:"aggregate",secondTask:"render",contract:"stable"})},
         {id:"team-2",name:"Manta · node --test",status:"completed",output:"node --test · exit 1\nfailure"},
         {id:"team-3",name:"Codex · Fix",status:busy?"running":"completed"}
       ]}
    ]};
}
function render(thread:ChatThread){
  const noop=()=>{};
  return renderToStaticMarkup(<TaskResult thread={thread} ko started={noop} done={noop} details={noop} blocked={false}/>);
}
test("one team card keeps the original brief and explains handoff and repair",()=>{
  const t=task(true),html=render(t);
  expect(conversation(t).state).toBe("running");
  for(const text of ["original","clarification","OpenCode · aggregate","Codex · render","Codex · 자동 수정","! Manta · node --test"])expect(html).toContain(text);
  expect(html).not.toContain("firstTask");
  expect(html).not.toContain("확인 완료");
});
test("completed repair collapses the activity and only a verified result is ready",()=>{
  const t=task(false);
  expect(conversation(t).state).toBe("review");
  expect(render(t)).toContain("협업 과정");
  expect(render(t)).toContain("검사 통과");
  const failed=task(false,"not verified");
  expect(conversation(failed).state).toBe("error");
  expect(render(failed)).not.toContain("검사 통과");
  expect(conversation(task(false,"Task stopped by user")).state).toBe("idle");
});
