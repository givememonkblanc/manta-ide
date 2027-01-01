import { useEffect, useRef, useState } from "react";
import { FileCode2, Laptop, Server, Monitor, Cpu, Wifi, WifiOff, Network, Columns3, GitPullRequest, CirclePause, Info, ArrowUpRight, Copy, EyeOff, GripVertical, Maximize2, Minimize2, MonitorPlay, MousePointer2, Pause, Play, Plus, RefreshCw, Square, Trash2 } from "lucide-react";
import type { useWorkspaceState } from "../../hooks/useWorkspaceState";
import { ProjectPicker } from "../agents/ProjectPicker";
import { sharedContext } from "../agents/model";
import { Sheet } from "../desk/DeskRail";
import { arrange, apps, gridColumns, defaultView, rpc, type AppId, type Machine, type View } from "./model";
import { ContinueWork, useWork } from "../studio/Work";
import { nextDesktop } from "../../../shared/handoff";
import { DesktopReview } from "./Review";
import { Hosts, hostName } from "./Hosts";
import { Screen } from "./Screen";
import "../../styles/computers.css";

export type DesktopRequest={op:"create";path:string}|{op:"review";id:string;path:string;file?:string};
import type { FleetState } from "./useFleet";
type Props={fleetState:FleetState;root?:string;request?:DesktopRequest;consumed:()=>void;ws:ReturnType<typeof useWorkspaceState>; space:string; ko:boolean; editor:()=>void};
type Dialog={op:"create"}|{op:"stop"|"clone"|"remove";m:Machine}|{op:"review";m:Machine;file?:string;visited?:string[]};

export function Computers({fleetState,root,request,consumed,ws,space,ko,editor}:Props){
  const {basic}=useWork();
  const t=(en:string,kr:string)=>ko?kr:en;
  const names={codex:"Codex",claude:"Claude Code",opencode:"OpenCode",shell:t("Terminal","터미널"),editor:t("Text editor","편집기"),browser:"Firefox"};
  const {fleet,connection,hosts,refresh:load}=fleetState;
  const [manage,setManage]=useState(false);
  const [target,setTarget]=useState("");
  const [approved,approve]=useState(false);
  const selected=hosts.find(h=>h.key===target);
  const machineLabel=(m:Machine)=>{
    const h=hosts.find(host=>host.key===m.host);
    return h?.key?m.name+" · "+h.name:m.name;
  };
  const unavailable=hosts.filter(h=>h.enabled && h.error).length;
  const [confirmRestart,askRestart]=useState(false);
  const [attempted,markAttempt]=useState(false);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState("");
  const [control,take]=useState("");
  const [focus,zoom]=useState("");
  const [dialog,show]=useState<Dialog>();
  const [name,rename]=useState("");
  const [path,choose]=useState(ws.activeWorktreePath??"");
  const [agent,setAgent]=useState<AppId>("codex");
  const [task,setTask]=useState("");
  const [brief,share]=useState(false);
  const [online,connect]=useState(false);
  const [cpu,cores]=useState(1);
  const [memory,ram]=useState(2048);
  const [paste,type]=useState("");
  const drag=useRef("");
  const view=ws.ledger.desktops?.[space]??defaultView;
  const layout=(patch:Partial<View>)=>ws.setLedger(l=>({...l,desktops:{...l.desktops,[space]:{...view,...patch}}}));
  const trees=ws.repos.filter(r=>r.isGit && (!root || root===r.path)).flatMap(r=>r.worktrees.map(w=>({...w,root:r.path,repo:r.name})));
  const project=trees.find(w=>w.path===path);
  const context=sharedContext(ws.ledger,project?.root);
  const ai=agent==="codex"||agent==="claude"||agent==="opencode";
  const machines=(fleet?.machines??[]).filter(m=>(!root && space==="all") || trees.some(w=>w.path===m.path));
  const shown=arrange(machines,view);
  const single=shown.find(m=>m.id===focus);
  const cards=single?[single]:shown;
  const hidden=machines.filter(m=>view.hidden.includes(m.id));
  const area=useRef<HTMLElement>(null);
  const [width,resize]=useState(0);
  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>resize(entry.contentRect.width));
    if(area.current)observer.observe(area.current);
    return ()=>observer.disconnect();
  },[]);
  const cols=gridColumns(cards.length,width,view.columns);
  const split=cols===2 && cards.length===2;
  // Avoid tall letterboxes when a wide window contains just one row.
  const cellWidth=split?width*Math.max(view.split,100-view.split)/100:width/cols;
  const deckHeight=width && cols>1 && cards.length===cols
    ? Math.ceil(cellWidth*700/1120)+(control?286:230) : undefined;
  useEffect(()=>{
    take(id=>machines.some(m=>m.id===id&&m.state==="running")?id:"");
    zoom(id=>machines.some(m=>m.id===id)?id:"");
    if(hosts[0].fleet){askRestart(false);markAttempt(false);}
  },[fleet,root]);
  useEffect(()=>{choose(ws.activeWorktreePath??"");},[root,ws.activeWorktreePath]);
  useEffect(()=>type(""),[control]);
  const act=async(op:string,args:Record<string,unknown>={})=>{
    if(busy)return;
    setBusy(op);setError("");
    if(op==="startDocker" || op==="restartDocker"){askRestart(false);markAttempt(true);}
    try{
      if(op!=="list"){
        await rpc(op,args);
        show(undefined);
        if(op==="input"){type("");return;}
        if(op==="create"||op==="clone"){zoom("");setTask("");share(false);connect(false);}
      }
      void load();
    }catch(e){setError(String(e));void load();}finally{setBusy("");}
  };
  const open=(next:Dialog,host?:string)=>{
    if(next.op==="create"){setTarget(host??hosts.find(h=>h.fleet?.ready)?.key??"");approve(false);}
    take("");setError("");
    rename(next.op==="clone"?next.m.name.slice(0,30)+t(" copy"," 사본"):"");
    show(next);
  };
  const [pending,setPending]=useState<DesktopRequest>();
  useEffect(()=>{
    if(request){setPending(request);consumed();}
  },[request]);
  useEffect(()=>{
    if (!pending || !fleet || busy || manage || dialog) return;
    if (pending.op==="create") {
      if (!fleet.ready) return;
      choose(pending.path);
      open({op:"create"});
    } else {
      const m=machines.find(v=>v.id===pending.id && v.path===pending.path);
      if(!m && hosts.some(h=>h.enabled&&!h.error&&!h.fleet))return;
      if (m?.state==="running") open({op:"review",m,file:pending.file});
      else setError(t("Start the original computer to resume review.","검토를 계속하려면 원래 컴퓨터를 시작하세요."));
    }
    setPending(undefined);
  },[pending,fleet,busy,manage,dialog]);
  const visited=dialog?.op==="review"?[...(dialog.visited ?? []),dialog.m.id]:[];
  const peer=dialog?.op==="review"?nextDesktop(shown,dialog.m.path,visited):undefined;
  const create=t("New computer","컴퓨터 만들기");
  const status:Record<string,string>={running:t("Live","실행 중"),paused:t("Paused","일시정지"),created:t("Ready","준비됨"),exited:t("Stopped","종료됨")};
  const actions={create,stop:t("Shut down","종료"),remove:t("Delete computer","컴퓨터 삭제"),clone:t("Duplicate","복제")};
  const starting=busy==="startDocker"||busy==="restartDocker";
  const waiting=starting?t("Starting Docker Desktop…","Docker Desktop을 시작하고 있어요…"):busy==="prepare"?t("Building Linux image. The first download may take several minutes…","Linux 이미지를 준비합니다. 첫 다운로드에 몇 분 걸릴 수 있습니다…"):t("Working…","처리 중…");
  const suggestedName=names[agent]+" "+(machines.filter(m=>m.agent===agent).length+1);
  const appOptions=apps.map(a=><option key={a} value={a}>{names[a]}</option>);
  const button=<button className="mc-primary" disabled={!!busy} onClick={()=>open({op:"create"})}><Plus size={15}/>{create}</button>;
  return <main ref={area} className="mc">
    <header>
      <h1>{basic?t("Live","라이브"):t("Live view","라이브 뷰")}</h1>
      {basic&&root&&<ProjectPicker {...{ws,ko}} busy={!!busy} path={root}/>}
      {fleet && <span className="mc-count" data-running={machines.some(m=>m.state==="running")} role="status">{t("Running","실행 중")} {machines.filter(m=>m.state==="running").length} / {machines.length}</span>}
      <ContinueWork ko={ko} repos={ws.repos} active={ws.activeWorktreePath} disabled={!!busy}/>
      <div className="mc-space"/>
      {single?<button onClick={()=>{zoom("");take("");}}><Minimize2 size={14}/>{t("View all","분할 보기")}</button>:<>
        {split&&<input type="range" aria-label={t("Split ratio","분할 비율")} min="32" max="68" value={view.split} onChange={e=>layout({split:Number(e.target.value)})}/>}
        {shown.length>1&&<label className="mc-cols"><Columns3 size={14}/><select aria-label={t("Columns","열 수")} value={view.columns} onChange={e=>layout({columns:Number(e.target.value)})}>
          <option value="0">{t("Auto grid","자동 분할")}</option>
          {[1,2,3,4].map(n=><option key={n} value={n}>{n}{t(" columns","열")}</option>)}
        </select></label>}
      </>}
      {!!hidden.length&&<select value="" onChange={e=>{layout({hidden:view.hidden.filter(id=>id!==e.target.value)});zoom("");}}>
        <option value="" disabled>{t("Hidden","숨김")} ({hidden.length})</option>{hidden.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select>}
      <button aria-label={t("Refresh","새로고침")} title={t("Refresh","새로고침")} disabled={!!busy} onClick={()=>act("list")}><RefreshCw size={15}/></button>
      {!basic && <button onClick={editor}>{t("Open IDE","IDE 열기")}<ArrowUpRight size={14}/></button>}
      <button disabled={!!busy} onClick={()=>{take("");setManage(true);}}>
        <Network size={15}/>{hosts.length===1?t("Connect PC or server","PC·서버 연결"):t("Connections","연결 관리")}
        {hosts.length>1&&!unavailable&&<span className="mc-total">{hosts.filter(h=>h.fleet).length}/{hosts.length}</span>}
        {!!unavailable&&hosts.length>1&&<b className="mc-warning">{t("Offline ","연결 실패 ")+unavailable}</b>}
      </button>
      {fleet?.ready && !!machines.length && button}
    </header>
    {!dialog && !starting && (error||(!fleet&&connection)) && (fleet ? <p role="alert">{error||connection}</p> :
      <details><summary>{t("Docker connection details","Docker 연결 정보")}</summary><pre>{error||connection}</pre></details>)}
    {!dialog && busy && !starting && busy!=="input" && <span role="status">{waiting}</span>}
    {hosts[0].fleet&&!hosts[0].fleet.ready&&<div className="mc-row"><button className="mc-primary" disabled={!!busy} onClick={()=>act("prepare")}>{t("Prepare Linux image","Linux 이미지 준비")}</button>
      {t("Downloads the desktop and three AI CLIs using Docker.","Docker로 데스크톱과 AI 도구 3종을 다운로드합니다.")}</div>}
    {!fleet?.ready && hosts.some(h=>h.key&&h.fleet&&!h.fleet.ready)&&<div className="mc-row">
      <button className="mc-primary" onClick={()=>setManage(true)}>{t("Prepare a remote desktop","연결한 컴퓨터에서 이미지 준비")}</button>
    </div>}
    {!cards.length?<div className="mc-empty">
      <div className="mc-emblem"><MonitorPlay size={28}/></div>
      <h2>{starting?waiting:!fleet?(connection?t("Docker is offline","Docker에 연결할 수 없어요"):t("Connecting to Docker…","Docker 연결 중…")):
        hidden.length?t("All screens hidden","모든 화면이 숨겨졌습니다"):t("Start a workspace for your AI","AI가 작업할 컴퓨터를 선택하세요")}</h2>
      {starting?<p role="status">{t("Waiting for the Linux engine. This can take up to 90 seconds.","Linux 엔진에 연결되면 화면이 자동으로 열려요. 최대 90초가 걸릴 수 있어요.")}</p>:connection && !fleet ? <>
        <p>{attempted?t("Check the Docker Desktop alert. If Windows reports insufficient resources, free up memory and retry.","Docker Desktop의 오류 창을 확인하세요. 리소스가 부족하면 사용하지 않는 앱을 닫고 다시 시작하세요."):t("Start Docker Desktop in Linux mode. Local sessions still work.","Docker Desktop을 Linux 모드로 시작하면 자동으로 다시 연결해요. 로컬 AI는 계속 쓸 수 있어요.")}</p>
        {/ERROR_NO_SYSTEM_RESOURCES|시스템 리소스/i.test(connection+error) && <p>{t("Free up memory before retrying.","WSL을 시작할 메모리가 부족해요. 사용하지 않는 앱을 닫고 다시 시도하세요.")}</p>}
        {!busy && <div className="mc-row">
          <button className="mc-primary" onClick={()=>void act("startDocker")}>{t("Start Docker Desktop","Docker Desktop 시작")}</button>
          {(attempted || /unable to start|not running/i.test(connection)) && <button onClick={()=>askRestart(true)}>{t("Restart Docker…","Docker 재시작…")}</button>}
        </div>}
        {confirmRestart && <div><p>{t("Restarting Docker Desktop interrupts other containers. Save your work first.","Docker Desktop을 재시작하면 다른 컨테이너도 중단될 수 있어요. 작업을 먼저 저장하세요.")}</p>
          <button onClick={()=>askRestart(false)}>{t("Cancel","취소")}</button>
          <button onClick={()=>void act("restartDocker")}>{t("Restart Docker","Docker 재시작")}</button></div>}
      </> : fleet && <p>{t("Work on a separate copy of the last commit. Review individual edits here before merging.","마지막 커밋에서 작업을 시작하고, 이 화면에서 원하는 변경만 골라 병합하세요.")}</p>}
      {!hidden.length&&fleet?.ready&&<div className="mc-row">{button}<button onClick={()=>setManage(true)}><Network size={15}/>{t("Connect PC or server","PC·서버 연결")}</button></div>}
      {!!hidden.length&&<button onClick={()=>layout({hidden:[]})}>{t("Show all","모두 표시")}</button>}
    </div>:<>
      <div className="mc-grid" style={{maxHeight:deckHeight,gridTemplateColumns:split?view.split+"fr "+(100-view.split)+"fr":"repeat("+cols+", minmax(340px, 1fr))",gridTemplateRows:"repeat("+Math.ceil(cards.length/cols)+", minmax(339px, 1fr))"}}>
        {cards.map(m=>{
          const {id,state}=m;
          const host=hosts.find(h=>h.key===m.host);
          const Device=host?.kind==="server"?Server:host?.kind==="pc"?Laptop:Monitor;
          const running=state==="running",paused=state==="paused",active=control===id&&running;
          const enlarge=()=>{take("");zoom(single?"":id);};
          return <article key={id} data-active={active} onDragOver={e=>e.preventDefault()} onDrop={e=>{
            e.preventDefault();
            const src=drag.current;
            if(!src||src===id)return;
            const order=shown.map(x=>x.id);
            const dest=order.indexOf(id);
            if(!order.includes(src))return;
            order.splice(order.indexOf(src),1);order.splice(dest,0,src);layout({order});
          }}>
            <div className="mc-row mc-heading">
              <span draggable onDragStart={e=>{drag.current=id;e.dataTransfer.setData("text/plain",m.name);}} onDragEnd={()=>drag.current=""} title={t("Drag to reorder","끌어서 순서 변경")}><GripVertical size={15}/></span>
              <div className="mc-device" data-kind={host?.kind}><Device size={18}/></div>
              <div className="mc-id">
                <strong title={m.name+" · "+m.path+" · "+m.head}>{m.name}</strong>
                <span className="mc-origin" title={host?.alias||m.path}>{host?.key?hostName(host,ko):t("Virtual computer","가상 컴퓨터")}</span>
              </div>
              <small className="mc-state" data-state={state} data-live={running}>{status[state]??state}</small>
              {running&&<button className="mc-control" aria-label={active?t("Release","제어 해제"):t("Control","직접 제어")} title={active?t("Release","제어 해제"):t("Control","직접 제어")} aria-pressed={active} disabled={!!busy} onClick={()=>take(active?"":id)}><MousePointer2 size={15}/><span>{active?t("Release","제어 해제"):t("Control","직접 제어")}</span></button>}
              <button title={t("Toggle focus","확대·축소")} onClick={enlarge}>{single?<Minimize2 size={15}/>:<Maximize2 size={15}/>}</button>
              <button title={t("Hide without stopping","실행 상태 유지하고 숨기기")} onClick={()=>{take("");zoom("");layout({hidden:[...view.hidden,id]});}}><EyeOff size={15}/></button>
            </div>
            {running?<Screen id={id} control={active} ko={ko} off={()=>take("")} zoom={enlarge} quality={active?55:cards.length>4?850:300}/>:<div className="mc-empty">
              <div className="mc-emblem">{paused?<CirclePause size={24}/>:<Device size={24}/>}</div>
              <strong>{paused?t("Work paused","작업이 일시 정지됐어요"):t("Desktop stopped","컴퓨터가 꺼져 있어요")}</strong>
              <button className="mc-resume" disabled={!!busy} onClick={()=>act(paused?"unpause":"start",{id})}><Play size={15}/>{paused?t("Resume","재개"):t("Start","시작")}</button>
              <span className="mc-location" title={m.path}>{m.path.split(/[\\/]/).pop()} · {m.head.slice(0,8)}</span></div>}
            {active&&<form className="mc-row" onSubmit={e=>{e.preventDefault();if(paste)void act("input",{id,events:[["paste",paste]]});}}>
              <input placeholder={t("Paste text into the guest","한글 등 텍스트를 게스트에 붙여넣기")} value={paste} maxLength={4000} onChange={e=>type(e.target.value)}/>
              <button disabled={!paste||!!busy}>{t("Paste","붙여넣기")}</button></form>}
            <footer className="mc-row">
              <div className="mc-spec" title={m.path}>
                <b>{names[m.agent]}</b><Cpu size={13}/>{m.cpu} CPU · {m.memory/1024} GB
                <span>{m.online?<Wifi size={13}/>:<WifiOff size={13}/>}{m.online?t("Online","온라인"):t("Offline","오프라인")}</span>
              </div>
              {running&&<>
                <select aria-label={t("Open app","앱 열기")} disabled={!!busy} value="" onChange={e=>act("open",{id,app:e.target.value})}>
                  <option value="" disabled>+ {t("App","앱")}</option>{appOptions}
                </select>
                <ReviewButton {...{m,ko}} busy={!!busy} review={file=>open({op:"review",m,file})}/>
                <button disabled={!!busy} title={t("Pause all processes","전체 프로세스 일시정지")} onClick={()=>{take("");void act("pause",{id});}}><Pause size={14}/>{t("Pause","일시정지")}</button>
                <button className="mc-stop" disabled={!!busy} title={actions.stop} onClick={()=>open({op:"stop",m})}><Square size={13}/>{actions.stop}</button>
              </>}
              {!running&&!paused&&<>
                <button disabled={!!busy} onClick={()=>open({op:"clone",m})}><Copy size={13}/>{actions.clone}</button>
                <button disabled={!!busy} title={actions.remove} onClick={()=>open({op:"remove",m})}><Trash2 size={14}/></button>
              </>}
            </footer>
          </article>;
        })}
      </div>
      <small className="mc-help"><Info size={14}/>{control?t("Shift + Esc to release. Agent processes keep running during control.","Shift + Esc로 제어 해제 · 직접 제어 중에도 에이전트는 계속 실행됩니다."):
        t("Double-click to enlarge. Hiding screens or leaving Manta keeps computers running.","더블클릭으로 확대 · 화면을 숨기거나 만타를 닫아도 컴퓨터는 계속 실행됩니다.")}</small>
    </>}
    {manage&&<Hosts ko={ko} state={fleetState} close={()=>setManage(false)} create={key=>{setManage(false);open({op:"create"},key);}}/>}
    {dialog&&(dialog.op==="review"?<DesktopReview key={dialog.m.id} m={{...dialog.m,name:machineLabel(dialog.m)}} initialFile={dialog.file} ko={ko} close={()=>show(undefined)}
      next={peer && {name:machineLabel(peer),open:()=>open({op:"review",m:peer,visited})}}/>:<Sheet title={actions[dialog.op]} locked={!!busy} close={()=>{if(!busy)show(undefined);}}>
      {dialog.op==="create" && hosts.length>1&&<label className="mc-field">{t("Run on","작업할 컴퓨터")}
        <select value={target} onChange={e=>{setTarget(e.target.value);approve(false);}}>
          {hosts.map(h=><option key={h.key} value={h.key} disabled={!h.fleet?.ready}>{hostName(h,ko)}{!h.fleet?.ready?t(" · Unavailable"," · 준비 필요"):""}</option>)}
        </select>
      </label>}
      {dialog.op!=="create"&&<strong>{machineLabel(dialog.m)}</strong>}
      {(dialog.op==="create"||dialog.op==="clone")&&<label className="mc-field">{t("Computer name","컴퓨터 이름")}<input value={name} autoFocus maxLength={40} placeholder={dialog.op==="create"?suggestedName:t("Computer name","컴퓨터 이름")} onChange={e=>rename(e.target.value)}/></label>}
      {dialog.op==="create"&&<>
        <label className="mc-field">{t("Git worktree","Git 작업본")}
          <select value={path} onChange={e=>{choose(e.target.value);share(false);approve(false);}}>
            {!project&&<option value={path}>{t("Choose a Git project","Git 프로젝트를 선택하세요")}</option>}
            {trees.map(w=><option key={w.path} value={w.path}>{w.repo} · {w.branch} · {w.path}</option>)}
          </select>
        </label>
        {target ? <label className="mc-consent"><input type="checkbox" checked={approved} onChange={e=>approve(e.target.checked)}/>
          {t("Send the latest Git snapshot (including committed secrets) and assignment to ","커밋된 비밀 정보까지 포함한 마지막 Git 작업본과 지시문을 다음 장비로 전송합니다 · ")}
          <b>{selected?.alias}</b></label> : <p>{t("Copies the latest commit to the current Docker engine, including any committed secrets. Excludes uncommitted files and host login sessions.","현재 Docker 엔진에 마지막 커밋을 복사합니다. 커밋된 비밀 정보도 포함됩니다. 미커밋 파일과 이 PC의 로그인 세션은 가져오지 않습니다.")}</p>}
        <div className="desk-options">
          <select aria-label={t("Start app","시작 앱")} value={agent} onChange={e=>setAgent(e.target.value as AppId)}>{appOptions}</select>
          <select aria-label="CPU" value={cpu} onChange={e=>cores(Number(e.target.value))}>{[1,2,4,8].map(n=><option key={n} value={n}>{n} CPU</option>)}</select>
          <select aria-label="RAM" value={memory} onChange={e=>ram(Number(e.target.value))}>{[1,2,4,8,16].map(n=><option key={n} value={n*1024}>{n} GB</option>)}</select>
        </div>
        {ai&&<>
          <textarea className="mc-task" maxLength={2500} rows={3} value={task} onChange={e=>setTask(e.target.value)} placeholder={t("Optional first assignment","첫 작업 지시 · 선택 사항")}/>
          {context&&<label><input type="checkbox" checked={brief} onChange={e=>share(e.target.checked)}/> {t("Include project brief","공유 지침 포함")}</label>}
          <p>{t("Cloud AI needs network access and separate sign-in inside the desktop. Try Text editor offline.","클라우드 AI는 네트워크 허용과 별도 로그인이 필요합니다. 오프라인 체험은 편집기를 선택하세요.")}</p>
        </>}
        <label><input type="checkbox" checked={online} onChange={e=>connect(e.target.checked)}/> {t("Allow network access, including LAN","내부망을 포함한 네트워크 접근 허용")}</label>
      </>}
      {dialog.op==="stop"&&<p>{t("Stops all processes. Saved files remain. Unsaved work will be lost.","모든 프로세스를 종료합니다. 저장된 파일은 유지되며 저장하지 않은 작업은 사라집니다.")}</p>}
      {dialog.op==="remove"&&<p>{t("Permanently delete this computer and its files?","컴퓨터와 내부 파일을 영구 삭제하시겠습니까?")}</p>}
      {dialog.op==="clone"&&<p>{t("Copies saved files including guest logins and network settings. Processes and temporary files are excluded.","게스트 로그인 정보와 네트워크 설정까지 복제합니다. 실행 중인 프로세스와 임시 파일은 제외합니다.")}</p>}
      {error&&<p role="alert">{error}</p>}
      <button className="preset-btn primary" disabled={!!busy||(dialog.op==="create"&&(!project||!selected?.fleet?.ready||!!target&&!approved))||(dialog.op==="clone"&&!name.trim())}
        onClick={()=>act(dialog.op,dialog.op==="create"?{host:target,path,agent,name:name.trim() || suggestedName,online,cpu,memory,task:ai?[brief&&context,task].filter(Boolean).join("\n\n"):""}:{id:dialog.m.id,name:name.trim()})}>{busy?waiting:actions[dialog.op]}</button>
    </Sheet>)}
  </main>;
}

function ReviewButton({m,ko,busy,review}:{m:Machine;ko:boolean;busy:boolean;review:(file?:string)=>void}){
  const [changed,updateFiles]=useState<string[]>();
  const count=changed?.length;
  useEffect(()=>{
    let mounted=true;
    let timer:ReturnType<typeof setTimeout>;
    async function update(){
      if(!document.hidden){
        try{
          const files=await rpc<string[]>("files",{id:m.id});
          if(mounted)updateFiles(files);
        }catch{if(mounted)updateFiles(undefined);}
      }
      if(mounted)timer=setTimeout(update,6000);
    }
    void update();
    return ()=>{mounted=false;clearTimeout(timer);};
  },[m.id]);
  const first=changed?.[0];
  return <>
    {first&&changed?<button className="mc-edited" disabled={busy} title={first} onClick={()=>review(first)}>
      <FileCode2 size={15}/><span>{first}</span>
      {changed.length>1 && <b>+{changed.length-1}</b>}<ArrowUpRight size={14}/>
    </button>:<span className="mc-edit-status">{count===0?(ko?"변경된 파일이 없어요":"No changed files"):(ko?"파일 변경 확인 중…":"Checking for edits…")}</span>}
    <button className={"mc-review"+(count?" has-edits":"")} disabled={busy} onClick={()=>review()}>
    <GitPullRequest size={14}/>{count?(ko?"변경 검토 · "+count+"개 파일":"Review · "+count+(count===1?" file":" files")):
      (ko?"변경 검토":"Review")}
    </button>
  </>;
}
