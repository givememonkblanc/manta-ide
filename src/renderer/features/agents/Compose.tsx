import { useEffect, useState } from "react";
import { ArrowUpRight, GitBranch, Settings2, GitCompare, Plus, SquarePen, Check, ChevronRight } from "lucide-react";
import { fanoutBranch, uniqueGroupName } from "../../../shared/fanout";
import { runFanout } from "../fanout/runFanout";
import { sharedContext } from "./model";
import { available, saveCopy, type Connection } from "./workPlan";
import type { DeskProps } from "./Home";

export function Compose({current,ws,ko,data,env,editBrief,open,ordersFirst,parallel,plan}:DeskProps & {plan:(draft:string)=>void}){
  const t=(en:string,kr:string)=>ko?kr:en;
  const [prompt,write]=useState("");
  const [info,connect]=useState<Connection>();
  const [loading,load]=useState(true);
  const [ids,choose]=useState<string[]>();
  const [roles,assign]=useState<Record<string,string>>({});
  const [busy,lock]=useState(false);
  const [error,fail]=useState("");
  const base=current.worktrees.find(w=>w.isMain);
  const choices=available(info);
  const single=choices.length===1;
  if(single) choices.push({...choices[0],id:choices[0].id+"-2",label:choices[0].label+" 2"});
  const agents=choices.filter((a,i)=>ids?ids.includes(a.id):i===0);
  useEffect(()=>{
    let mounted=true;
    async function detect(){
      try{const next=await window.ide.checkModelConnection?.();if(mounted)connect(next);}
      catch{if(mounted)connect(undefined);}
      finally{if(mounted)load(false);}
    }
    void detect();
    window.addEventListener("focus",detect);
    return ()=>{mounted=false;window.removeEventListener("focus",detect);};
  },[]);
  if(ordersFirst) return <button className="ah-primary" onClick={parallel}>{t("New order","새 주문")}</button>;
  if(!current.isGit || !base?.head || !base.branch || base.branch==="HEAD")
    return <section className="work-compose"><p>{t("Create a Git branch with a first commit to work on copies.","작업본을 만들려면 Git 브랜치와 첫 커밋이 필요해요.")}</p>
      <button onClick={()=>open(current.path,undefined,true)}>{t("Open project","프로젝트 열기")}</button></section>;
  async function start(){
    if(!base || !prompt.trim() || !agents.length || busy)return;
    lock(true);fail("");
    try{
      const api=window.ide;
      const latest=(await api.listRepos()).find(r=>r.path===current.path)?.worktrees.find(w=>w.isMain);
      if(latest?.head!==base.head || latest.branch!==base.branch || (await api.gitStatus(base.path)).length)
        throw Error(t("Original changed. Review and commit pending files first.","원본이 변경됐어요. 원본에서 변경 파일을 확인하고 커밋한 뒤 다시 시작하세요."));
      const group=uniqueGroupName("work-"+Date.now().toString(36),await api.listBranches(current.path));
      const results=await runFanout(api,{repoPath:current.path,baseRef:base.head,group,prompt:prompt.trim(),agents,
        assignments:agents.length>1 || agents[0].id.endsWith("-2")?roles:undefined,brief:sharedContext(ws.ledger,current.path)},
        {onSendError:(agent,e)=>ws.setBannerError(agent.label+" · "+String(e))});
      for(const {agent,worktreePath:path} of results) if(path){
        const copy={root:current.path,path,branch:fanoutBranch(group,agent.id),base:base.branch,start:base.head,time:Date.now(),label:agent.label};
        ws.setLedger(prev=>saveCopy(prev,copy));
      }
      const failed=results.filter(r=>r.error);
      if(failed.length){
        fail(failed.map(r=>r.agent.label+" · "+r.error).join("\n"));
        choose(failed.map(r=>r.agent.id));
      }else{write("");assign({});}
    }catch(e){fail(String(e));}
    finally{try{await ws.refreshRepos();data.refresh();}finally{lock(false);}}
  }
  return <section className="work-compose">
    <div className="compose-title"><SquarePen size={17}/><strong>{t("New task","새 작업")}</strong>
      <button onClick={editBrief}><Settings2 size={15}/>{t("Instructions","프로젝트 지침")}{ws.ledger.briefs[current.path]?.enabled?" · ON":""}</button>
    </div>
    <textarea rows={3} disabled={busy} aria-label={t("Task","맡길 작업")} value={prompt} placeholder={t("Describe what you want the agents to change…","무엇을 만들어 볼까요?")} onChange={e=>write(e.target.value)}/>
    <div className="work-actions">
      {choices.map(a=><button key={a.id} disabled={busy} aria-pressed={agents.includes(a)} onClick={()=>choose(agents.includes(a)?
        agents.filter(x=>x!==a).map(x=>x.id):[...agents.map(x=>x.id),a.id])}>{agents.includes(a)&&<Check size={14}/>}{single && a===choices[1] && !agents.includes(a)?t("+ Split roles","+ 역할 나누기"):a.label}</button>)}
      {!loading&&<button className="connect-agent" onClick={env}><Plus size={15}/>{t("Connect AI","AI 연결")}</button>}
      <small>{loading?t("Checking AI…","AI 확인 중…"):!agents.length && (choices.length?t("Select an AI","AI를 선택하세요"):t("Connect an agent to run this task.","작업을 시작하려면 AI를 연결하세요."))}</small>
    </div>
    {(agents.length>1 || agents[0]?.id.endsWith("-2")) && agents.map(a=><label key={a.id}>{a.label}<input disabled={busy} value={roles[a.id]??""}
      placeholder={t("Role (optional). Blank sends the shared task.","역할을 적어 주세요. 비워 두면 공통 요청만 전달합니다.")} onChange={e=>assign({...roles,[a.id]:e.target.value})}/></label>)}
    <footer><span title={base.branch}><GitBranch size={14}/>{base.branch}</span>
      <small>{t("Each AI edits its own copy. Review before applying.","AI마다 별도 Git 작업본에서 수정하고 검토 후 원본에 반영해요.")}</small>
      {prompt.trim() && typeof window !== "undefined" && window.ide?.deliveryPlan && <button disabled={busy} onClick={()=>plan(prompt.trim())}>
        {t("Use as release brief","출시 명세로 이어가기")}</button>}
      <button className="ah-primary" disabled={!prompt.trim() || !agents.length || busy} onClick={()=>void start()}>
        {busy?t("Starting…","준비 중…"):agents.length>1?agents.length+t(" AIs · Start","개 AI로 시작"):t("Start","작업 시작")}<ArrowUpRight size={15}/></button></footer>
    {!!base.dirtyCount && <button className="original-changes" onClick={()=>open(base.path,undefined,true)}>
      <GitCompare size={16}/>{t("Review original changes","원본 변경 확인")} ({base.dirtyCount})<ChevronRight size={15}/></button>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
