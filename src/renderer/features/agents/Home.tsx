import { Bot, ChevronRight, GitMerge, GitCompareArrows, MonitorPlay, Plus, MessageSquare, TerminalSquare } from "lucide-react";
import { nextAction, type Handoff } from "../../../shared/handoff";
import { useLastCheck } from "../studio/checkHistory";
import { useWork } from "../studio/Work";
import type { Machine } from "../computers/model";
import type { Agent, State, Tree, Overlap } from "./model";

type Props={
  ko:boolean; data:{agents:Agent[]; inbox:Agent[]; risks:Overlap[]; trees:Tree[]}; desktops:Machine[];
  labels:Record<State,string>; start:()=>void; manage:(issues:boolean)=>void;
  open:(path:string,agent?:Agent,changes?:boolean)=>void;
  review:(m:Machine)=>void;
  pick:(tree:Tree,target?:string,file?:string)=>void;
};

function Resume({tree,ko,item}:{tree:Tree;ko:boolean;item:Handoff}) {
  const {inspect}=useWork();
  const files=[...new Set(item.recent.map(e=>e.file))];
  const sources=[...new Set(item.recent.map(e=>e.source.name))].join(", ");
  const step=nextAction(tree.head,useLastCheck(tree.path));
  const action=ko?{check:"검사하기",fix:"실패 확인",finish:"마무리"}:{check:"Check changes",fix:"Review failure",finish:"Finish"};
  return <button className="home-row" onClick={()=>inspect(tree.path,step==="check"?"checks":"report")}>
    <GitMerge size={18}/><span><strong title={files.join(", ")}>{files[0]}{files.length>1 && " +"+(files.length-1)}</strong>
      <small title={tree.path}>{tree.repo.name} / {tree.branch || tree.head} · {sources}</small></span>
    <b>{action[step]}</b><ChevronRight size={15}/>
  </button>;
}

export function Home({ko,data,desktops,labels,start,manage,open,review,pick}:Props) {
  const t=(en:string,kr:string)=>ko?kr:en;
  const {items}=useWork();
  const {inbox,agents,risks,trees}=data;
  const byPath=new Map(trees.map(w=>[w.path,w]));
  const location=(path:string)=>{
    const w=byPath.get(path);
    return w?w.repo.name+" / "+(w.branch || w.head):path;
  };
  const urgent=inbox.filter(a=>a.state!=="review");
  const seen=new Set(urgent.map(a=>a.key));
  const row=(a:Agent)=>{
    const Icon=a.kind==="chat"?MessageSquare:TerminalSquare;
    const needsReply=a.state==="question" || a.state==="approval";
    return <button key={a.key} className="home-row" onClick={()=>open(a.path,a)}>
      <Icon size={18}/><span><strong title={a.title}>{a.title || a.engine}</strong>
        <small title={a.path}>{a.engine} · {location(a.path)}</small></span>
      <span data-state={a.state}>{a.engine==="shell" && a.state==="running"?t("Open","연결됨"):labels[a.state]}</span>
      <b>{needsReply?t("View","확인"):t("Open","열기")}</b><ChevronRight size={15}/>
    </button>;
  };
  const compare=()=>{
    const [{trees:affected,file}]=risks;
    if(risks.length===1 && affected.length===2) pick(affected[0],affected[1].path,file);
    else manage(true);
  };
  const tasks=[
    ...urgent.map(row),
    ...(risks.length?[<button key="overlaps" className="home-row" onClick={compare}>
      <GitCompareArrows size={18}/><span><strong>{t("Files changed in multiple copies","여러 작업본에서 바뀐 파일")} · {risks.length}</strong>
      <small>{risks[0].trees[0].repo.name} / {risks[0].file}</small></span>
      <b>{t("Compare","비교")}</b><ChevronRight size={15}/></button>]:[]),
    ...items.flatMap(item=>{
      const tree=byPath.get(item.path);
      return tree?[<Resume key={"review:"+item.path} item={item} tree={tree} ko={ko}/>]:[];
    }),
    ...desktops.filter(m=>m.state==="running").map(m=><button key={m.id} className="home-row" onClick={()=>review(m)}>
      <MonitorPlay size={18}/><span><strong>{m.name}</strong><small title={m.path}>{location(m.path)}</small></span>
      <span data-state="running">{t("Desktop on","컴퓨터 실행 중")}</span>
      <b>{t("Review","변경 검토")}</b><ChevronRight size={15}/></button>),
    ...agents.filter(a=>!seen.has(a.key) && a.state!=="closed")
      .sort((a,b)=>Number(b.state==="running")-Number(a.state==="running") || b.time-a.time).map(row),
  ];
  return <div className="ah-inner home">
    <header>
      <h1>{t("My work","내 작업")}</h1>
      <button className="ah-primary" onClick={start}><Plus size={16}/>{t("New task","새 작업")}</button>
    </header>
    {tasks.length ? <section className="home-list">{tasks.slice(0,6)}</section> :
      <section className="home-empty"><Bot size={30}/>
        <h2>{t("What would you like to build?","어떤 작업을 맡길까요?")}</h2>
        <p>{t("Start a new task to work with one AI or split it across several.","새 작업에서 한 AI와 대화하거나 여러 AI에게 나눠 맡길 수 있어요.")}</p>
      </section>}
    <footer><button onClick={()=>manage(false)}>{t("Manage all agents","전체 에이전트 관리")}
      {tasks.length>6 && " · +"+(tasks.length-6)}<ChevronRight size={14}/></button></footer>
  </div>;
}
