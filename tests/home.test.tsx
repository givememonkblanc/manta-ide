import { test, expect } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkContext } from "../src/renderer/features/studio/Work";
import { Home, type DeskProps } from "../src/renderer/features/agents/Home";
import type { Agent } from "../src/renderer/features/agents/model";

function render(agents:Agent[],inbox:Agent[],page:DeskProps["page"]="work",machines:{path:string;name:string;state:string}[]=[]) {
  const repo={name:"Sample",path:"/one",isGit:true,worktrees:[{branch:"main",head:"abc",path:"/one",isMain:true}]};
  const noop=()=>{};
  const work={basic:true,items:[],inspect:()=>true,applied:noop,finish:noop,resume:()=>true};
  return renderToStaticMarkup(<WorkContext.Provider value={work}>
    <Home {...({
      page,ko:true,open:noop,review:noop,pick:noop,groups:[],current:repo,
      ws:{repos:[repo],ledger:{briefs:{},history:[]}},
      data:{agents,inbox,risks:[],trees:repo.worktrees.map(w=>({...w,repo})),scans:[]},fleetState:{fleet:{ready:true,machines}}
    } as unknown as DeskProps)}
      labels={{idle:"Idle",closed:"Closed",running:"Running",error:"Failed",approval:"Approval",question:"Question",review:"Review"}}/>
  </WorkContext.Provider>);
}

test("start inline in a project without the management detour",()=>{
  const html=render([],[]);
  expect(html).toContain("무엇을 만들어 볼까요?");
  expect(html).toContain("별도 Git 작업본");
  expect(html).toContain("Sample");
  expect(html).not.toContain("전체 에이전트 관리");
  expect(render([],[],"history")).toContain("작업·AI·파일 검색");
  expect(render([],[],"live")).toContain("실행 중인 로컬 AI가 없어요");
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

test("the live shortcut only counts computers from this project",()=>{
  const html=render([],[],"work",[
    {path:"/one",name:"Alpha",state:"running"},
    {path:"/one",name:"Beta",state:"paused"},
    {path:"/elsewhere",name:"Gamma",state:"running"}
  ]);
  expect(html).toContain("2대 중 1대 실행 중");
  expect(html).toContain("Alpha");
  expect(html).toContain("Beta");
  expect(html).not.toContain("Gamma");
  expect(render([],[])).not.toContain("live-shortcut");
});
