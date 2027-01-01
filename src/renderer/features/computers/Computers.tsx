import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Copy, EyeOff, GripVertical, Maximize2, Minimize2, MonitorPlay, MousePointer2, Pause, Play, Plus, RefreshCw, Square, Trash2 } from "lucide-react";
import type { useWorkspaceState } from "../../hooks/useWorkspaceState";
import { sharedContext } from "../agents/model";
import { Sheet } from "../desk/DeskRail";
import { arrange, apps, defaultView, rpc, type AppId, type Fleet, type Machine, type View } from "./model";
import { ContinueWork, useWork } from "../studio/Work";
import { nextDesktop } from "../../../shared/handoff";
import { DesktopReview } from "./Review";
import { Screen } from "./Screen";
import "../../styles/computers.css";

export type DesktopRequest={op:"create";path:string}|{op:"review";id:string;path:string;file?:string};
type Props={request?:DesktopRequest;consumed:()=>void;ws:ReturnType<typeof useWorkspaceState>; space:string; ko:boolean; editor:()=>void};
type Dialog={op:"create"}|{op:"stop"|"clone"|"remove";m:Machine}|{op:"review";m:Machine;file?:string;visited?:string[]};

export function Computers({request,consumed,ws,space,ko,editor}:Props){
  const {basic}=useWork();
  const t=(en:string,kr:string)=>ko?kr:en;
  const names={codex:"Codex",claude:"Claude Code",opencode:"OpenCode",shell:t("Terminal","터미널"),editor:t("Text editor","편집기"),browser:"Firefox"};
  const [fleet,setFleet]=useState<Fleet>();
  const [connection,report]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState("");
  const [control,take]=useState("");
  const [focus,zoom]=useState("");
  const [dialog,show]=useState<Dialog>();
  const [name,rename]=useState("");
  const [path,choose]=useState(ws.activeWorktreePath??"");
  const [agent,setAgent]=useState<AppId>("editor");
  const [task,setTask]=useState("");
  const [brief,share]=useState(false);
  const [online,connect]=useState(false);
  const [cpu,cores]=useState(1);
  const [memory,ram]=useState(2048);
  const [paste,type]=useState("");
  const drag=useRef("");
  const view=ws.ledger.desktops?.[space]??defaultView;
  const layout=(patch:Partial<View>)=>ws.setLedger(l=>({...l,desktops:{...l.desktops,[space]:{...view,...patch}}}));
  const trees=ws.repos.filter(r=>r.isGit).flatMap(r=>r.worktrees.map(w=>({...w,root:r.path,repo:r.name})));
  const project=trees.find(w=>w.path===path);
  const context=sharedContext(ws.ledger,project?.root);
  const ai=agent==="codex"||agent==="claude"||agent==="opencode";
  const machines=(fleet?.machines??[]).filter(m=>space==="all" || trees.some(w=>w.path===m.path));
  const shown=arrange(machines,view);
  const single=shown.find(m=>m.id===focus);
  const cards=single?[single]:shown;
  const hidden=machines.filter(m=>view.hidden.includes(m.id));
  const cols=Math.min(cards.length,view.columns||(cards.length>4?3:2))||1;
  const split=cols===2 && cards.length===2;
  const load=async()=>{
    const list=await rpc<Fleet>("list");
    setFleet(list);report("");
    take(id=>list.machines.some(m=>m.id===id&&m.state==="running")?id:"");
    zoom(id=>list.machines.some(m=>m.id===id)?id:"");
  };
  useEffect(()=>{
    if(busy)return;
    const timer=setInterval(()=>{if(!document.hidden)void load().catch(e=>report(String(e)));},12000);
    return ()=>clearInterval(timer);
  },[busy]);
  useEffect(()=>{void load().catch(e=>report(String(e)));},[]);
  useEffect(()=>type(""),[control]);
  const act=async(op:string,args:Record<string,unknown>={})=>{
    if(busy)return;
    setBusy(op);setError("");
    try{
      if(op!=="list"){
        await rpc(op,args);
        show(undefined);
        if(op==="input"){type("");return;}
        if(op==="create"||op==="clone"){zoom("");setTask("");share(false);connect(false);}
      }
      await load();
    }catch(e){setError(String(e));}finally{setBusy("");}
  };
  const open=(next:Dialog)=>{
    take("");setError("");
    rename(next.op==="clone"?next.m.name.slice(0,30)+t(" copy"," 사본"):"");
    show(next);
  };
  const [pending,setPending]=useState<DesktopRequest>();
  useEffect(()=>{
    if(request){setPending(request);consumed();}
  },[request]);
  useEffect(()=>{
    if (!pending || !fleet || busy) return;
    if (pending.op==="create") {
      if (!fleet.ready) return;
      choose(pending.path);
      open({op:"create"});
    } else {
      const m=machines.find(v=>v.id===pending.id && v.path===pending.path);
      if (m?.state==="running") open({op:"review",m,file:pending.file});
      else setError(t("Start the original computer to resume review.","검토를 계속하려면 원래 컴퓨터를 시작하세요."));
    }
    setPending(undefined);
  },[pending,fleet,busy]);
  const visited=dialog?.op==="review"?[...(dialog.visited ?? []),dialog.m.id]:[];
  const peer=dialog?.op==="review"?nextDesktop(shown,dialog.m.path,visited):undefined;
  const create=t("New computer","컴퓨터 만들기");
  const status:Record<string,string>={running:t("Live","실행 중"),paused:t("Paused","일시정지"),created:t("Ready","준비됨"),exited:t("Stopped","종료됨")};
  const actions={create,stop:t("Shut down","종료"),remove:t("Delete computer","컴퓨터 삭제"),clone:t("Duplicate","복제")};
  const waiting=busy==="prepare"?t("Building Linux image. The first download may take several minutes…","Linux 이미지를 준비합니다. 첫 다운로드에 몇 분 걸릴 수 있습니다…"):t("Working…","처리 중…");
  const appOptions=apps.map(a=><option key={a} value={a}>{names[a]}</option>);
  const button=<button className="mc-primary" disabled={!!busy} onClick={()=>open({op:"create"})}><Plus size={15}/>{create}</button>;
  return <main className="mc">
    <header>
      <MonitorPlay size={20}/><h1>{basic?t("Computers","독립 컴퓨터"):t("Live view","라이브 뷰")}</h1>
      <span>{t("Running","실행 중")} {machines.filter(m=>m.state==="running").length} / {machines.length}</span>
      <ContinueWork ko={ko} repos={ws.repos} active={ws.activeWorktreePath} disabled={!!busy}/>
      <div className="mc-space"/>
      {single?<button onClick={()=>{zoom("");take("");}}><Minimize2 size={14}/>{t("View all","분할 보기")}</button>:<>
        {split&&<input type="range" aria-label={t("Split ratio","분할 비율")} min="32" max="68" value={view.split} onChange={e=>layout({split:Number(e.target.value)})}/>}
        {shown.length>1&&<select aria-label={t("Columns","열 수")} value={view.columns} onChange={e=>layout({columns:Number(e.target.value)})}>
          <option value="0">{t("Auto grid","자동 분할")}</option>
          {[1,2,3,4].map(n=><option key={n} value={n}>{n}{t(" columns","열")}</option>)}
        </select>}
      </>}
      {!!hidden.length&&<select value="" onChange={e=>{layout({hidden:view.hidden.filter(id=>id!==e.target.value)});zoom("");}}>
        <option value="" disabled>{t("Hidden","숨김")} ({hidden.length})</option>{hidden.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}
      </select>}
      <button title={t("Refresh","새로고침")} disabled={!!busy} onClick={()=>act("list")}><RefreshCw size={14}/></button>
      {!basic && <button onClick={editor}>{t("Open IDE","IDE 열기")}<ArrowUpRight size={14}/></button>}
      {fleet?.ready && button}
    </header>
    {!dialog && (error||connection) && (fleet ? <p role="alert">{error||connection}</p> :
      <details><summary>{t("Docker connection details","Docker 연결 정보")}</summary><pre>{error||connection}</pre></details>)}
    {!dialog && busy && busy!=="input" && <span role="status">{waiting}</span>}
    {fleet&&!fleet.ready&&<div className="mc-row"><button className="mc-primary" disabled={!!busy} onClick={()=>act("prepare")}>{t("Prepare Linux image","Linux 이미지 준비")}</button>
      {t("Downloads the desktop and three AI CLIs using Docker.","Docker로 데스크톱과 AI 도구 3종을 다운로드합니다.")}</div>}
    {!cards.length?<div className="mc-empty">
      <MonitorPlay size={36}/>
      <h2>{!fleet?(error||connection?t("Start Docker in Linux mode, then refresh.","독립 컴퓨터를 쓰려면 Docker를 Linux 모드로 실행한 뒤 새로고침하세요. 로컬 AI는 그대로 사용할 수 있어요."):t("Connecting to Docker…","Docker 연결 중…")):
        hidden.length?t("All screens hidden","모든 화면이 숨겨졌습니다"):t("One desktop per agent","에이전트마다 독립된 데스크톱")}</h2>
      <p>{t("Start from a Git commit. Watch agents side by side, take control and review edits before applying them locally.","Git 커밋에서 시작하세요. 여러 화면을 나란히 보면서 직접 조작하고, 검토한 변경만 이 PC에 가져올 수 있습니다.")}</p>
      {!!hidden.length&&<button onClick={()=>layout({hidden:[]})}>{t("Show all","모두 표시")}</button>}
    </div>:<>
      <div className="mc-grid" style={{gridTemplateColumns:split?view.split+"fr "+(100-view.split)+"fr":"repeat("+cols+", minmax(340px, 1fr))",gridTemplateRows:"repeat("+Math.ceil(cards.length/cols)+", minmax(305px, 1fr))"}}>
        {cards.map(m=>{
          const {id,state}=m;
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
            <div className="mc-row">
              <span draggable onDragStart={e=>{drag.current=id;e.dataTransfer.setData("text/plain",m.name);}} onDragEnd={()=>drag.current=""} title={t("Drag to reorder","끌어서 순서 변경")}><GripVertical size={15}/></span>
              <strong title={m.path+" · "+m.head}>{m.name}</strong>
              <small data-live={running}>● {status[state]??state}</small>
              {running&&<button aria-pressed={active} disabled={!!busy} onClick={()=>take(active?"":id)}><MousePointer2 size={14}/>{active?t("Release","제어 해제"):t("Control","직접 제어")}</button>}
              <button title={t("Toggle focus","확대·축소")} onClick={enlarge}>{single?<Minimize2 size={15}/>:<Maximize2 size={15}/>}</button>
              <button title={t("Hide without stopping","실행 상태 유지하고 숨기기")} onClick={()=>{take("");zoom("");layout({hidden:[...view.hidden,id]});}}><EyeOff size={15}/></button>
            </div>
            {running?<Screen id={id} control={active} ko={ko} off={()=>take("")} zoom={enlarge} quality={active?55:cards.length>4?850:300}/>:<div className="mc-empty">
              <button disabled={!!busy} onClick={()=>act(paused?"unpause":"start",{id})}><Play size={15}/>{paused?t("Resume","재개"):t("Start","시작")}</button>
              <span>{m.head.slice(0,8)} · {m.path}</span></div>}
            {active&&<form className="mc-row" onSubmit={e=>{e.preventDefault();if(paste)void act("input",{id,events:[["paste",paste]]});}}>
              <input placeholder={t("Paste text into the guest","한글 등 텍스트를 게스트에 붙여넣기")} value={paste} maxLength={4000} onChange={e=>type(e.target.value)}/>
              <button disabled={!paste||!!busy}>{t("Paste","붙여넣기")}</button></form>}
            <footer className="mc-row">
              <span title={m.path}>{names[m.agent]} · {m.cpu} CPU · {m.memory/1024} GB · {m.online?t("Online","온라인"):t("Offline","오프라인")}</span>
              {running&&<>
                <select disabled={!!busy} value="" onChange={e=>act("open",{id,app:e.target.value})}>
                  <option value="" disabled>+ {t("App","앱")}</option>{appOptions}
                </select>
                <button disabled={!!busy} onClick={()=>open({op:"review",m})}>{t("Review","변경 검토")}</button>
                <button disabled={!!busy} title={t("Pause all processes","전체 프로세스 일시정지")} onClick={()=>{take("");void act("pause",{id});}}><Pause size={14}/></button>
                <button disabled={!!busy} title={actions.stop} onClick={()=>open({op:"stop",m})}><Square size={13}/></button>
              </>}
              {!running&&!paused&&<>
                <button disabled={!!busy} onClick={()=>open({op:"clone",m})}><Copy size={13}/>{actions.clone}</button>
                <button disabled={!!busy} title={actions.remove} onClick={()=>open({op:"remove",m})}><Trash2 size={14}/></button>
              </>}
            </footer>
          </article>;
        })}
      </div>
      <small>{control?t("Shift + Esc to release. Agent processes keep running during control.","Shift + Esc로 제어 해제 · 직접 제어 중에도 에이전트는 계속 실행됩니다."):
        t("Double-click to enlarge. Hiding screens or leaving Manta keeps computers running.","더블클릭으로 확대 · 화면을 숨기거나 만타를 닫아도 컴퓨터는 계속 실행됩니다.")}</small>
    </>}
    {dialog&&(dialog.op==="review"?<DesktopReview key={dialog.m.id} m={dialog.m} initialFile={dialog.file} ko={ko} close={()=>show(undefined)}
      next={peer && {name:peer.name,open:()=>open({op:"review",m:peer,visited})}}/>:<Sheet title={actions[dialog.op]} locked={!!busy} close={()=>{if(!busy)show(undefined);}}>
      {dialog.op!=="create"&&<strong>{dialog.m.name}</strong>}
      {(dialog.op==="create"||dialog.op==="clone")&&<label className="mc-field">{t("Computer name","컴퓨터 이름")}<input value={name} autoFocus maxLength={40} placeholder={t("e.g. Aurora · UI","예시 · 오로라 UI")} onChange={e=>rename(e.target.value)}/></label>}
      {dialog.op==="create"&&<>
        <label className="mc-field">{t("Git worktree","Git 작업본")}
          <select value={path} onChange={e=>{choose(e.target.value);share(false);}}>
            {!project&&<option value={path}>{t("Choose a Git project","Git 프로젝트를 선택하세요")}</option>}
            {trees.map(w=><option key={w.path} value={w.path}>{w.repo} · {w.branch} · {w.path}</option>)}
          </select>
        </label>
        <p>{t("Copies the latest commit to the current Docker engine, including any committed secrets. Excludes uncommitted files and host login sessions.","현재 Docker 엔진에 마지막 커밋을 복사합니다. 커밋된 비밀 정보도 포함됩니다. 미커밋 파일과 이 PC의 로그인 세션은 가져오지 않습니다.")}</p>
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
      <button className="preset-btn primary" disabled={!!busy||(dialog.op==="create"&&!project)||(["create","clone"].includes(dialog.op)&&!name.trim())}
        onClick={()=>act(dialog.op,dialog.op==="create"?{path,agent,name:name.trim(),online,cpu,memory,task:ai?[brief&&context,task].filter(Boolean).join("\n\n"):""}:{id:dialog.m.id,name:name.trim()})}>{busy?waiting:actions[dialog.op]}</button>
    </Sheet>)}
  </main>;
}
