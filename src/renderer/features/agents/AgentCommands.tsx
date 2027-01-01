import { useEffect, useState } from "react";
import type { PadoWorker, PadoJob } from "../../../shared/api";

type Props={ko:boolean;cwd?:string;occupied:boolean;refresh:()=>void};

export function AgentCommands({ko,cwd,occupied,refresh}:Props){
  const t=(en:string,kr:string)=>ko?kr:en;
  const [open,setOpen]=useState(false);
  const [tools,setTools]=useState<PadoWorker[]>([]);
  const [agent,setAgent]=useState("");
  const [query,setQuery]=useState("");
  const [help,setHelp]=useState<{matches:string[];source:string}>();
  const [jobs,setJobs]=useState<PadoJob[]>([]);
  const [jobId,setJobId]=useState("");
  const [input,setInput]=useState("");
  const [write,setWrite]=useState(false);
  const [pending,setPending]=useState("");
  const [answer,setAnswer]=useState("");
  const [error,setError]=useState("");
  const [revision,reload]=useState(0);
  const api=window.ide;
  const tool=tools.find(item=>item.engine===agent);
  const job=jobs.find(item=>item.id===jobId);
  const running=pending || (job?.running?jobId:"");
  const switching=job && job.engine!==agent;
  const blocked=!!pending || occupied || jobs.some(j=>j.running) || (!!jobId&&!job);
  useEffect(()=>{
    if(!open)return;
    let active=true;
    api.padoCommands?.().then(data=>{
      if(active && Array.isArray(data))setTools([...data].sort((a,b)=>Number(b.installed)-Number(a.installed)));
    }).catch(e=>{if(active)setError(String(e));});
    if(cwd && api.padoForeground){
      api.padoForeground(cwd,"list").then(data=>{
        if(active && Array.isArray(data))setJobs(data);
      }).catch(e=>{if(active)setError(String(e));});
    }
    return ()=>{active=false;};
  },[api,cwd,open,revision]);
  useEffect(()=>{
    if(!open || !agent)return;
    let active=true;
    setHelp(undefined);
    api.padoCommands?.(agent).then(data=>{
      if(active && !Array.isArray(data))setHelp(data);
    }).catch(()=>{if(active)setHelp({matches:[],source:"error"});});
    return ()=>{active=false;};
  },[agent,api,open,revision]);
  useEffect(()=>{
    if(!open || !jobs.some(j=>j.running))return;
    const timer=setTimeout(()=>reload(n=>n+1),3500);
    return ()=>clearTimeout(timer);
  },[open,jobs]);
  const matches=help?.matches.filter(text=>text.toLowerCase().includes(query.trim().toLowerCase()));
  async function run(review=false){
    if(!cwd || !api.padoForeground || !tool?.installed || blocked)return;
    const id=jobId || "job-"+crypto.randomUUID().slice(0,12);
    const action=review?"verify":!job?"start":switching?"switch":"resume";
    setPending(id); setError(""); setAnswer("");
    try{
      const result=await api.padoForeground(cwd,action,id,agent,write&&!review?"write":"read",
        input.trim() || t("Continue the original task.","원래 업무를 이어서 진행해 주세요."));
      setJobId(id);setAnswer(String(result));if(!review)setInput("");
    }catch(e){setError(String(e));}
    finally{setPending("");setWrite(false);reload(n=>n+1);refresh();}
  }
  return <details className="team-source agent-commands" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{t("Pado · Commands and handoff","Pado · AI 명령어 찾기와 업무 인계")}</summary>
    <div className="pado-box">
      {cwd && api.padoForeground && <div className="pado-row">
        <select aria-label={t("Pado task","Pado 업무")} disabled={!!pending} value={jobId} onChange={e=>{
          const id=e.target.value;setJobId(id);setAnswer("");setError("");setWrite(false);setInput("");
          setAgent(jobs.find(j=>j.id===id)?.engine??""); setQuery("");
        }}>
          <option value="">{t("New Pado task","새 Pado 업무")}</option>
          {jobs.map(j=><option key={j.id} value={j.id}>{j.running?"● ":j.completed?"✓ ":"○ "}{j.engine} · {j.goal || j.id} ({j.id})</option>)}
        </select>
        <button type="button" disabled={!!pending} onClick={()=>{setError("");reload(n=>n+1);}}>{t("Refresh","새로고침")}</button>
      </div>}
      <div className="pado-row">
        <select value={agent} aria-label={t("Pado agent","Pado AI 선택")} disabled={!!pending} onChange={e=>{
          setAgent(e.target.value);setQuery("");setError("");setAnswer("");setWrite(false);
        }}>
          <option value="">{t("Select AI","AI 선택")} · {tools.filter(x=>x.installed).length}/{tools.length}</option>
          {tools.map(a=><option key={a.engine} value={a.engine}>{a.label || a.engine}{a.installed?"":t(" · Setup needed"," · 연결 필요")}</option>)}
        </select>
        <input type="search" aria-label={t("Search commands","명령어 검색")} placeholder={t("Find a command","명령어 검색")} value={query} onChange={e=>setQuery(e.target.value)}/>
      </div>
      {tool && <div className="agent-help">
        <small>{!help?t("Loading…","불러오는 중…"):help.source==="error"?t("Help unavailable","도움말을 가져오지 못했습니다"):
          (help.source==="reference"?t("Reference","기본 명령"):t("Local help","설치된 버전의 도움말"))+" · "+matches?.length}</small>
        {matches?.slice(0,query?undefined:3).map((text,i)=><p key={i}>{text}</p>)}
        {!query && (matches?.length??0)>3 && <details><summary>{t("More commands","명령어 더 보기")}</summary>
          {matches?.slice(3).map((text,i)=><p key={i}>{text}</p>)}</details>}
      </div>}
      {tool && !tool.installed && <small>{tool.engine==="raycast"?t("Connect the Raycast extension with PADO_RAYCAST_DEEPLINK.","Raycast 확장 명령의 주소를 PADO_RAYCAST_DEEPLINK에 지정하세요."):
        t("Install and sign in to the CLI. Add it to PATH or specify the executable with ","해당 CLI 설치·로그인 후 PATH에 추가하거나 실행 파일 경로를 다음 환경 변수로 지정하세요. ")+tool.pathVariable}</small>}
      {!cwd && <small>{t("Open a Git worktree to run Pado tasks.","Git 작업 폴더를 열면 Pado 업무를 실행할 수 있습니다.")}</small>}
      {tool?.installed && cwd && api.padoForeground && !running && <>
        <small>{switching?job.engine+" → "+agent+" · "+t("Shares the goal and recent work with the new AI.","새 AI에 원래 목표와 최근 작업 기록을 전달합니다."):
          t("Uses the CLI’s current account and billing settings.","해당 도구의 현재 로그인과 과금 설정을 사용합니다.")}</small>
        {tool.transport==="argv" && <small>{t("Prompt may be visible in process arguments.","실행 인수에 요청 내용이 표시될 수 있습니다.")}</small>}
        <textarea rows={2} aria-label={t("Pado request","Pado 요청")} placeholder={job?t("Follow-up (optional)","추가 요청 (선택)"):t("One goal for this AI","이 AI에 맡길 목표 하나")} value={input} onChange={e=>setInput(e.target.value)}/>
        {tool.canWrite?<label className="pado-access"><input type="checkbox" checked={write} onChange={e=>setWrite(e.target.checked)}/>
          {t("Allow direct edits in ","원본 폴더에서 수정 허용 · ")}{cwd}{tool.requiresWrite?t(" (required)"," (필수)"):""}</label>
          :<small>{t("Text only. No file access.","텍스트 전용 · 파일 접근 없음")}</small>}
        <div className="pado-row">
          <button type="button" disabled={blocked || (!job&&!input.trim()) || (tool.requiresWrite&&!write)} onClick={()=>void run()}>
            {switching?t("Hand off","업무 인계"):job?t("Continue","이어서 실행"):t("Start Pado task","Pado 업무 시작")}</button>
          {switching && tool.verify && <button type="button" disabled={blocked} onClick={()=>void run(true)}>{t("Independent review","독립 검증")}</button>}
          {blocked && <small>{t("Check running tasks and refresh.","진행 중인 업무를 확인하고 새로고침하세요.")}</small>}
        </div>
      </>}
      {running && cwd && <div className="pado-row" role="status">{agent} · {t("Running","실행 중")} · {running}
        <button type="button" onClick={()=>api.padoForeground?.(cwd,"stop",running).then(()=>reload(n=>n+1)).catch(e=>setError(String(e)))}>{t("Stop","중단")}</button>
      </div>}
      {answer && <pre className="pado-answer">{answer}</pre>}
      {error && <small role="alert">{error}</small>}
    </div>
  </details>;
}
