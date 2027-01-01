import { useEffect, useState } from "react";
import type { ChatBackendId } from "../../../shared/chat";
import { ArrowUpRight, Settings2, GitCompare, Plus, SquarePen, Check, ChevronRight } from "lucide-react";
import { fanoutBranch, uniqueGroupName } from "../../../shared/fanout";
import { runFanout } from "../fanout/runFanout";
import { sharedContext } from "./model";
import { available, saveCopy, type Connection } from "./workPlan";
import { AgentCommands } from "./AgentCommands";
import type { DeskProps } from "./Home";

export function Compose({current,ws,ko,data,env,editBrief,open,ordersFirst,parallel,plan,started}:DeskProps & {started:()=>void;plan:(draft:string)=>void}){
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
  const [direct,setDirect]=useState(false);
  const canCopy=!!(current.isGit && base?.head && base.branch && base.branch!=="HEAD");
  const separate=canCopy && !direct;
  const single=separate && choices.length===1;
  if(single) choices.push({...choices[0],id:choices[0].id+"-2",label:choices[0].label+" 2"});
  const selected=choices.filter((a,i)=>ids?ids.includes(a.id):i===0);
  const teamReady=typeof window!=="undefined" && window.ide?.capabilities?.directAgents && (separate || (!current.isGit && !!window.ide.createFolderTeam)) && choices.some(a=>a.id==="codex") && choices.some(a=>a.id==="opencode");
  const team=!!teamReady && ids?.[0]==="team";
  const folderTeam=team && !current.isGit;
  const sourceRoot=team && separate && !ordersFirst?base?.path:undefined;
  const [records,setRecords]=useState<{root:string;items:{label:string;preview:string;link:string}[]}>();
  const [link,selectTask]=useState("");
  useEffect(()=>{
    selectTask("");setRecords(undefined);
    if(!sourceRoot || !window.ide.teamSources)return;
    let active=true;
    window.ide.teamSources(sourceRoot).then(items=>{
      if(active)setRecords({root:sourceRoot,items});
    }).catch(()=>{}); // Optional CLI. Standalone team tasks still work.
    return ()=>{active=false;};
  },[sourceRoot,base?.head]);
  const items=records && records.root===sourceRoot?records.items:[];
  const task=items.find(item=>item.link===link);
  const request=prompt.trim() || (task?t("Continue the selected task and verify it.", "선택한 업무를 이어서 진행하고 검증해 줘."):"");
  const agents=team?[{id:"team",target:"team",label:"Codex + OpenCode",kind:"chat" as const}]:separate?selected:selected.slice(0,1);
  const occupied=data.agents.some(a=>a.path===base?.path && a.engine!=="shell" &&
    (a.state==="running" || (a.kind==="terminal" && ["approval","question","idle"].includes(a.state))));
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
  if(!base)return null;
  async function start(){
    if(!base || !request || !agents.length || busy)return;
    lock(true);fail("");
    try{
      const api=window.ide;
      if(folderTeam && api.createFolderTeam){
        const tree=await api.createFolderTeam(current.path);
        const copy={root:current.path,path:tree.path,branch:tree.branch,base:"original",start:tree.head,time:Date.now(),label:"Codex + OpenCode"};
        ws.setLedger(prev=>saveCopy(prev,copy));
        const thread=await api.chatCreate(tree.path,"team","build");
        await api.chatSend(thread.id,prompt.trim(),[],sharedContext(ws.ledger,current.path));
        started();write("");assign({});
        return;
      }
      if(!separate){
        if(occupied) return;
        const thread=await api.chatCreate(base.path,agents[0].target as ChatBackendId,"build");
        await api.chatSend(thread.id,prompt.trim(),[],sharedContext(ws.ledger,current.path));
        started();write("");assign({});
        return;
      }
      const latest=(await api.listRepos()).find(r=>r.path===current.path)?.worktrees.find(w=>w.isMain);
      if(latest?.head!==base.head || latest.branch!==base.branch || (await api.gitStatus(base.path)).length)
        throw Error(t("Original changed. Review and commit pending files first.","원본이 변경됐어요. 원본에서 변경 파일을 확인하고 커밋한 뒤 다시 시작하세요."));
      const group=uniqueGroupName("work-"+Date.now().toString(36),await api.listBranches(current.path));
      const results=await runFanout(api,{repoPath:current.path,baseRef:base.head,group,prompt:request,agents,padoSource:task?.link,
        assignments:agents.length>1 || agents[0].id.endsWith("-2")?roles:undefined,brief:sharedContext(ws.ledger,current.path)},
        {onSendError:(agent,e)=>ws.setBannerError(agent.label+" · "+String(e))});
      for(const {agent,worktreePath:path} of results) if(path){
        const copy={root:current.path,path,branch:fanoutBranch(group,agent.id),base:base.branch,start:base.head,time:Date.now(),label:agent.label};
        ws.setLedger(prev=>saveCopy(prev,copy));
      }
      if(results.some(r=>!r.error))started();
      const failed=results.filter(r=>r.error);
      if(failed.length){
        fail(failed.map(r=>r.agent.label+" · "+r.error).join("\n"));
        choose(failed.map(r=>r.agent.id));
      }else{write("");assign({});selectTask("");}
    }catch(e){fail(String(e));}
    finally{try{await ws.refreshRepos();data.refresh();}finally{lock(false);}}
  }
  return <section className="work-compose">
    <div className="compose-title"><SquarePen size={17}/><strong>{t("What should the AI do?","어떤 일을 맡길까요?")}</strong>
      <button onClick={editBrief}><Settings2 size={15}/>{t("Instructions","공통 지침")}{ws.ledger.briefs[current.path]?.enabled?" · ON":""}</button>
    </div>
    {items.length>0 && <div className="team-source">
      <label>{t("Continue from CLI","CLI 업무 이어가기")}
        <select disabled={busy} value={task?.link??""} onChange={e=>selectTask(e.target.value)}>
          <option value="">{t("New task","새 업무")}</option>
          {items.map(item=><option key={item.link} value={item.link}>{item.label}</option>)}
        </select>
      </label>
      {task && <small>{task.preview && <span>{task.preview}</span>}
        {t("Shares this task and its notes with the team. Saves verification to Pado. You review before applying.",
          "선택한 업무와 관련 기록을 AI 팀에 전달하고 검증 결과를 Pado에 저장합니다. 변경은 검토 후 반영하세요.")}</small>}
    </div>}
    <textarea rows={3} disabled={busy} aria-label={t("Task","맡길 작업")} value={prompt} placeholder={task?t("Additional instructions (optional)", "추가 요청이 있다면 적어 주세요."):t("Describe the result you want…","예) 로그인 오류를 고치고, 테스트 결과와 달라진 점을 알려 줘.")} onChange={e=>write(e.target.value)}/>
    <div className="work-actions">
      {teamReady && <button disabled={busy} aria-pressed={!!team} onClick={()=>choose(team?undefined:["team"])}>
        {team && <Check size={14}/>}{t("Auto team","자동 협업")}</button>}
      {choices.map(a=><button key={a.id} disabled={busy} aria-pressed={agents.includes(a)} onClick={()=>choose(team || !separate?[a.id]:agents.includes(a)?
        agents.filter(x=>x!==a).map(x=>x.id):[...agents.map(x=>x.id),a.id])}>{agents.includes(a)&&<Check size={14}/>}{single && a===choices[1] && !agents.includes(a)?t("+ Split roles","+ 역할 나누기"):a.label}</button>)}
      {!loading&&<button className="connect-agent" onClick={env}><Plus size={15}/>{t("Connect AI","AI 연결")}</button>}
      <small>{loading?t("Checking AI…","AI 확인 중…"):!agents.length && (choices.length?t("Select an AI","AI를 선택하세요"):t("Connect an agent to run this task.","작업을 시작하려면 AI를 연결하세요."))}</small>
    </div>
    {separate && (agents.length>1 || agents[0]?.id.endsWith("-2")) && agents.map(a=><label key={a.id}>{a.label}<input disabled={busy} value={roles[a.id]??""}
      placeholder={t("Role (optional). Blank sends the shared task.","역할을 적어 주세요. 비워 두면 공통 요청만 전달합니다.")} onChange={e=>assign({...roles,[a.id]:e.target.value})}/></label>)}
    <footer>
      {canCopy && <select aria-label={t("Work location","작업 위치")} disabled={busy} value={separate?"copy":"direct"}
        onChange={e=>{setDirect(e.target.value==="direct");choose(undefined);assign({});}}>
        <option value="copy">{t("Separate copies","작업본에서")}</option>
        <option value="direct">{t("In place","원본에서")}</option>
      </select>}
      <small>{folderTeam?t("Codex + OpenCode · Code and configuration only. Review before applying. Use trusted folders.","Codex + OpenCode · 코드와 설정만 복사합니다. 데이터셋은 제외하고 검토 후 반영합니다. 신뢰하는 폴더에서만 실행하세요."):team?t("Codex + OpenCode · One copy, project tests and up to 2 fixes. Use trusted projects only.","Codex + OpenCode가 작업본 하나에서 분담하고 테스트 후 최대 2회 수정합니다. 신뢰하는 프로젝트에서만 실행하세요."):separate?t("Review changes before applying.","작업본에서 진행하고 검토 후 반영합니다."):
        occupied?t("Working in this folder. Follow up below when the agent replies.","이 폴더에서 작업 중입니다. 답변이 오면 아래에서 추가 요청을 보내세요."):
        t("This agent may edit files in this folder.","선택한 AI가 이 폴더의 파일을 직접 수정할 수 있어요.")}</small>
      <button className="ah-primary" disabled={!request || !agents.length || busy || (!separate && !folderTeam && occupied)} onClick={()=>void start()}>
        {busy && folderTeam?t("Copying…","작업본 준비 중…"):busy?t("Starting…","준비 중…"):team?t("Start team","함께 맡기기"):agents.length>1?agents.length+t(" AIs · Start","개 AI로 시작"):t("Assign task","맡기기")}<ArrowUpRight size={15}/></button></footer>
    {current.isGit && !!base.dirtyCount && <button className="original-changes" onClick={()=>open(base.path,undefined,true)}>
      <GitCompare size={16}/>{t("Review original changes","원본 변경 확인")} ({base.dirtyCount})<ChevronRight size={15}/></button>}
    {current.isGit && prompt.trim() && typeof window !== "undefined" && window.ide?.deliveryPlan &&
      <details><summary>{t("More options","추가 옵션")}</summary>
        <button disabled={busy} onClick={()=>plan(prompt.trim())}>{t("Use as release brief","출시 명세로 이어가기")}</button>
      </details>}
    {typeof window!=="undefined" && window.ide?.padoCommands &&
      <AgentCommands key={current.path} ko={ko} cwd={current.isGit?base?.path:undefined}
        occupied={busy || occupied} refresh={()=>{void ws.refreshRepos();data.refresh();}}/>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
