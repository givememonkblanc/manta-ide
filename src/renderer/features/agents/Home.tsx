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
  const {ko,page,home,ws,current,data,open,labels,stop,computers,pick,compare,groups,blocked,ordersFirst}=props;
  const t=(en:string,kr:string)=>ko?kr:en;
  const {items,acceptedFiles,inspect}=useWork();
  const [intent,plan]=useState<{root:string;draft:string}>();
  const [focus,select]=useState("");
  const [busy,lock]=useState(false);
  const [more,expand]=useState(false);

  const [hidden,hide]=useState<Overlap[]>([]);
  const {agents,inbox,risks,trees}=data;
  const project=trees.filter(w=>w.repo.path===current.path);
  const paths=new Set(project.map(w=>w.path));
  const copies=project.flatMap(w=>readCopy(ws.ledger,current.path,w.path,w.branch)??[]);
  const byPath=(path:string)=>copies.find(c=>c.path===path);
  const trial=byPath(focus);
  const [query,search]=useState("");
  const local=agents.filter(a=>paths.has(a.path));
  const active=local.filter(a=>["running","question","approval"].includes(a.state) || (a.kind==="terminal" && a.state==="idle"));
  const live=page==="live";
  const history=page==="history";

  useEffect(()=>{expand(false);search("");select("");},[current.path,page]);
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
  const urgent=inbox.filter(a=>paths.has(a.path) && a.state!=="review");
  const rows=[...urgent,...local.filter(a=>!urgent.includes(a) && a.state!=="closed" && !byPath(a.path)?.undo)
    .sort((a,b)=>Number(active.includes(b))-Number(active.includes(a)) || b.time-a.time)];
  const session=(a:Agent)=>{
    const Icon=a.kind==="chat"?MessageSquare:TerminalSquare;
    const copy=byPath(a.path);
    return <div key={a.key} className="work-session">
      <button className="home-row" onClick={()=>open(a.path,a)}>
        <Icon size={17}/><span><strong title={a.title}>{a.title || a.engine}</strong>
          <small title={a.path}>{copy?.label || a.engine} · {live?a.detail:copy?new Date(copy.time).toLocaleString():project.find(w=>w.path===a.path)?.branch}</small></span>
        <span data-state={a.state}>{labels[a.state]}</span><ChevronRight size={15}/>
      </button>
      {live?<button onClick={()=>stop(a)}>{t("Stop","중지")}</button>:
        copy && !active.includes(a)?<button onClick={()=>select(a.path)}>{t("Review","검토·적용")}</button>:null}
      {!live && urgent.includes(a) && <button onClick={()=>data.acknowledge(a)}>{t("Seen","읽음")}</button>}
    </div>;
  };
  const changed=project.filter(w=>!w.isMain && !byPath(w.path)?.undo &&
    (data.scans.some(s=>s.tree.path===w.path && s.files.length) || (byPath(w.path) && !local.some(a=>a.path===w.path))));
  const overlaps=risks.filter(r=>paths.has(r.trees[0].path) && !hidden.includes(r));
  const record=(copy:WorkCopy)=>ws.setLedger(prev=>saveCopy(prev,copy));
  const grid=live && computers;
  const desktops=props.fleetState.fleet?.machines.filter(m=>paths.has(m.path))??[];
  const running=desktops.filter(m=>m.state==="running").length;
  return <>
    <div className={"ah-inner home work-desk"+(grid?" with-grid":"")}>
      {!grid&&<header>
        <h1>{history?t("History","기록"):live?t("Live","라이브"):t("My work","내 작업")}</h1>
        <ProjectPicker {...{ws,ko,busy}} path={current.path}/>
        {live && !!active.length && <small>{t("Local sessions","로컬 세션")} · {active.length}</small>}
        {history && <label className="work-search"><Search size={16}/><input type="search" aria-label={t("Search history","기록 검색")} value={query} onChange={e=>search(e.target.value)} placeholder={t("Search history","작업·AI·파일 검색")}/></label>}
      </header>}
      <div hidden={page!=="work"}><Compose key={current.path} {...props} plan={draft=>plan({root:current.path,draft})}/></div>
      <Delivery {...props} intent={intent?.root===current.path?intent:undefined} consumed={()=>plan(undefined)}/>
      {history?<Records key={current.path} {...props} copies={copies} query={query} select={select}/>:
        live?<>
          {!!active.length && <section className="home-list" aria-label={t("Local sessions","로컬 세션")}>{active.map(session)}</section>}
          {!active.length && !grid && <section className="home-empty"><h2>{t("No local AI running","실행 중인 로컬 AI가 없어요")}</h2>
            <button onClick={home}>{rows.length?t("Review my work","내 작업에서 결과 확인"):t("Start from My work","내 작업에서 시작하기")}</button></section>}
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
          {!!rows.length && <><h3>{t("Recent work","최근 작업")}</h3>
            <section className="home-list">{(more?rows:rows.slice(0,6)).map(session)}</section>
            {rows.length>6 && <button onClick={()=>expand(!more)}>{more?t("Less","접기"):"+"+(rows.length-6)+t(" more","개 더 보기")}</button>}</>}
          {!!changed.length && <details className="work-copies"><summary>{t("Work copies","작업본")} · {changed.length}</summary>
            {changed.map(w=><div key={w.path} className="ah-row"><strong>{w.branch}</strong>
              <button onClick={()=>byPath(w.path)?select(w.path):open(w.path,undefined,true)}>{t("Review","변경 확인")}</button>
              <button onClick={()=>pick(w)}>{t("Pick edits","부분 병합")}</button></div>)}
            {groups.filter(g=>g.repoPath===current.path && g.members.length>1).map(g=><button key={g.group} onClick={()=>compare(g)}>{g.group} · {t("Compare","비교")}</button>)}
          </details>}
        </>}
    </div>
    {grid && <div className="work-grid">{grid}</div>}
    {trial && <Sheet title={trial.label+" · "+t("Review","변경 검토")} locked={busy} close={()=>{if(!busy)select("");}}>
      <SafePanel guided repo={current} trial={trial} ko={ko} busy={busy} lock={lock}
        blocked={ordersFirst || blocked || active.some(a=>a.path===focus || a.path===current.path)}
        checked={check=>record({...trial,check})}
        refresh={async()=>{await ws.refreshRepos();data.refresh();}} open={path=>open(path,undefined,true)}
        close={()=>select("")} visual={()=>{}} record={s=>record({...trial,...s,...(s.undo?{applied:Date.now(),restored:undefined}:{restored:Date.now()})})}/>
    </Sheet>}
  </>;
}
