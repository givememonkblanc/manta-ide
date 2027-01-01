import { useEffect, useState } from "react";
import { MonitorPlay, ArrowUpRight, Bot, GitBranch, GitCompareArrows, Inbox, MessageSquare, Plus, RefreshCw, TerminalSquare, Workflow } from "lucide-react";
import type { useWorkspaceState } from "../../hooks/useWorkspaceState";
import { AGENT_PRESETS, type AgentPresetId, type RepoState } from "../../../shared/types";
import type { FanoutGroup } from "../../../shared/fanout";
import type { Agent, State, Tree } from "./model";
import type { useAgents } from "./useAgents";
import { changedLines } from "./ranges";
import type { DesktopRequest } from "../computers/Computers";
import { rpc, type Fleet, type Machine } from "../computers/model";
import { Home } from "./Home";
import { ContinueWork, useWork } from "../studio/Work";
import { Sheet } from "../desk/DeskRail";
import "../../styles/agents.css";

type Props = {
  expanded:boolean; setExpanded:(v:boolean)=>void;
  desktop:(request:DesktopRequest)=>void; toggleLive:()=>void; ko:boolean; ws:ReturnType<typeof useWorkspaceState>; data:ReturnType<typeof useAgents>;
  current:RepoState; open:(path:string,agent?:Agent,changes?:boolean)=>void;
  parallel:()=>void; newChat:()=>void; editor:()=>void; launch:(id:AgentPresetId)=>void;
  workflow:()=>void; groups:FanoutGroup[]; compare:(g:FanoutGroup)=>void;
  pick:(tree:Tree,target?:string,file?:string)=>void; ordersFirst:boolean;
};

export function AgentHub({expanded,setExpanded,desktop,toggleLive,ko,ws,data,current,open,parallel,newChat,editor,launch,workflow,groups,compare,pick,ordersFirst}:Props) {
  const t = (en:string,kr:string)=>ko ? kr : en;
  const work=useWork();
  const simple=work.basic && !expanded;
  const [reload,reloadFleet]=useState(0);
  const [machines,setMachines]=useState<Machine[]>([]);
  useEffect(()=>{
    if (!window.ide.computer) return;
    let live=true;
    let timer:ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const fleet=await rpc<Fleet>("list");
        if (!live) return;
        setMachines(fleet.machines);
        if (fleet.machines.length) timer=setTimeout(load,15000);
      } catch { if (live) setMachines([]); } // Live view handles optional Docker setup.
    }
    void load();
    return ()=>{live=false;clearTimeout(timer);};
  },[reload]);
  const {agents,inbox,trees,risks,scans,now} = data;
  const [tab,setTab] = useState<"all"|"inbox"|"changes"|"history"|"usage">("all");
  const [query,setQuery] = useState("");
  const [dialog,setDialog] = useState<"launch"|"brief" | null>(null);
  const [error,setError] = useState("");
  const [brief,setBrief] = useState({text:"",enabled:false});
  const [confirm,setConfirm] = useState<Agent>();
  const [busy,setBusy] = useState(false);
  const labels:Record<State,string> = {
    approval:t("Check approval prompt","승인 요청 추정"), question:t("Possible question","질문 추정"),
    error:t("Failed","오류"), review:t("Ready to review","검토 가능"), running:t("Running","실행 중"),
    idle:t("Idle","대기"), closed:t("Closed","종료")
  };
  const treeOf = (path:string)=>trees.find(w=>w.path===path);
  const branch = (path:string)=>{
    const w=treeOf(path);
    return w ? w.repo.name + (w.branch ? " / "+w.branch : "") : path;
  };
  const editBrief = ()=>{
    setBrief(ws.ledger.briefs[current.path] ?? {text:"",enabled:false});
    setDialog("brief");
  };
  const matches = (s:string)=>s.toLowerCase().includes(query.trim().toLowerCase());
  const visible = agents.filter(a=>matches([a.engine,a.title,branch(a.path),a.detail].join(" ")));
  const desktops=machines.filter(m=>treeOf(m.path));
  const guests=desktops.filter(m=>matches([m.agent,m.name,branch(m.path)].join(" ")));
  const history = ws.ledger.history.filter(h=>treeOf(h.path) && matches(h.engine+" "+branch(h.path)+" "+(agents.find(a=>a.key===h.key)?.title ?? "")))
    .sort((a,b)=>b.time-a.time);
  const usage = visible.filter(a=>a.tokens!==undefined || a.usd!==undefined);
  const count = inbox.length+risks.length;
  const active = agents.filter(a=>a.state==="running" && a.engine!=="shell").length;
  const go = (a:Agent)=>{
    open(a.path,a);
  };
  const control = async (a:Agent)=>{
    if (busy) return;
    setBusy(true);
    try {
      if (a.kind==="chat") await window.ide.chatCancel(a.id);
      else if (["review","error","closed"].includes(a.state)) await ws.restartSession(a.id);
      else {
        await ws.closeSession(a.id);
        ws.setLedger(l=>({...l,history:[{key:a.key,path:a.path,engine:a.engine,state:"closed",time:Date.now(),ticket:a.key+"/stop"},...l.history].slice(0,300)}));
      }
    } catch (e) {setError(String(e));}
    finally {setBusy(false);setConfirm(undefined);}
  };
  const [ranges,setRanges] = useState(new Map<string,string>());
  useEffect(()=>{
    if (tab!=="changes" && tab!=="inbox") return;
    let live=true;
    const next=new Map<string,string>();
    async function load() {
      // Only inspect a bounded number of tracked files while reviewing overlaps.
      for (const risk of risks.slice(0,12)) for (const w of risk.trees.slice(0,4)) {
        if (!live) return;
        try {
          const diff=await window.ide.gitDiff(w.path,risk.file) || (!w.isMain && await window.ide.gitBranchDiff(w.path,risk.file));
          if (diff) next.set(JSON.stringify([w.path,risk.file]),changedLines(diff));
        } catch { /* untracked, binary or unavailable */ }
      }
      if (live) setRanges(next);
    }
    void load();
    return ()=>{live=false;};
  },[risks,tab]);
  const riskRows = risks.map(({file,trees:affected})=><div className="ah-row" key={affected[0].repo.path+":"+file}>
    <GitCompareArrows size={16} className="ah-warn"/>
    <strong>{t("Same file","동일 파일 변경")} · {file}</strong>
    {affected.map(w=><button key={w.path} title={w.path} onClick={()=>open(w.path,undefined,true)}>{w.branch || w.repo.name}{ranges.get(JSON.stringify([w.path,file])) && " · L"+ranges.get(JSON.stringify([w.path,file]))} ↗</button>)}
    <button onClick={()=>pick(affected[0],affected[1].path,file)}>{t("Compare","비교")}</button>
  </div>);
  const tickets = [...inbox.map(a=><div className="ah-row" key={a.key}>
    <span data-state={a.state}>{labels[a.state]}</span>
    <strong>{a.engine} · {a.title}</strong><small>{branch(a.path)}</small>
    <button onClick={()=>go(a)}>{t("Inspect","열어보기")} ↗</button>
    <button onClick={()=>data.acknowledge(a)}>{t("Mark seen","읽음")}</button>
  </div>),...riskRows];
  const showInbox = tab==="inbox" || (tab==="all" && !query);
  return <section className="agent-hub">
    {simple ? <>
      {ws.bannerError && <button className="error-banner" onClick={()=>ws.setBannerError(null)}>{ws.bannerError} ×</button>}
      <Home {...{ko,data,desktops,labels,open,pick}} start={()=>setDialog("launch")}
        review={m=>desktop({op:"review",id:m.id,path:m.path})}
        manage={issues=>{setQuery("");setTab(issues?"changes":"all");setExpanded(true);}}/>
    </> : <div className="ah-inner">
      {work.basic && <button className="home-back" onClick={()=>{setExpanded(false);setTab("all");}}>← {t("My work","내 작업")}</button>}
      <header>
        <div className="ah-lead"><h1>{t("Agent overview","에이전트 관리")}</h1>
          <small>{ws.repos.length} {t("projects","프로젝트")} · {active} {t("local agents running","로컬 에이전트 실행 중")} · {risks.length} {t("overlaps","파일 겹침")}</small>
        </div>
        {window.ide.computer && <button onClick={toggleLive}><MonitorPlay size={14}/>{t("Live view","라이브 뷰")}{desktops.length>0 && " · "+desktops.filter(m=>m.state==="running").length+"/"+desktops.length}</button>}
        <button onClick={editor}>{t("Open IDE","IDE 열기")} <ArrowUpRight size={14}/></button>
        <button onClick={workflow}><Workflow size={15}/>{t("Workflow","워크플로")}</button>
        <button className="ah-primary" onClick={()=>setDialog("launch")}><Plus size={15}/>{t("New agent","새 에이전트")}</button>
      </header>
      <div className="ah-project">
        <GitBranch size={15}/><select value={ws.activeWorktreePath ?? ""} aria-label={t("Launch in","실행 위치")}
          onChange={e=>ws.setActiveWorktreePath(e.target.value)}>
          {trees.map(w=><option key={w.path} value={w.path}>{branch(w.path)}{work.items.some(i=>i.path===w.path)?t(" · In review"," · 검토 중"):""}</option>)}
        </select>
        <ContinueWork ko={ko} repos={ws.repos} active={ws.activeWorktreePath}/>
        <button onClick={editBrief}>{t("Project brief","프로젝트 지침")} {ws.ledger.briefs[current.path]?.enabled ? " · ON" : ""}</button>
        <button onClick={()=>parallel()} disabled={!current.isGit && !ordersFirst}>{t("Run in parallel","병렬 실행")}</button>
        <button title={t("Refresh changes","변경 새로고침")} disabled={data.scanning} onClick={()=>{data.refresh();reloadFleet(n=>n+1);}}><RefreshCw size={14}/></button>
      </div>
      <nav>{([["all",t("Sessions","세션")+" "+(agents.length+desktops.length)],["inbox",t("Inbox","확인 필요")+" "+count],
        ["changes",t("Review & merge","변경·병합")],["history",t("Timeline","이력")],["usage",t("Usage","사용량")]] as const)
        .map(([id,label])=><button key={id} aria-pressed={tab===id} onClick={()=>{setTab(id);setQuery("");}}>{label}</button>)}
        {tab!=="inbox" && tab!=="changes" && <input type="search" placeholder={t("Search sessions","세션 검색")} value={query} onChange={e=>setQuery(e.target.value)}/>}
      </nav>
      {(error || ws.bannerError) && <button role="alert" onClick={()=>{setError("");ws.setBannerError(null);}}>{error || ws.bannerError} ×</button>}
      {scans.some(s=>s.partial) && <p className="ah-warn">{t("Some Git changes could not be scanned.","일부 작업본의 Git 변경을 확인할 수 없습니다.")}</p>}
      {showInbox && (tickets.length>0 || tab==="inbox") && <section className="ah-inbox">
        <header><Inbox size={16}/><b>{t("Needs attention","확인이 필요해요")} · {count}</b>
          {tab==="all" && count>3 && <button onClick={()=>setTab("inbox")}>{t("View all","전체 보기")}</button>}</header>
        {tab==="all" ? tickets.slice(0,3) : tickets}
        {!tickets.length && <p>{t("You're caught up.","현재 확인할 항목이 없습니다.")}</p>}
        {tab==="inbox" && <small>{t("Prompt detection is approximate. Check the session before replying. Marking seen never approves anything.",
          "질문과 승인 요청은 출력에서 추정합니다. 세션을 열어 직접 답하세요. 읽음 처리는 승인에 영향을 주지 않습니다.")}</small>}
      </section>}
      {(tab==="all" || tab==="changes") && guests.map(m=><div key={m.id} className="ah-row">
        <MonitorPlay size={15}/><strong title={m.agent}>{m.name}</strong>
        <small title={m.path}>{branch(m.path)} · {m.state==="running"?t("Desktop running","컴퓨터 실행 중"):m.state}</small>
        <button onClick={toggleLive}>{t("Live view","라이브 뷰")}</button>
        {m.state==="running" && <button onClick={()=>desktop({op:"review",id:m.id,path:m.path})}>{t("Review changes","변경 검토")} →</button>}
      </div>)}
      {tab==="all" && <>
        {!agents.length && !desktops.length && <section className="ah-empty"><Bot size={34}/><h2>{t("Start your first session","첫 에이전트를 시작하세요")}</h2>
          <p>{t("Open a chat or terminal in the selected folder, or give agents separate Git worktrees.","선택한 폴더에서 채팅이나 터미널을 열거나, 각 AI에 별도 작업본을 배정하세요.")}</p>
          <button className="ah-primary" onClick={()=>setDialog("launch")}>{t("Choose an agent","에이전트 선택")}</button>
          <button onClick={editor}>{t("Continue in IDE","IDE에서 계속하기")}</button></section>}
        {!!(agents.length+desktops.length) && !visible.length && !guests.length && <p>{t("No matching sessions.","일치하는 세션이 없습니다.")}</p>}
        <div className="ah-grid">{visible.map(a=>{
          const scan=scans.find(s=>s.tree.path===a.path);
          const done=["error","review","closed"].includes(a.state);
          return <article key={a.key}>
            <header>{a.kind==="chat"?<MessageSquare size={16}/>:<TerminalSquare size={16}/>}
              <b>{a.engine}</b><span data-state={a.state}>{a.engine==="shell" && a.state==="running" ? t("Open","연결됨") : labels[a.state]}</span></header>
            <h3 title={a.title}>{a.title}</h3>
            <small title={a.path}>{branch(a.path)}</small>
            <p title={a.detail}>{a.detail || t("Waiting for output…","출력 대기 중…")}</p>
            <small>{t("Started","시작")} {new Date(a.created).toLocaleTimeString()} · {now-a.time<60000 ? t("Just now","방금 활동") : Math.floor((now-a.time)/60000)+t("m since activity","분 전 활동")}</small>
            <footer><button onClick={()=>go(a)}>{t("Open","열기")} ↗</button>
              {scan && <button onClick={()=>open(a.path,a,true)}>{t("Tree changes","작업본 변경")} {scan.files.length}</button>}
              {a.kind==="terminal" && done ? <button disabled={busy} onClick={()=>void control(a)}>{t("Restart","재시작")}</button> :
                (a.kind==="terminal" || a.state==="running") && <button onClick={()=>setConfirm(a)}>{t("Stop","중지")}</button>}
            </footer>
          </article>;
        })}</div>
      </>}
      {tab==="changes" && <>
        <p>{t("Shared paths may conflict. L shows local changed lines, or branch changes for clean files.","같은 파일을 변경한 작업본입니다. L은 각 작업본의 미커밋 변경 줄이며, 없으면 브랜치 변경 줄입니다. 병합 전에 비교하세요.")}</p>
        {riskRows}
        {groups.map(g=><div className="ah-row" key={g.repoPath+g.group}><strong>{g.group} · {g.members.length}</strong>
          <button onClick={()=>compare(g)}>{t("Test, rank & merge","검사·순위·병합")}</button></div>)}
        {scans.map(s=><div key={s.tree.path} className="ah-row">
          <strong>{branch(s.tree.path)}</strong><small>{s.files.length} {t("files","개 파일")}{s.partial?" + ?":""}</small>
          <button onClick={()=>open(s.tree.path,undefined,true)}>{t("Review","변경 검토")}</button>
          <button onClick={()=>work.inspect(s.tree.path,"checks")}>{t("Check changes","변경 검사")}</button>
          {s.tree.repo.worktrees.length>1 && <button onClick={()=>pick(s.tree)}>{t("Pick changes","선택 병합")}</button>}
        </div>)}
        {!scans.length && <p>{t("Open a Git project to compare changes.","Git 프로젝트에서 변경 내용을 비교할 수 있어요.")}</p>}
      </>}
      {tab==="history" && <>
        <p>{t("Recent session states on this PC. Open a session or inspect its worktree.","이 PC에서 관찰한 최근 세션 상태입니다. 세션이나 현재 작업본을 다시 열 수 있어요.")}</p>
        {history.map((h,i)=>{
          const a=agents.find(a=>a.key===h.key && a.path===h.path);
          return <div className="ah-row" key={i}><small>{new Date(h.time).toLocaleString()}</small>
            <strong>{h.engine} · {a?.title || h.key.slice(-7)}</strong><span data-state={h.state}>{labels[h.state as State]}</span>
            <button onClick={()=>open(h.path,a,!a)}>{branch(h.path)} ↗</button></div>;
        })}
        {!history.length && <p>{t("No events yet.","표시할 기록이 없습니다.")}</p>}
      </>}
      {tab==="usage" && <>
        <p>{t("Only explicit Total tokens and Total cost (USD) from terminal output. Missing data is excluded. Check your provider for billing.",
          "터미널이 명시한 Total tokens와 Total cost(USD)만 합산합니다. 미제공 값은 제외하며 실제 청구액은 제공사에서 확인하세요.")}</p>
        {usage.length>0 && <h2>{usage.some(a=>a.tokens!=null) ? usage.reduce((n,a)=>n+(a.tokens??0),0).toLocaleString()+" tokens" : "—"} · {usage.some(a=>a.usd!=null) ? "$"+usage.reduce((n,a)=>n+(a.usd??0),0).toFixed(4):"—"}</h2>}
        {visible.map(a=><div className="ah-row" key={a.key}><strong>{a.engine} · {a.title}</strong>
          <span>{a.tokens?.toLocaleString() ?? "—"} tokens</span><span>{a.usd!=null?"$"+a.usd:"—"}</span></div>)}
        {!usage.length && <p>{t("No reported usage.","보고된 사용량이 없습니다.")}</p>}
      </>}
    </div>}
    {dialog==="launch" && <Sheet title={simple?t("New task","새 작업"):t("New agent","새 에이전트")} close={()=>setDialog(null)}>
      {simple ? <select aria-label={t("Work in","작업 위치")} value={ws.activeWorktreePath ?? ""}
        onChange={e=>ws.setActiveWorktreePath(e.target.value)}>
        {trees.map(w=><option key={w.path} value={w.path}>{branch(w.path)}</option>)}
      </select> : <p>{branch(ws.activeWorktreePath!)}</p>}
      {!ordersFirst && <button className="desk-item" onClick={()=>{setDialog(null);newChat();}}>
        {simple && <MessageSquare size={16}/>}{simple?t("Chat with one AI","AI와 대화하기"):t("New chat · Choose an engine before sending","새 채팅 · 보내기 전에 엔진 선택")}</button>}
      {(current.isGit || ordersFirst) && <button className="desk-item" onClick={()=>{setDialog(null);parallel();}}>{simple && <GitBranch size={16}/>}{ordersFirst ? t("New order","새 주문") : simple?t("Divide work among multiple AIs","여러 AI에게 나눠 맡기기"):t("Parallel agents in isolated worktrees","병렬 실행 · 작업본 분리")}</button>}
      {window.ide.computer && current.isGit && <button className="desk-item" onClick={()=>desktop({op:"create",path:ws.activeWorktreePath!})}>
        <MonitorPlay size={16}/>{simple?t("Use a separate computer","독립 컴퓨터에서 작업하기"):t("Live view · Separate Linux computers","라이브 뷰 · 독립된 Linux 컴퓨터에서 작업")}</button>}
      <details className="home-terminal" open={!simple}>
      <summary>{t("Open a terminal","터미널 열기")}</summary>
      <small>{t("Start a terminal here. Sessions in the same folder share files.","현재 폴더에서 터미널을 시작합니다. 같은 폴더의 세션은 파일을 공유합니다.")}</small>
      {AGENT_PRESETS.filter(p=>!ordersFirst || p.id==="shell").map(p=><button key={p.id} className="desk-item" onClick={()=>launch(p.id)}>{p.label}</button>)}
      </details>
    </Sheet>}
    {dialog==="brief" && <Sheet title={current.name+" · "+t("Project brief","프로젝트 지침")} close={()=>setDialog(null)}>
      <p>{t("Saved on this PC. Avoid secrets. Instructions do not enforce file permissions.","이 PC에 저장됩니다. 비밀 정보는 빼주세요. 지침으로 파일 접근을 강제할 수는 없습니다.")}</p>
      <textarea rows={9} maxLength={4000} placeholder={t("Goals, conventions, protected paths, decisions","목표, 개발 원칙, 보호 경로, 최근 결정")} value={brief.text} onChange={e=>setBrief({...brief,text:e.target.value})}/>
      <label><input type="checkbox" checked={brief.enabled} onChange={e=>setBrief({...brief,enabled:e.target.checked})}/>
        {t("Include in project chat, parallel prompts and workflow agents","이 프로젝트 채팅·병렬 요청·워크플로 에이전트에 포함")}</label>
      <button className="preset-btn primary" onClick={()=>{
        ws.setLedger(l=>({...l,briefs:{...l.briefs,[current.path]:{text:brief.text.trim(),enabled:!!brief.text.trim() && brief.enabled}}}));
        setDialog(null);
      }}>{t("Save","저장")}</button>
    </Sheet>}
    {confirm && <Sheet title={t("Stop session?","세션을 중지할까요?")} close={()=>setConfirm(undefined)}>
      <p>{confirm.title} · {branch(confirm.path)}</p>
      <p>{confirm.kind==="terminal"?t("This closes the terminal and stops its process.","터미널과 실행 중인 프로세스를 종료합니다."):t("Cancel this turn.","현재 응답 생성을 취소합니다.")}</p>
      <button className="preset-btn" disabled={busy} onClick={()=>void control(confirm)}>{t("Stop","중지")}</button>
    </Sheet>}
  </section>;
}
