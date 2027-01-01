import { test, expect } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkContext } from "../src/renderer/features/studio/Work";
import { Home } from "../src/renderer/features/agents/Home";
import type { Agent } from "../src/renderer/features/agents/model";

function render(agents:Agent[],inbox:Agent[]) {
  const noop=()=>{};
  const work={basic:true,items:[],inspect:()=>true,applied:noop,finish:noop,resume:()=>true};
  return renderToStaticMarkup(<WorkContext.Provider value={work}>
    <Home ko start={noop} manage={noop} open={noop} review={noop} pick={noop}
      data={{agents,inbox,risks:[],trees:[]}} desktops={[]}
      labels={{idle:"Idle",closed:"Closed",running:"Running",error:"Failed",approval:"Approval",question:"Question",review:"Review"}}/>
  </WorkContext.Provider>);
}

test("the empty home has a single launch action and a way to open full management",()=>{
  const html=render([],[]);
  expect(html.match(/<button\b/g)?.length).toBe(2);
  expect(html).toContain("전체 에이전트 관리");
  expect(html).not.toContain("사용량");
});

test("the home list prioritizes an unanswered session once and limits recent activity",()=>{
  const agents:Agent[]=Array.from({length:9},(_,i)=>({
    key:String(i),id:String(i),engine:"codex",path:"/one",title:"Task "+i,kind:"chat",
    created:i,time:i,state:i===0?"question":i===8?"closed":"running",detail:"",ticket:String(i),
  }));
  const html=render(agents,[agents[0]]);
  expect(html.match(/class="home-row"/g)?.length).toBe(6);
  expect(html.indexOf(">Task 0<")).toBeLessThan(html.indexOf(">Task 7<"));
  expect(html.match(/>Task 0</g)?.length).toBe(1);
  expect(html).not.toContain(">Task 8<");
  expect(html).toContain("+2");
});
