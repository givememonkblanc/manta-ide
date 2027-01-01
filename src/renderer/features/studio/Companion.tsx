import { useEffect, useState, type ReactNode } from "react";
import { CircleHelp, Play, ClipboardCheck } from "lucide-react";
import type { RepoState, WorktreeInfo, ChatThread } from "../../../shared/types";
import { nextAction } from "../../../shared/handoff";
import { checkPassed } from "../../../shared/check";
import { useWork } from "./Work";
import { lastCommand, runProjectCheck, useLastCheck } from "./checkHistory";
import type { useWorkspaceState } from "../../hooks/useWorkspaceState";
import { Sheet } from "../desk/DeskRail";
import { diagnosis, intent, localAddress, plainOutput, profile } from "./projectAnalysis";
import type { Trial } from "./guided";

function Extra({fold,label,children}:{fold:boolean;label:string;children:ReactNode}) {
  return fold ? <details className="work-details"><summary>{label}</summary><div>{children}</div></details> : <>{children}</>;
}

type Page="overview"|"launch"|"report"|"guide"|"checks"|"protect";
interface Props {
  repo:RepoState; tree:WorktreeInfo; trial?:Trial; ko:boolean; basic:boolean; blocked:boolean;
  ws:ReturnType<typeof useWorkspaceState>; threads:ChatThread[];
  act:(id:"safe"|"visual"|"templates"|"monitor"|"changes"|"env"|"parallel")=>void;
  preview:(url:string)=>void; resume:(id:string)=>void; ask:(q:string,context:string)=>Promise<void>;
  request?:{path:string;direct?:()=>void;page:Page};
}
async function scan(tree:WorktreeInfo,repo:RepoState) {
  const api=window.ide, path=tree.path;
  const [entries,tasks,env,history,dirty,committed] = await Promise.all([
    api.listDir(path),api.listTasks(path),api.checkEnvironment().catch(()=>null),
    repo.isGit && api.gitLog ? api.gitLog(path,undefined,3).catch(()=>[]) : [],
    repo.isGit ? api.gitStatus(path).catch(()=>null) : null,
    repo.isGit && !tree.isMain ? api.gitBranchChanges(path).catch(()=>null) : [],
  ]);
  const files=entries.map(e=>e.name);
  const raw=files.includes("package.json") ? await api.readFile(path,"package.json").then(r=>r.content).catch(()=>"") : "";
  const info=profile(files,raw,tasks);
  const needsInstall=info.install && (api.hasNodeModules
    ? !await api.hasNodeModules(path)
    : await api.listDir(path,"node_modules").then(items=>!items.length).catch(()=>true));
  const tools=env?.tools.filter(e=>e.id!=="git" && e.found).map(e=>e.label);
  return {...info,needsInstall,tools,history,dirty,committed};
}

export function Companion({repo,tree,ko,basic,blocked,trial,ws,threads,act,preview,resume,ask,request}:Props) {
  const path=tree.path;
  const work=useWork();
  const [draftBlocked,setDraftBlocked]=useState(false);
  const item=work.items.find(i=>i.path===path);
  const t=(en:string,kr:string)=>ko?kr:en;
  const [direct,setDirect]=useState<(()=>void)|undefined>();
  const [page,setPage]=useState<Page>();
  const [data,setData]=useState<Awaited<ReturnType<typeof scan>>>();
  const [refresh,setRefresh]=useState(0);
  const [error,setError]=useState("");
  const [custom,setCustom]=useState<string>();
  const [serverLog,setServerLog]=useState("");
  const receipt=useLastCheck(path);
  const command=custom ?? lastCommand(path);
  const suggested=data?.tests.find(o=>o.command===lastCommand(path))?.command ?? data?.tests[0]?.command ?? "";
  const action=nextAction(tree.head,receipt);
  const simple=basic && !!item;
  const status=action==="check"?t("Check changes","변경 검사"):
    action==="fix"?t("Review failure","실패 확인"):t("Review result","결과 확인");
  const log=page==="launch"?serverLog:receipt?.output ?? "";
  const [busy,setBusy]=useState(false);
  const [q,setQ]=useState("");
  const [url,setUrl]=useState("");
  const [launchIndex,setLaunchIndex]=useState(0);
  const [finished,setFinished]=useState(false);
  const [recent,setRecent]=useState(false);
  const current=threads.filter(th=>th.worktreePath===path).sort((a,b)=>
    (b.messages.at(-1)?.createdAt ?? b.createdAt)-(a.messages.at(-1)?.createdAt ?? a.createdAt));
  const session=ws.sessions.filter(s=>s.worktreePath===path && s.title.startsWith("Manta ▶ ")).at(-1);
  const active=session?.running ? session : undefined;
  const copy=trial?.path===path && trial.branch===tree.branch;
  const titles={overview:t("Project overview","프로젝트 분석"),launch:t("Run project","프로젝트 실행"),
    report:t("Work report","작업 보고서"),guide:t("Manta guide","만타 가이드"),checks:t("Run checks","검사 실행"),
    protect:t("Where should we make changes?","어디에서 수정할까요?")};
  const open=(p:Page)=>{
    setDraftBlocked(false);setError("");setPage(p);setRefresh(v=>v+1);
    if(p==="report") setRecent(false);
    if(p==="report" || p==="overview" || p==="checks") void ws.refreshRepos();
  };
  const close=()=>{if(!busy){setPage(undefined);setDirect(undefined);}};
  const go=(id:Parameters<Props["act"]>[0])=>{close();act(id);};
  useEffect(()=>{
    if (request?.path===path) {setDirect(()=>request.direct);open(request.page);}
  },[request]);
  useEffect(()=>{
    let live=true;
    void scan(tree,repo).then(d=>{if(live){setData(d);setLaunchIndex(0);}})
      .catch(e=>{if(live)setError(String(e));});
    return ()=>{live=false;};
  },[path,tree.head,refresh]);
  useEffect(()=>window.ide.onChatEvent(e=>{
    if(e.type==="turn-done" && e.thread?.worktreePath===path) {
      setRecent(true);setRefresh(v=>v+1);void ws.refreshRepos();
    }
  }),[path]);
  useEffect(()=>{
    setUrl("");
    if(!session)return;
    let live=true;
    const read=async()=>{
      const text=await window.ide.getTerminalBuffer(session.id).then(r=>r.buffer).catch(()=>"");
      if (!live) return;
      const addr=localAddress(text);
      if(addr && session.running)setUrl(addr);
      setServerLog(plainOutput(text).slice(-2800));
    };
    void read();
    if(!session.running)setFinished(true);
    const timer=session.running && page==="launch" ? setInterval(read,1500) : undefined;
    return ()=>{live=false;clearInterval(timer);};
  },[session?.id,session?.running,page==="launch"]);
  const launch=data?.launch[launchIndex];
  const run=async(fn:()=>Promise<void>)=>{
    setBusy(true);setError("");
    if(page==="launch")setServerLog("");
    try { await fn(); }
    catch(e){setError(String(e));}
    finally {setBusy(false);setRefresh(v=>v+1);void ws.refreshRepos();}
  };
  const start=(install:boolean)=>run(async()=>{
    if (!launch || !data || active || blocked) return;
    setFinished(false);
    if(install && data.install){
      const r=await window.ide.runCheck(path,data.install);
      if(!checkPassed(r)){setServerLog(r.output);throw Error(t("Installation failed","패키지 설치 실패"));}
    }
    const s=await window.ide.runTask(path,{...launch,name:"Manta ▶ "+launch.name},true);
    ws.selectCreatedSession(s);
    // A missing executable can exit before the renderer registers the PTY.
    const snapshot=await window.ide.listTerminals();
    if(!snapshot.find(o=>o.id===s.id)?.running) await ws.loadInitial();
  });
  const check=(command:string)=>run(async()=>{
    if (blocked || !command.trim()) return;
    await runProjectCheck(path,tree.head,command.trim());
    setCustom(undefined);
    setPage("report");
  });
  const finish=()=>{
    if (document.querySelector(".code-editor")) {
      setError(t("Finish editing first.","파일 편집을 먼저 마쳐 주세요."));
      return;
    }
    work.finish(path);
    go("changes");
  };
  const changed=[...new Set([...(data?.dirty ?? []),...(data?.committed ?? [])].map(f=>f.path))];
  const resumeChat=current.find(th=>th.messages.length);
  const hint=!repo.isGit?t("Edits are saved in this folder","수정한 내용은 이 폴더에 바로 저장됩니다.") :data?.invalid?t("Check package.json","package.json 형식을 확인하세요.") :
    data?.needsInstall?t("Dependencies may be missing","패키지 설치가 필요할 수 있어요.") :
    tree.isMain && tree.dirtyCount?t("Save pending edits before creating a safe copy","원본 변경을 먼저 저장하면 안전 작업본을 만들 수 있어요.") :
    copy?t("Verify changes before applying","작업본에서 수정한 뒤 검사·적용을 선택하세요.") :
    tree.isMain?t("Use a safe copy to protect the original","원본을 보호하려면 안전 작업본에서 시작하세요.") :
    t("Working on a separate branch","독립 작업본에서 작업 중입니다.");
  const route=intent(q);
  const tips={
    launch:t("Review the detected command, then start the server. Open its local address in Preview.","실행 명령을 확인하고 서버를 시작하세요. 주소가 감지되면 미리보기를 열 수 있어요."),
    restore:trial?.undo?t("Open Restore to undo the last local application.","복원에서 마지막으로 적용한 변경을 되돌릴 수 있어요."):
      t("No recorded safe merge. Inspect your changes before editing.","복원 가능한 안전 적용 기록이 없어요. 변경 목록을 먼저 확인하세요."),
    safe:t("Start with a separate copy or edit the current folder directly.","별도 작업본을 만들거나 현재 폴더에서 직접 수정할 수 있어요."),
    checks:t("Choose a test or build defined by this project.","프로젝트에서 찾은 테스트나 빌드를 선택하세요."),
    visual:t("Use two running local URLs or compare screenshots.","두 로컬 서버 주소 또는 스크린샷 두 장을 비교하세요."),
    parallel:t("Give the same prompt to multiple agents and compare their worktrees.","여러 AI에게 같은 요청을 보내고 작업본별 결과를 비교하세요."),
    resume:resumeChat?.title ?? data?.history[0]?.subject ?? t("Check your project history.","최근 프로젝트 기록을 확인하세요."),
    report:t("Review changed files and your last check before applying.","변경 파일과 마지막 검사 결과를 확인하세요."),
    overview:t("See your project setup or ask the AI for specific steps.","프로젝트 구성을 먼저 확인하거나 AI에게 구체적인 방법을 물어보세요."),
  };
  const answer=()=>{
    if(route==="resume" && resumeChat){close();resume(resumeChat.id);}
    else if(route==="restore")go(trial?.undo?"safe":"changes");
    else if(route==="safe")open("protect");
    else if(route==="visual"||route==="parallel")go(route);
    else open(route==="resume"?"overview":route);
  };
  const actions={resume:resumeChat?t("Resume chat","이전 대화 이어서"):titles.overview,
    launch:titles.launch,report:titles.report,visual:t("Compare","화면 비교"),safe:t("Choose workspace","수정 위치 선택"),
    checks:titles.checks,overview:titles.overview,parallel:t("Start multiple agents","여러 AI에게 맡기기"),
    restore:trial?.undo?t("Restore","복원 열기"):t("Review changes","변경 확인")};
  return <>
    <div className={"guide-strip companion"+(basic?"":" compact")}>
      <button onClick={()=>open("overview")} title={titles.overview}>{repo.name}{(data?.stack || repo.isGit) && " · "+(data?.stack || tree.branch)}</button>
      {item ? <>
        <span title={path}>{item.recent[0].source.name} → {item.recent[0].file}</span>
        {!basic && <button aria-pressed={!receipt} onClick={()=>open("checks")}>{receipt?t("Recheck","다시 검사"):t("Check changes","변경 검사")} →</button>}
      </> : basic && <span>{hint}</span>}
      <button onClick={()=>open("launch")}><Play size={13}/>{active?t("Running","실행 중"):t("Run","실행하기")}</button>
      <button aria-pressed={recent || simple} onClick={()=>open(simple && action==="check"?"checks":"report")}>
        <ClipboardCheck size={14}/>{simple?status:recent?t("New report","새 보고서"):titles.report}</button>
      <button onClick={()=>open("guide")}><CircleHelp size={14}/>{titles.guide}</button>
    </div>
    {page && <Sheet title={titles[page]} locked={busy} close={close}>
      <div className="companion-panel">
        <small>{repo.name} / {tree.branch} · {tree.head}</small>
        {busy && <p role="status">{t("Working…","처리 중입니다…")}</p>}
        {error && <p role="alert">{error}<br/>{diagnosis(error+log,ko)}</p>}
        {item && (page==="report" || page==="checks") && <Extra fold={basic}
          label={t("Applied changes","가져온 변경")+" · "+new Set(item.recent.map(e=>e.file)).size+t(" files","개 파일")}>
          {!basic && <strong>{t("Recently applied here","이 작업본에 가져온 변경")}</strong>}
          {(!simple || page!=="checks") && <small>{path}</small>}
          {item.recent.map(({source,file},i)=>
            <button key={i} disabled={busy} onClick={()=>{
              if(work.resume(path,{source,file}))close();
              else setError(t("Check the source worktree and any open drafts.","원래 작업본이 있는지, 편집 중인 파일이나 초안이 남았는지 확인하세요."));
            }}>
              {source.name} → {file} · {t("Revisit","다시 검토")}</button>)}
        </Extra>}
        {page==="overview" && <>
          <strong>{data?.stack || t("Project files","프로젝트 파일")}</strong>
          <p>{hint}</p>
          <p>{repo.isGit?"Git · "+tree.dirtyCount+t(" pending files","개 파일 변경"):t("Folder without Git","Git이 연결되지 않은 폴더")}</p>
          <p>{t("Detected AI tools","감지된 AI 도구")} · {data?.tools?.join(", ") || t("None detected","확인되지 않음")}</p>
          <button onClick={()=>go("env")}>{t("Check tools","설치 환경 확인")}</button>
          {data?.history.map(h=><p key={h.hash}>{h.date.slice(0,10)} · {h.subject}</p>)}
          {resumeChat && <button onClick={()=>{close();resume(resumeChat.id);}}>{t("Resume","이어서 작업")} · {resumeChat.title}</button>}
          <button onClick={()=>open("launch")}>{launch?.command ?? titles.launch}</button>
          <button onClick={()=>open("checks")}>{titles.checks} · {data?.tests.length ?? 0}</button>
          <button onClick={()=>go("monitor")}>{t("Worktrees and sessions","작업본과 세션 확인")}</button>
          <button onClick={()=>open("overview")}>{t("Rescan","다시 분석")}</button>
        </>}
        {page==="protect" && <>
          <p>{t("Your draft stays here. A safe copy starts from the saved original; direct editing uses this folder.","초안을 유지합니다. 안전 작업본은 저장된 원본에서 시작하고, 직접 수정하면 현재 폴더가 바뀝니다.")}</p>
          {tree.isMain && !!tree.dirtyCount && <button onClick={()=>go("changes")}>{t("Save original changes first","먼저 원본 변경 확인하기")}</button>}
          {repo.isGit && <button onClick={()=>go("safe")}>{t("Open safe development","안전 개발 열기")}</button>}
          {direct && <button onClick={()=>{close();direct();}}>{t("Send request in the original","원본에서 바로 요청 보내기")}</button>}
          <button onClick={close}>{t("Keep editing here","현재 폴더에서 계속 작성")}</button>
        </>}
        {page==="launch" && <>
          {active ? <>
            <p>{active.title} · {url || t("Waiting for a local URL","로컬 서버 주소를 기다리는 중입니다.")}</p>
            {url && <button onClick={()=>{close();preview(url);}}>{t("Open preview","미리보기 열기")}</button>}
            <button disabled={busy} onClick={()=>void run(()=>ws.closeSession(active.id))}>{t("Stop server","실행 중지")}</button>
          </> : launch ? <>
            {finished && <p>{t("Process ended. Check output below.","프로세스가 종료됐습니다. 아래 출력을 확인하세요.")}</p>}
            <select aria-label={titles.launch} value={launchIndex} disabled={busy} onChange={e=>setLaunchIndex(+e.target.value)}>
              {data?.launch.map((a,i)=><option key={i} value={i}>{a.command}</option>)}
            </select>
            <p>{t("Project scripts run on this computer. Only run trusted projects.","선택한 프로젝트의 스크립트를 이 PC에서 실행합니다. 신뢰하는 프로젝트에서만 진행하세요.")}</p>
            {data?.needsInstall && <p>{t("No local packages detected.","설치된 패키지를 찾지 못했습니다.")}</p>}
            {data?.install && <button disabled={busy||blocked} onClick={()=>void start(true)}>{t("Install and run","설치하고 실행")} · {data.install} → {launch.command}</button>}
            <button disabled={busy||blocked} onClick={()=>void start(false)}>{t("Run now","바로 실행")} · {launch.command}</button>
          </> : <p>{t("No launch command found. Define dev or start in package.json or manta.json.","실행 명령을 찾지 못했습니다. package.json 또는 manta.json에 dev 또는 start를 등록하세요.")}</p>}
          {blocked && <p>{t("Use the orders menu to run tasks.","주문 메뉴에서 작업을 시작하세요.")}</p>}
          {!active && <button disabled={busy} onClick={()=>{setQ(t("How do I start this project?","이 프로젝트를 어떻게 실행해?"));open("guide");}}>{titles.guide}</button>}
        </>}
        {page==="checks" && <>
          {simple && <small>{path}</small>}
          <p>{blocked ? t("Use the orders menu to run tasks.","주문 메뉴에서 검사를 실행하세요.") :
            t("Only run commands you trust on this PC.","이 PC에서 실행할 명령을 확인하세요.")}</p>
          {data && !suggested && data.stack.includes("Node.js") && <p>{t("No runnable project check found. Check your package manager or enter a command below.","실행할 수 있는 검사 스크립트가 없어요. 패키지 관리자를 확인하거나 아래에 명령을 입력하세요.")}</p>}
          {simple && suggested && <button className="work-continue" disabled={busy||blocked||!suggested.trim()}
            onClick={()=>void check(suggested)}>{t("Run check","검사 실행")} · {suggested}</button>}
          <Extra fold={simple && !!suggested} label={t("Other commands and tools","다른 명령 및 도구")}>
          {data?.tests.filter(task=>!simple || task.command!==suggested).map((task,i)=><button disabled={busy||blocked} key={i} onClick={()=>void check(task.command)}>{task.command}</button>)}
          <label>{t("Custom command in this worktree","이 작업본에서 직접 검사")}<input className="compare-check-input"
            value={command} disabled={busy||blocked} spellCheck={false} placeholder="npm test"
            onChange={e=>setCustom(e.target.value)}/></label>
          <button className={simple && !suggested?"work-continue":""} disabled={busy||blocked||!command.trim()} onClick={()=>void check(command)}>{t("Run command","입력한 명령 실행")}</button>
          {!data?.tests.length && <button disabled={busy} onClick={()=>{setQ(t("How do I add regression tests?","이 프로젝트에 회귀 테스트를 어떻게 추가해?"));open("guide");}}>{t("Help me set up tests","테스트 설정 도와줘")}</button>}
          <button disabled={busy} onClick={()=>go("templates")}>{t("Automation templates","자동화 템플릿")}</button>
          </Extra>
          {simple && <button disabled={busy} onClick={()=>open("report")}>{t("View work report","작업 보고서 보기")}</button>}
        </>}
        {page==="report" && <>
          {receipt ? <p>{t("Last check","마지막 검사")} · {receipt.command} · {receipt.passed?t("Passed","통과"):t("Failed","실패")} · {receipt.duration} ms
            <br/>{new Date(receipt.time).toLocaleString()} · {receipt.head}
            {receipt.head!==tree.head ? t(" · Commit changed. Recheck."," · 커밋이 바뀌었습니다. 다시 검사하세요.") :
              data?.dirty?.length?t(" · Recheck if files changed since then."," · 이후 파일을 수정했다면 다시 검사하세요."):""}</p> :
            <p>{t("No checks recorded in this session.","이번 세션에 기록된 검사가 없습니다.")}</p>}
          {receipt && !receipt.passed && (!simple || action==="fix") && <>
            <p>{diagnosis(log,ko)}</p>
            {work.draftFix && <button className="work-continue" onClick={()=>{
              const files=[...new Set(item?.recent.map(e=>e.file) ?? changed)].slice(0,8);
              const text=[
                t("Investigate the failed check in this worktree. Preserve existing changes and propose a minimal fix.",
                  "현재 작업본에서 검사 실패 원인을 찾아주세요. 기존 변경을 유지하고 필요한 부분만 수정하는 방법을 제안해 주세요."),
                t("Failed command","실패한 검사")+" · "+receipt.command,
                files.length?t("Related files","관련 파일")+" · "+files.join(", "):"",
              ].filter(Boolean).join("\n");
              if (work.draftFix?.(path,text)) close();
              else setDraftBlocked(true);
            }}>{t("Draft a fix request in chat","채팅에 수정 요청 초안 작성")}</button>}
            {draftBlocked && <p role="alert">{t("Finish editing or clear the current draft first.","파일 편집을 마치거나 기존 채팅 초안을 먼저 정리해 주세요.")}</p>}
          </>}
          {simple && action==="finish" && (copy && !trial?.undo ?
            <button className="work-continue" onClick={()=>go("safe")}>{t("Continue in safe development","안전 작업본 적용 준비")} →</button> :
            <button className="work-continue" onClick={finish}>{t("Finish review and open Git changes","검토 마치고 Git 변경 열기")} →</button>)}
          {(!simple || action!=="finish") && <button onClick={()=>open("checks")}>{titles.checks}</button>}
          <Extra fold={simple && !!receipt} label={t("Files, output and more actions","변경 파일 · 로그 · 기타 작업")}>
          <strong>{t("Working changes and branch changes","미커밋 변경과 원본 대비 변경")} · {changed.length}</strong>
          {(!repo.isGit || !data?.dirty || !data?.committed) && <p>{t("Some Git results are unavailable.","일부 Git 정보를 확인할 수 없습니다.")}</p>}
          {data?.history[0] && <p>{t("Latest commit","최근 저장")} · {data.history[0].subject}</p>}
          {changed.length>0 && <pre>{changed.join("\n")}</pre>}
          {current.find(c=>c.messages.at(-1)?.role==="assistant")?.messages.slice(-1).map(m=>
            <p key={m.id}>{t("Latest AI response","최근 AI 응답")} · {(m.error||m.content).slice(0,450)}</p>)}
          {simple && action==="finish" && <button onClick={()=>open("checks")}>{t("Recheck","다시 검사")}</button>}
          {item && (!simple || action!=="finish" || (copy && !trial?.undo)) && <button onClick={finish}>{t("Finish review and open Git changes","검토 마치고 Git 변경 열기")}</button>}
          <button onClick={()=>go("changes")}>{t("Inspect changes","코드 변경 확인")}</button>
          <button onClick={()=>go("visual")}>{t("Compare screens","화면 비교")}</button>
          {trial && <button onClick={()=>go("safe")}>{trial.undo?t("Restore","복원 열기"):t("Verify and apply","검사·적용 열기")}</button>}
          {log && <pre>{log}</pre>}
          </Extra>
        </>}
        {page==="guide" && <>
          <p>{t("Get local suggestions as you type. Only Ask AI sends a question.","입력하면 바로 관련 기능을 추천합니다. AI에게 묻기를 누르면 질문, 기술 구성, 작업 이름을 보냅니다.")}</p>
          <input className="compare-check-input" value={q} onChange={e=>setQ(e.target.value)} placeholder={t("What do you need?","어떤 도움이 필요하세요?")}/>
          <div className="suggestions">{(ko?["어떻게 실행해?","이전 작업","복원 방법","여러 AI 동시에"]:["Run project","Resume","Restore","Multiple agents"]).map(v=>
            <button key={v} onClick={()=>setQ(v)}>{v}</button>)}</div>
          <p>{tips[route]}</p>
          <button onClick={answer}>{actions[route]}</button>
          <button disabled={!q.trim()||blocked||busy} onClick={()=>void run(async()=>{
            await ask(q.trim(),[t("Answer as the Manta IDE guide. Give instructions only. Do not edit or execute commands.",
              "Manta IDE 사용 가이드로 간단히 답하세요. 설명만 하고 파일 수정이나 명령 실행은 하지 마세요."),
              "Manta: Basic/Advanced, Safe development → copy → verify → apply → restore, Compare screens, Automate → graph, Run → preview, Work report.",
              data?.stack,launch?.name,data?.tests.map(v=>v.name).join(", ")].join("\n"));
            setPage(undefined);
          })}>{t("Ask AI in a new Plan chat","새 읽기 전용 대화에서 AI에게 묻기")}</button>
        </>}
        {page==="launch" && finished && !active && session?.exitCode!==0 && <p>{diagnosis(serverLog,ko)}</p>}
        {log && page==="launch" && <pre>{log}</pre>}
      </div>
    </Sheet>}
  </>;
}
