import { FolderReview } from "./FolderReview";
import { TaskResult, teamStep } from "./TaskResult";
import { Delivery } from "../delivery/Delivery";
import { useEffect, useState } from "react";
import { ArrowUpRight, Search, MonitorPlay, ChevronRight, GitCompareArrows, MessageSquare, TerminalSquare } from "lucide-react";
import { ProjectPicker } from "./ProjectPicker";
import { Compose } from "./Compose";
import { Records } from "./Records";
import type { Agent, State, Overlap } from "./model";
import type { HubProps } from "./AgentHub";
import { Sheet } from "../desk/DeskRail";
import { useWork } from "../studio/Work";
import { SafePanel } from "../studio/SafePanel";
import { readCopy, resolved, saveCopy, type WorkCopy } from "./workPlan";

export type DeskProps=Omit<HubProps,"desktop"|"workflow"|"launch"|"editor"|"newChat"> & {
  labels:Record<State,string>; editBrief:()=>void;
  stop:(a:Agent)=>void;
};

export function Home(props:DeskProps){
  const {ko,page,ws,current,data,open,labels,stop,computers,pick,compare,groups,blocked,ordersFirst}=props;
  const t=(en:string,kr:string)=>ko?kr:en;
  const {items,acceptedFiles,inspect}=useWork();
  const [intent,plan]=useState<{root:string;draft:string}>();
  const [focus,select]=useState("");
  const [busy,lock]=useState(false);
  const [more,expand]=useState(false);
  const [details,show]=useState("");
  const [filter,filterBy]=useState<"all"|"active"|"attention"|"review">("all");

  const [hidden,hide]=useState<Overlap[]>([]);
  const {agents,inbox,risks,trees}=data;
  const project=trees.filter(w=>w.repo.path===current.path);
  const paths=new Set(project.map(w=>w.path));
  const allCopies=trees.flatMap(w=>readCopy(ws.ledger,w.repo.path,w.path,w.branch)??(w.folderTeam?[{root:w.repo.path,path:w.path,branch:w.branch,base:"original",start:w.head,time:0,label:"Codex + OpenCode"} as WorkCopy]:[]));
  const copies=allCopies.filter(c=>c.root===current.path);
  const byPath=(path:string)=>allCopies.find(c=>c.path===path);
  const trial=byPath(focus);
  const trialRepo=ws.repos.find(r=>r.path===trial?.root);
  const [query,search]=useState("");
  const local=agents.filter(a=>paths.has(a.path));
  const active=local.filter(a=>["running","question","approval"].includes(a.state) || (a.kind==="terminal" && a.state==="idle"));
  const live=page==="live";
  const history=page==="history";

  useEffect(()=>{expand(false);search("");select("");show("");filterBy("all");},[current.path,page]);
  // Finishing a check clears its next action. A later restore can bring
  // the same two branches back into the scan without undoing a file pick.
  const picks=[...items,...(acceptedFiles ?? [])];
  const signature=JSON.stringify(picks);
  useEffect(()=>{
    let mounted=true;
    async function check(){
      const done:Overlap[]=[];
      for(const risk of risks.slice(0,24)){
        if(!mounted)return;
        if(await resolved(risk,picks,window.ide)) done.push(risk);
      }
      if(mounted)hide(done);
    }
    void check();
    return ()=>{mounted=false;};
  },[risks,signature]);
  const urgent=inbox.filter(a=>a.state!=="review");
  const working=(a:Agent)=>a.state==="running" || (a.kind==="terminal" && a.state==="idle");
  const tasks=agents.filter(a=>a.state!=="closed" && !byPath(a.path)?.undo);
  const all=[...urgent,...tasks.filter(a=>!urgent.includes(a))
    .sort((a,b)=>Number(working(b))-Number(working(a)) || b.time-a.time)];
  const lists={all,active:all.filter(working),attention:urgent,review:all.filter(a=>a.state==="review" && inbox.includes(a))};
  const rows=lists[filter];
  const filters=[
    ["all",t("All","전체")],["attention",t("Needs me","응답 필요")],
    ["active",t("In progress","진행 중")],["review",t("Results","결과 확인")]
  ] as const;
  const session=(a:Agent)=>{
    const Icon=a.kind==="chat"?MessageSquare:TerminalSquare;
    const copy=byPath(a.path);
    const thread=a.kind==="chat" && !ordersFirst?data.threads?.find(th=>th.id===a.id):undefined;
    const tree=trees.find(w=>w.path===a.path);
    const expanded=details===a.key;
    const unread=inbox.includes(a);
    const stopped=thread && thread.messages.at(-1)?.error==="Task stopped by user";
    const status=stopped?t("Stopped","중지됨"):a.state==="review"?(unread?t("Review result","결과 확인"):t("Reviewed","확인 완료")):labels[a.state];
    const engine=copy?.label || ({codex:"Codex",agy:"Antigravity",claude:"Claude Code",opencode:"OpenCode"} as Record<string,string>)[a.engine] || a.engine;
    const openDetail=()=>open(a.path,a);
    const detail=thread?.backend==="team" && thread.busy?teamStep(a.detail,ko):stopped?t("Check changes before continuing","변경을 확인하고 이어서 요청하세요"):["build","plan","yolo"].includes(a.detail)?t("Waiting for response","응답 대기 중"):
      ["command_execution","run_command"].includes(a.detail)?t("Running a command","명령 실행 중"):a.detail;
    const otherRunning=agents.some(other=>other.path===a.path && other.key!==a.key && other.engine!=="shell" && working(other));
    const canStop=working(a) || (a.kind==="terminal" && active.includes(a));
    const review=copy?()=>select(a.path):tree?.repo.isGit?()=>open(a.path,undefined,true):undefined;
    return <div key={a.key} className="task-item">
      <div className="work-session">
        <button className="home-row" aria-expanded={thread?expanded:undefined}
          onClick={()=>thread?show(expanded?"":a.key):openDetail()}>
          <Icon size={17}/><span><strong title={a.title}>{a.title || engine}</strong>
            <small title={a.path}>{engine} · {tree?.repo.name} · {detail || new Date(a.time).toLocaleString()}</small></span>
          <span data-state={a.state}>{status}</span><ChevronRight size={15}/>
        </button>
        {canStop?<button onClick={()=>stop(a)}>{t("Stop","중지")}</button>:
          copy?<button onClick={()=>select(a.path)}>{t("Review","검토·적용")}</button>:null}
        {!thread && urgent.includes(a) && <button onClick={()=>data.acknowledge(a)}>{t("Seen","읽음")}</button>}
      </div>
      {thread && expanded && <TaskResult started={()=>{filterBy("all");expand(true);}} {...{thread,ko,review}} details={openDetail}
        blocked={otherRunning || thread.mode==="yolo" || !!copy?.undo}
        done={()=>{data.acknowledge(a);show("");}}/>}
    </div>;
  };
  const changed=project.filter(w=>!w.isMain && !byPath(w.path)?.undo &&
    (data.scans.some(s=>s.tree.path===w.path && s.files.length) || (byPath(w.path) && !local.some(a=>a.path===w.path))));
  const overlaps=risks.filter(r=>paths.has(r.trees[0].path) && !hidden.includes(r));
  const record=(copy:WorkCopy)=>ws.setLedger(prev=>saveCopy(prev,copy));
  const [remote,setRemote]=useState<boolean>();
  useEffect(()=>setRemote(undefined),[page,current.path]);
  const desktops=props.fleetState.fleet?.machines.filter(m=>paths.has(m.path))??[];
  const running=desktops.filter(m=>m.state==="running").length;
  const grid=live && (props.forceComputers || (remote ?? running>0)) && computers;
  return <>
    <div className={"ah-inner home work-desk"+(grid?" with-grid":"")}>
      <header>
        <h1>{history?t("History","기록"):live?t("Live","라이브"):t("My work","내 작업")}</h1>
        <ProjectPicker {...{ws,ko,busy}} path={current.path}/>
        {page==="work" && props.addFolder && <button onClick={props.addFolder} disabled={ws.openingFolder}>＋ {t("Folder","폴더")}</button>}
        {live && !!active.length && <small>{t("Local sessions","로컬 세션")} · {active.length}</small>}
        {history && <label className="work-search"><Search size={16}/><input type="search" aria-label={t("Search history","기록 검색")} value={query} onChange={e=>search(e.target.value)} placeholder={t("Search history","작업·AI·파일 검색")}/></label>}
        {live && computers && <button onClick={()=>setRemote(!grid)}>{grid?t("This PC","이 PC"):t("Virtual or remote computers","가상 컴퓨터 · 원격 PC")}</button>}
      </header>
      <div hidden={page!=="work"}><Compose key={current.path} {...props} started={()=>{filterBy("all");expand(false);show("");}} plan={draft=>plan({root:current.path,draft})}/></div>
      {history?<Records key={current.path} {...props} copies={copies} query={query} select={select}/>:
        live?<>
          {!grid && <p className="local-note">{t("Live chats and terminals on this PC. Select one to continue.","이 PC에서 실행 중인 AI와 터미널입니다. 선택하면 바로 이어서 작업할 수 있어요.")}</p>}
          {!!active.length && <section className="home-list" aria-label={t("Local sessions","로컬 세션")}>{active.map(session)}</section>}
          {!active.length && !grid && <section className="home-empty"><h2>{t("No local AI running","실행 중인 로컬 AI가 없어요")}</h2>
            <button className="ah-primary" onClick={()=>open(ws.activeWorktreePath || current.path)}>{t("Open chat","채팅 시작하기")}</button></section>}
        </>:<>
          {!!desktops.length && <button className="live-shortcut" onClick={props.toggleLive}>
            <MonitorPlay size={18}/><strong>{t("Live","라이브")}</strong>
            <span>{running?t(running+" of "+desktops.length+" running",desktops.length+"대 중 "+running+"대 실행 중"):t("All stopped or paused","실행 중인 컴퓨터 없음")}</span>
            <small>{desktops.map(m=>m.name).join("  ·  ")}</small><ArrowUpRight size={16}/>
          </button>}
          {overlaps.map(({file,trees:affected})=><div className="ah-row" key={file}>
            <GitCompareArrows size={16}/><strong>{t("Shared file","여러 AI가 수정한 파일")} · {file}</strong>
            <button onClick={()=>pick(affected[0],affected[1].path,file)}>{t("Compare","비교")}</button></div>)}
          {items.filter(i=>paths.has(i.path)).map(i=><div className="ah-row" key={i.path}>
            <strong>{i.recent[0]?.file} · {byPath(i.path)?.label || project.find(w=>w.path===i.path)?.branch}</strong>
            <button onClick={()=>byPath(i.path)?select(i.path):inspect(i.path,"checks")}>{t("Review merge","병합 결과 확인")}</button></div>)}
          <div className="task-filters" aria-label={t("Tasks across folders","모든 폴더의 작업")}>
            {ws.repos.length>1 && <strong>{t("All folders","모든 폴더")}</strong>}
            {filters.map(([key,title])=><button key={key} aria-pressed={filter===key} onClick={()=>{filterBy(key);expand(false);}}>
              {title} <b>{lists[key].length}</b></button>)}
          </div>
          {!rows.length && <p className="task-empty">{all.length?t("No tasks here.","해당하는 작업이 없습니다."):t("Your tasks and results will appear here.","일을 맡기면 여기에 진행 상황과 결과가 표시됩니다.")}</p>}
          {!!rows.length && <>
            <section className="home-list">{(more?rows:rows.slice(0,6)).map(session)}</section>
            {rows.length>6 && <button onClick={()=>expand(!more)}>{more?t("Less","접기"):"+"+(rows.length-6)+t(" more","개 더 보기")}</button>}</>}
          {!!changed.length && <details className="work-copies"><summary>{t("Work copies","작업본")} · {changed.length}</summary>
            {changed.map(w=><div key={w.path} className="ah-row"><strong>{w.branch}</strong>
              <button onClick={()=>byPath(w.path)?select(w.path):open(w.path,undefined,true)}>{t("Review","변경 확인")}</button>
              {!w.folderTeam && <button onClick={()=>pick(w)}>{t("Pick edits","부분 병합")}</button>}</div>)}
            {groups.filter(g=>g.repoPath===current.path && g.members.length>1).map(g=><button key={g.group} onClick={()=>compare(g)}>{g.group} · {t("Compare","비교")}</button>)}
          </details>}
        </>}
      <Delivery {...props} intent={intent?.root===current.path?intent:undefined} consumed={()=>plan(undefined)}/>
    </div>
    {grid && <div className="work-grid">{grid}</div>}
    {trial && trialRepo && <Sheet title={trial.label+" · "+t("Review","변경 검토")} locked={busy} close={()=>{if(!busy)select("");}}>
      {trees.some(w=>w.path===focus && w.folderTeam)?
        <FolderReview key={focus} ko={ko} root={trial.root} tree={trees.find(w=>w.path===focus)!}
          busy={busy} lock={lock} blocked={ordersFirst || blocked || agents.some(a=>a.path===focus && working(a))}
          refresh={()=>{void ws.refreshRepos();data.refresh();}}/>:
      <SafePanel guided repo={trialRepo} trial={trial} ko={ko} busy={busy} lock={lock}
        blocked={ordersFirst || blocked || agents.some(a=>(a.path===focus || a.path===trialRepo.path) && (working(a) || a.state==="approval" || a.state==="question"))}
        checked={check=>record({...trial,check})}
        refresh={async()=>{await ws.refreshRepos();data.refresh();}} open={path=>open(path,undefined,true)}
        close={()=>select("")} visual={()=>{}} record={s=>record({...trial,...s,...(s.undo?{applied:Date.now(),restored:undefined}:{restored:Date.now()})})}/> }
    </Sheet>}
  </>;
}
