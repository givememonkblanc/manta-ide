import { control, useSharing } from "../delivery/shareSession";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { MonitorPlay, PanelsTopLeft, ShieldCheck, Columns2, Activity, Boxes, ChevronDown, GitBranch, GitCompareArrows, LayoutPanelLeft, Plus, Workflow, X } from "lucide-react";
import { checkPassed, formatDuration } from "../../../shared/check";
import type { FanoutGroup } from "../../../shared/fanout";
import type { useWorkspaceState } from "../../hooks/useWorkspaceState";
import { Sheet } from "../desk/DeskRail";
import { spaceId, fresh, importSpace, manifest, steps, type Layout, type Space, type Step } from "./book";

import { GraphPanel } from "./GraphPanel";

import { Companion } from "./Companion";
import { runProjectCheck } from "./checkHistory";
import { SafePanel, getTrial, trialKey } from "./SafePanel";
import { VisualCompare } from "./VisualCompare";
import { templates } from "./guided";
import type { Graph } from "./graph";

type Book = { id: string; spaces: Space[] };
import { History, Code2 } from "lucide-react";

type Panel = "tools" | "safe" | "visual" | "templates" | "spaces" | "monitor" | "flow" | "layout" | "compare";
interface Props {
  portal?:()=>void;
  history:boolean; showHistory:()=>void; live:boolean; toggleLive:()=>void; hub:boolean; toggleHub:()=>void; editor:()=>void; attention:number; flowSignal:number; brief:string;
  request?:{path:string;direct?:()=>void;page:"protect"|"checks"|"overview"|"guide"|"report"};
  threads:import("../../../shared/types").ChatThread[];
  ask:(text:string,context:string)=>Promise<void>; env:()=>void; resume:(id:string)=>void; preview:(url:string)=>void;
  basic:boolean; toggleMode:()=>void; chatting:boolean;
  book: Book; setBook: Dispatch<SetStateAction<Book>>; space: Space; change: (patch: Partial<Space>) => void;
  ws: ReturnType<typeof useWorkspaceState>; ko: boolean; ordersFirst: boolean; scheduled: boolean;
  layout: Layout; arrange: (layout: Layout) => void; groups: FanoutGroup[];
  statuses: ReadonlyMap<string, string>; create: () => void; add: () => void;
  compare: (g: FanoutGroup) => void; resetTarget: (url?: string) => void;
}

export function Studio({ portal,history,showHistory,live,toggleLive,hub,toggleHub,editor,attention,flowSignal,brief,request,threads,ask,env,resume,preview,basic, toggleMode, chatting, book, setBook, space, change, ws, ko, layout, arrange, groups, statuses,
  ordersFirst, create, add, compare, resetTarget, scheduled }: Props) {
  const t = (en: string, kr: string) => ko ? kr : en;
  const share=useSharing();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [drag, setDrag] = useState<number | null>(null);
  const [draft,setDraft]=useState<Graph>();
  const [,refreshTrial]=useState(0);
  const [graphMode, setGraphMode] = useState(true);
  const [running, setRunning] = useState(false);
  useEffect(()=>{
    if (flowSignal) {setGraphMode(true);setDraft(undefined);setPanel("flow");}
  },[flowSignal]);
  const [checking, setChecking] = useState(false);
  const [last, setLast] = useState<{ id: string; path: string; message: string } | null>(null);
  const all = space.id === "all";
  const label = (s: Space) => s.id === "all" ? t("All folders","모든 폴더") : s.name;
  const close = () => { setDraft(undefined); setPanel(null); setError(""); setName(""); };
  const trees = ws.repos.flatMap(repo => repo.worktrees.map(w => ({ ...w, repo })));
  const active = trees.find(w => w.path === ws.activeWorktreePath);
  const trial=active && getTrial(active.repo);
  const inCopy=trial && active?.path===trial.path && active.branch===trial.branch;
  const presets=templates(ws.tasks,active?.repo.worktrees.filter(w=>w.path!==active.path && w.branch).map(w=>w.branch) ?? []);
  const titles = { tools:t("Tools","도구"), safe:t("Safe development","안전 개발"), visual:t("Compare screens","화면 비교"),
    templates:t("Automation templates","자동화 템플릿"), spaces: basic?t("Folder groups","폴더 모음"):t("Workspaces","워크스페이스"), monitor: t("Monitor","관제"),
    flow: t("Workflow","워크플로"), layout: t("View","보기"), compare: t("Compare","비교") };
  const safe = () => {
    if (document.querySelector(".code-editor") || document.querySelector<HTMLTextAreaElement>(".chat-textarea")?.value ||
      document.querySelector(".chat-attach-strip")) {
      setError(t("Finish editing or clear the draft first.","파일 편집을 마치거나 채팅 초안을 비워 주세요."));
      return false;
    }
    return true;
  };
  const activate = (s: Space, spaces = book.spaces) => {
    if (!safe()) return;
    if (scheduled) { setError(t("Stop scheduled checks first.","먼저 반복 검사를 중지해 주세요.")); return; }
    setBook({ id: s.id, spaces });
    arrange(s.layout ?? { left:true, right:window.innerWidth >= 1060, dockLeft:false, sidebar:252, inspector:380,
      mode:"chat", tab:"changes", split:"horizontal" });
    ws.setActiveWorktreePath(s.focus);
    resetTarget(s.preview);
    close();
  };
  const select = (path: string) => {
    if (path !== active?.path && !safe()) return false;
    editor(); ws.setActiveWorktreePath(path);
    close();
    return true;
  };
  const download = (template: boolean) => {
    if (space.graph?.some(n=>n.kind==="agent") && !confirm(t("This export includes agent requests. Continue?",
      "내보낼 파일에 에이전트 요청 문구가 포함됩니다. 계속할까요?"))) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([manifest({ ...space, name:label(space) }, ws.catalog, template)],
      { type:"application/json" }));
    a.download = label(space).replace(/[^\w가-힣.-]/g,"_") + (template ? "-template" : "") + ".manta";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  const names: Record<Step,string> = { agents:t("Parallel agents","병렬 실행"), test:t("Test task","테스트 실행"),
    compare:titles.compare, review:t("Review changes","변경 검토"), files:t("Files","파일"), preview:t("Preview","미리보기") };
  const test = ws.tasks.find(task => /^(?:(?:cargo|make) )?test$/i.test(task.name));
  const available = (step: Step) => step === "agents" ? !!active?.repo.isGit :
    step === "test" ? !!test && !ordersFirst && !checking : step === "compare" ? !!groups.length : !!active;
  const run = (step: Step) => {
    if (!safe()) return;
    if (step === "test") {
      if (!active || !test || !available(step)) return;
      const target = { id:space.id, path:active.path };
      setChecking(true);
      setLast({ ...target, message:t("Testing…","검사 중…") });
      void runProjectCheck(active.path,active.head,test.command).then(r => {
        const status = r.timedOut ? t("Timeout","시간 초과") : checkPassed(r) ? t("Passed","통과") : t("Failed","실패");
        setLast({ ...target, message:status + " · " + formatDuration(r.durationMs) + "\n" + r.output });
      }).catch(e => setLast({ ...target, message:String(e) })).finally(() => setChecking(false));
      return;
    }
    close();
    if (step === "agents") create();
    else if (step === "compare") setPanel("compare");
    else {editor(); arrange({ ...layout, right:true, tab:step === "review" ? "changes" : step });}
  };
  const move = (i: number, j: number) => {
    const flow = [...space.flow];
    flow.splice(j,0,flow.splice(i,1)[0]);
    change({ flow });
  };
  const showSafe=()=>{
    if (document.querySelector(".code-editor")) {
      setError(t("Finish editing first.","먼저 파일 편집을 마쳐 주세요."));
      return;
    }
    setError(""); void ws.refreshRepos(); setPanel("safe");
  };
  const rename = name.trim();
  const unique = !!rename && !book.spaces.some(s => label(s).toLowerCase() === rename.toLowerCase());
  return <>
    <nav className="studio-bar" aria-label={titles.spaces}>
      <button className="studio-brand" disabled={!ws.ready} onClick={() => basic?toggleHub():setPanel("spaces")} title={basic?t("Tasks","내 작업"):titles.spaces}>
        {basic?<><img src="./manta-icon.png" width={28} height={28} alt=""/><b>Manta</b></>:<Boxes size={17}/>}{!basic && <><strong>{label(space)}</strong><ChevronDown size={14}/></>}
      </button>
      {basic ? <>
        {active && <div className="work-nav">
          <button className="ah-toggle" aria-pressed={hub&&!history} onClick={toggleHub}>
            <PanelsTopLeft size={15}/>{t("Tasks","내 작업")}</button>
          <button className="ah-toggle" aria-pressed={live} onClick={()=>{if(!live)toggleLive();}}>
            <MonitorPlay size={15}/>{t("Live","라이브")}</button>
          <button className="ah-toggle" aria-pressed={history} onClick={showHistory}>
            <History size={15}/>{t("History","기록")}</button>
        </div>}
        <div className="studio-spacer"/>
        <button onClick={()=>setPanel("tools")}>{t("Tools","도구")}<ChevronDown size={13}/></button>
      </> : <>
      {active && <button className="ah-toggle" aria-pressed={hub} title={t("Agent overview","에이전트 관리")} onClick={toggleHub}>
        <PanelsTopLeft size={15}/>{t("Agents","에이전트")}{attention>0 && <b>{attention}</b>}</button>}
      {active && window.ide.computer && <button className="ah-toggle" aria-pressed={live} onClick={toggleLive}>
        <MonitorPlay size={15}/>{t("Live view","라이브 뷰")}</button>}
      <div className="studio-tabs">
        {space.tabs.map(path => {
          const w = trees.find(item => item.path === path);
          if (!w) return null;
          return <div key={path} ref={el => {
            if (el && active?.path === path && el.parentElement) {
              const strip = el.parentElement;
              if (el.offsetLeft < strip.scrollLeft || el.offsetLeft + el.offsetWidth > strip.scrollLeft + strip.clientWidth)
                strip.scrollLeft = el.offsetLeft;
            }
          }} className={active?.path === path ? "chosen" : ""}>
            <button title={path} onClick={() => select(path)}><GitBranch size={13}/>{w.repo.name} / {w.branch || w.head}</button>
            <button aria-label={t("Close tab","탭 닫기")} disabled={space.tabs.length === 1} onClick={() => {
              const tabs = space.tabs.filter(p => p !== path);
              if (path === active?.path && !select(tabs[tabs.length-1])) return;
              change({ tabs });
            }}><X size={12}/></button>
          </div>;
        })}
        <button onClick={add} title={t("Add folder","폴더 추가")}><Plus size={16}/></button>
      </div>
      <button aria-pressed={!!inCopy} disabled={!active} title={titles.safe} onClick={showSafe}>
        <ShieldCheck size={16}/>{trial?.undo?t("Restore","복원"):inCopy?t("Verify & apply","검사·적용"):titles.safe}</button>
      <button title={titles.visual} aria-label={titles.visual} onClick={()=>setPanel("visual")}><Columns2 size={15}/><span>{titles.visual}</span></button>
      <button title={titles.templates} onClick={()=>setPanel("templates")}><Workflow size={15}/>{t("Automate","자동화")}</button>
      {!basic && (["monitor","compare","flow","layout"] as const).map((id,i) => {
        const Icon = [Activity,GitCompareArrows,Workflow,LayoutPanelLeft][i];
        return <button key={id} aria-label={titles[id]} title={titles[id]} disabled={id === "compare" && !groups.length}
          onClick={() => setPanel(id)}><Icon size={15}/><span>{titles[id]}</span></button>;
      })}
      </>}
      {(share.info?.state==="active"||share.info?.state==="starting") && <button className="studio-stop-share"
        title={share.info.url} disabled={share.waiting} onClick={()=>void control("","stop")}>
        {share.info.provider==="private"?"Tailscale":share.info.restricted?t("Email PIN","이메일 인증"):t("Public","공개")} · {share.info.port} · {t("Stop sharing","공유 종료")}
      </button>}
      <select aria-label={t("Interface","화면 모드")} value={basic?"basic":"advanced"} onChange={toggleMode}>
        <option value="basic">{t("Basic","기본 모드")}</option>
        <option value="advanced">{t("Advanced","고급 모드")}</option>
      </select>
    </nav>
    {active && !hub && !live && <Companion key={active.path} repo={active.repo} tree={active} blocked={ordersFirst}
      {...{ko,basic,ws,trial,threads,request,preview,resume,ask}} act={id=>{
        if (id==="env") env();
        else if (id==="changes") {
          if (!document.querySelector(".code-editor")) arrange({...layout,right:true,tab:"changes"});
        } else if (id==="parallel") create();
        else if (id==="safe" && document.querySelector(".code-editor")) setError(t("Finish editing first.","먼저 파일 편집을 마쳐 주세요."));
        else { if(id==="safe") void ws.refreshRepos(); setPanel(id); }
      }}/> }
    {!panel && error && <button className="error-banner" onClick={close}>{error} ×</button>}
    {panel && <Sheet title={titles[panel]} close={() => { if (!running) close(); }} locked={running}>
      {error && <p role="alert">{error}</p>}
      {panel==="tools" && <>
        <button className="desk-item" onClick={()=>setPanel("spaces")}><Boxes size={16}/>{titles.spaces}</button>
        <button className="desk-item" onClick={()=>{close();env();}}><Activity size={16}/>{t("Agent setup","AI 연결 확인")}</button>
        <button className="desk-item" onClick={()=>{close();add();}}><Plus size={16}/>{t("Open folder","폴더 열기")}</button>
        {portal && <button className="desk-item" onClick={()=>{close();portal();}}><PanelsTopLeft size={16}/>{t("Pado · Orders and approvals","Pado · 오더와 결재")}</button>}
        {active && <>
          <small>{active.repo.name} / {active.branch || active.head}</small>
          <button className="desk-item" onClick={showSafe}><ShieldCheck size={16}/>{trial?.undo?t("Restore","복원"):inCopy?t("Verify & apply","검사·적용"):titles.safe}</button>
          <button className="desk-item" onClick={()=>setPanel("visual")}><Columns2 size={16}/>{titles.visual}</button>
          <button className="desk-item" onClick={()=>setPanel("templates")}><Workflow size={16}/>{titles.templates}</button>
          <button className="desk-item" onClick={()=>{close();editor();}}><Code2 size={16}/>{t("Files and terminals","파일·터미널 열기")}</button>
        </>}
      </>}
      {panel==="safe" && active && (active.repo.isGit ?
        <SafePanel {...{ko,trial,close}} repo={active.repo} blocked={ordersFirst || chatting || scheduled} busy={running}
          lock={setRunning} refresh={ws.refreshRepos} visual={()=>setPanel("visual")}
          record={s=>{localStorage.setItem(trialKey(active.repo.path),JSON.stringify(s));refreshTrial(v=>v+1);}}
          open={path=>{
            editor(); ws.setActiveWorktreePath(path);
            arrange({...layout,mode:"chat",left:true});
            close();
          }}/> : <p>{t("Open a Git project with a saved version.","커밋이 있는 Git 프로젝트를 여세요.")}</p>)}
      {panel==="visual" && <VisualCompare ko={ko}/>}
      {panel==="templates" && <>
        <p>{t("Preview a plan before running it. Missing project tasks are disabled.","선택한 뒤 실행 계획을 확인하세요. 필요한 작업이 없으면 비활성화됩니다.")}</p>
        {([
          ["regression",t("Regression test · test","기존 기능 검사 · test")],
          ["quality",t("Quality · lint → test","코드 품질 · 정적 검사 → 테스트")],
          ["release",t("Prepare release · test → build","배포 준비 · 테스트 → 빌드")],
          ["parallel",t("Compare versions · parallel tests","여러 작업본 동시 검사")],
        ] as const).map(([id,title])=><button key={id} className="desk-item" disabled={!presets[id]} onClick={()=>{
          setDraft(presets[id]!);setGraphMode(true);setPanel("flow");
        }}>{title}</button>)}
        <button className="desk-item" onClick={()=>{setGraphMode(true);setPanel("flow");}}>{t("Open saved workflow","저장한 워크플로 열기")}</button>
        <button className="desk-item" disabled={!active?.repo.isGit} onClick={()=>{close();create();}}>{t("Start multiple agents","여러 AI에게 동시에 맡기기")}</button>
      </>}
      {panel === "spaces" && <>
        <p>{t("Group related folders here. Open a folder directly to start coding.","관련 폴더를 한데 모아 둘 수 있어요. 바로 코딩하려면 폴더만 여세요.")}</p>
        <button className="desk-item" onClick={() => { close(); add(); }}>＋ {t("Open a folder","폴더 열기")}</button>
        <div className="studio-list">
          {book.spaces.map(s => <button key={s.id} className="desk-item" disabled={s.id === space.id}
            onClick={() => activate(s)}>{s.id === space.id && "✓ "}{label(s)} · {s.id === "all" ? ws.catalog.length : s.paths.length}</button>)}
        </div>
        <input className="compare-check-input" value={name} maxLength={64} onChange={e => setName(e.target.value)}
          placeholder={t("New group name","새 폴더 모음 이름")}/>
        <div className="desk-options">
          <button disabled={!unique} onClick={() => {
            const s = fresh(rename);
            if (active) {
              s.paths = [active.repo.path];
              s.focus = active.path;
              s.tabs = [active.path];
            }
            activate(s,[...book.spaces,s]);
          }}>{active?t("Group current folder","현재 폴더로 만들기"):t("New empty group","빈 모음 만들기")}</button>
          <button disabled={!unique} onClick={() => {
            const s = { ...space, id:spaceId(), name:rename, paths:ws.repos.map(r => r.path) };
            activate(s,[...book.spaces,s]);
          }}>{t("Duplicate","복제")}</button>
          {!all && <button disabled={!unique} onClick={() => { change({name:rename}); setName(""); }}>{t("Rename","이름 변경")}</button>}
        </div>
        <h3>{t("Folders in this group","이 모음에 표시할 폴더")}</h3>
        <p>{t("Worktrees and sessions are shared. Each space remembers its tabs and layout.",
          "폴더를 빼도 파일과 대화는 남습니다. 탭과 화면 배치는 모음별로 기억해요.")}</p>
        {!all && <div className="studio-list">{ws.catalog.map(r => <label key={r.path} title={r.path}>
          <input type="checkbox" checked={space.paths.includes(r.path)} onChange={e => {
            if (!e.target.checked && active?.repo.path === r.path && !safe()) return;
            change({ paths:e.target.checked ? [...space.paths,r.path] : space.paths.filter(p => p !== r.path) });
          }}/>{r.name} <small>{r.path}</small></label>)}</div>}

        <h3>{t("Share · .manta","공유 · .manta")}</h3>
        <div className="desk-options">
          <button onClick={() => download(false)}>{t("Export","내보내기")}</button>
          <button onClick={() => download(true)}>{t("Template","템플릿 저장")}</button>
          <label className="preset-btn">{t("Import","가져오기")}<input hidden type="file" accept=".manta,.json" onChange={async e => {
            const file = e.target.files?.[0]; e.target.value = "";
            if (!file) return;
            try {
              if (file.size > 65536) throw Error();
              const { space:s, missing } = importSpace(await file.text(),ws.catalog);
              while (book.spaces.some(x => label(x) === s.name)) s.name = s.name.slice(0,54) + "-" + spaceId().slice(0,6);
              activate(s,[...book.spaces,s]);
              if (missing.length) ws.setBannerNotice(t("Link manually: ","직접 연결해 주세요 · ") + missing.join(", "));
            } catch { setError(t("Invalid .manta file","올바른 .manta 파일이 아닙니다.")); }
          }}/></label>
        </div>
        {!all && <button className="desk-item" onClick={() => {
          if (confirm(t("Remove this workspace? Files stay on disk.","워크스페이스를 삭제할까요? 실제 파일은 유지됩니다.")))
            activate(book.spaces[0],book.spaces.filter(s => s.id !== space.id));
        }}>{t("Remove workspace","워크스페이스 삭제")}</button>}
      </>}
      {panel === "monitor" && <>
        <p>{label(space)} · {ws.repos.length} {t("projects","프로젝트")} · {ws.sessions.filter(s => s.running).length} {t("live sessions","실행 중")}</p>
        {trees.map(w => <button className="desk-item" key={w.path} onClick={() => select(w.path)}>
          <b>{w.repo.name} / {w.branch || w.head}</b> · {statuses.get(w.path) ?? "idle"}
          <small>{ws.sessions.filter(s => s.worktreePath === w.path).map(s => s.title).join(" · ")}</small>
        </button>)}
        <div className="desk-options">{(["agents","files","review"] as Step[]).map(step =>
          <button key={step} disabled={!available(step)} onClick={() => run(step)}>{names[step]}</button>)}</div>
      </>}
      {panel === "compare" && groups.map(g => <button key={g.repoPath+g.group} className="desk-item"
        onClick={() => { close(); compare(g); }}>{ws.repos.find(r => r.path === g.repoPath)?.name} / {g.group} · {g.members.length}</button>)}
      {panel === "layout" && <>
        {Object.entries({
          [t("Focus","집중")]: { left:false, right:false, mode:"chat" },
          [t("Develop","개발")]: { left:true, right:true, mode:"terminal", tab:"files" },
          [t("Review","검토")]: { left:false, right:true, tab:"changes", inspector:520 },
          [t("Default","기본")]: { left:true, right:true, mode:"chat", dockLeft:false, sidebar:252, inspector:380 },
        } as Record<string,Partial<Layout>>).map(([title,patch]) => <button key={title} className="desk-item"
          onClick={() => { if (safe()) { editor(); arrange({...layout,...patch}); close(); } }}>{title}</button>)}
        <button className="desk-item"
          onClick={() => { editor(); arrange({...layout,right:true,dockLeft:!layout.dockLeft}); close(); }}>
          {t("Inspector","검토 패널")} → {layout.dockLeft ? t("Right","오른쪽") : t("Left","왼쪽")}</button>
        <div className="desk-options">
          <button onClick={() => { change({custom:layout}); close(); }}>{t("Save layout","현재 배치 저장")}</button>
          <button disabled={!space.custom} onClick={() => { if (space.custom && safe()) { editor(); arrange(space.custom); close(); } }}>{t("Restore layout","저장한 배치 복원")}</button>
        </div>
      </>}
      {panel === "flow" && <div className="desk-options">
        <button disabled={running} aria-pressed={graphMode} onClick={() => setGraphMode(true)}>{t("Graph","그래프")}</button>
        <button disabled={running} aria-pressed={!graphMode} onClick={() => setGraphMode(false)}>{t("Step by step","단계별 실행")}</button>
      </div>}
      {panel==="flow" && draft && graphMode && <button className="desk-item" disabled={running} onClick={()=>{
        if (!space.graph || confirm(t("Replace your saved graph?","저장한 그래프를 교체할까요?"))) {
          change({graph:draft}); setDraft(undefined);
        }
      }}>{t("Save template as workspace graph","이 구성을 워크스페이스 그래프로 저장")}</button>}
      {panel === "flow" && graphMode && (active ?
        <GraphPanel close={close} brief={brief} key={active.path} {...{ko, running, setRunning}} blocked={ordersFirst || checking}
          graph={draft ?? space.graph} save={graph => draft ? setDraft(graph) : change({graph})} root={active.path} repo={active.repo}/> :
        <p>{t("Open a project first.","먼저 프로젝트를 여세요.")}</p>)}
      {panel === "flow" && !graphMode && <>
        <p>{active?.branch} · {t("Reorder nodes and click each step to run it. Review and merge manually.",
          "노드를 옮겨 순서를 정하고 각 단계를 눌러 실행하세요. 검토와 병합은 직접 승인합니다.")}</p>
        {space.flow.map((step,i) => <div className="studio-node" key={i} draggable onDragStart={() => setDrag(i)}
          onDragEnd={() => setDrag(null)} onDragOver={e => e.preventDefault()} onDrop={() => { if (drag !== null) move(drag,i); }}>
          <button className="desk-item" disabled={!available(step)} onClick={() => run(step)}>
            {i+1}. {names[step]} {step === "test" && (test?.command ?? t("(unavailable)","(없음)"))}</button>
          <button disabled={!i} onClick={() => move(i,i-1)}>↑</button>
          <button disabled={i === space.flow.length-1} onClick={() => move(i,i+1)}>↓</button>
          <button onClick={() => change({ flow:space.flow.filter((_,j) => j !== i) })}>×</button>
        </div>)}
        {last?.id === space.id && last.path === active?.path &&
          <pre role="status" style={{ maxHeight:180, overflow:"auto" }}>{last.message}</pre>}
        <select value="" disabled={space.flow.length >= 16} onChange={e => change({ flow:[...space.flow,e.target.value as Step] })}>
          <option value="" disabled>＋ {t("Add step","단계 추가")}</option>
          {steps.map(s => <option key={s} value={s}>{names[s]}</option>)}
        </select>
      </>}
    </Sheet>}
  </>;
}
