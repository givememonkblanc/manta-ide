import { useRef, useEffect, useState, useSyncExternalStore } from "react";
import { ChevronDown, ChevronRight, Route, RefreshCw, Check, X } from "lucide-react";
import { checkPassed } from "../../../shared/check";
import { commands, deliver, gates, missing, type Action, type Options, type Receipt, type Step } from "../../../shared/delivery";
import type { HubProps } from "../agents/AgentHub";
import { available, saveCopy } from "../agents/workPlan";
import { handoff } from "../agents/handoff";
import { invalidateCheck, runProjectCheck } from "../studio/checkHistory";
import { session } from "./session";
import { Cloud } from "./Cloud";
import "./delivery.css";

type Props = Pick<HubProps,"current"|"ws"|"ko"|"page"|"open"|"data"|"pick"> & {
  intent?: {draft:string};
  consumed?: ()=>void;
};

export function Delivery(props: Props) {
  if (typeof window === "undefined" || !window.ide?.deliveryPlan || !props.current.isGit) return null;
  return <Journey key={props.current.path} {...props}/>;
}

function Journey({current,ws,ko,page,open,data,pick,intent,consumed}: Props) {
  const t = (en:string, kr:string) => ko ? kr : en;
  const api = window.ide;
  const root = current.path;
  const flow = session(root);
  const s = useSyncExternalStore(flow.subscribe, flow.read);
  const panel = useRef<HTMLElement>(null);
  const [expanded, expand] = useState(false);
  const [engines, connect] = useState<ReturnType<typeof available>>([]);
  const [watch, monitor] = useState(false);
  const [stopping, stop] = useState(false);
  const history = (ws.ledger.releases ?? []).filter(r => r.root === root);
  const main = current.worktrees.find(w => w.isMain);
  const tree = current.worktrees.find(w => w.path === s.path);
  const copy = data.trees.find(w => w.path === s.path);
  const isolated = !!tree && !tree.isMain && tree.path !== main?.path;
  const plan = s.plan;
  const busy = s.phase === "running" || s.loading || !!s.cloudBusy;
  const savedCloud = ws.ledger.cloudTargets?.[s.path] ?? ws.ledger.awsTargets?.[s.path];
  const cloudOpen = !!api.cloud && (s.cloudOpen ?? !!savedCloud);
  const operating = ["live","incident","restored"].includes(s.phase);
  const labels: Record<Step,string> = {
    spec:t("Acceptance criteria","명세·완료 기준"), develop:t("Implementation","개발"),
    qa:t("Functional QA","기능 QA"), stress:t("Load & edge cases","부하·경계 테스트"),
    security:t("Security checks","보안 검사"), review:t("Red team review","레드팀 반례 검토"),
    build:t("Build","빌드"), fix:t("Repair","자동 수정"), deploy:t("Deploy","배포"),
    health:t("Health check","운영 상태 확인"), rollback:t("Rollback","이전 버전 복구"),
  };
  const status = {
    draft:t("Define success and check the project","완료 기준을 정하고 검사하세요"),
    running:t("Running","실행 중"), stopped:t("Stopped","중지됨"), failed:t("Review failure","실패 원인 확인"),
    ready:t("Ready for approval","검사 통과 · 배포 승인 대기"), live:t("Healthy","운영 정상"),
    incident:t("Check deployment","운영 확인 필요"), restored:t("Restored","복구 확인 완료"),
  };
  const options: Options | undefined = plan && {plan, task:s.task, criteria:s.criteria,
    repair:s.repair, agentReview:s.agentReview, isolated};
  const needs = options ? missing(options,"check") : [];
  const connected = engines.some(e=>e.id === s.engine);
  const canCheck = !needs.length && (!s.agentReview && s.repair !== "agent" || connected);
  const needAgent = t("Connect AI to generate changes or review.","AI를 연결하면 구현이나 독립 검토를 맡길 수 있습니다.");
  const stale = t("Files changed. Reload the plan, review commands and rerun checks.",
    "검사 대상이 바뀌었습니다. 계획을 새로 읽고 명령을 확인한 뒤 다시 검사하세요.");
  const inspect = () => api.deliveryPlan!(s.path);
  const prior = history.find(r=>r.path===s.path && r.step==="deploy" && r.passed);
  const resume = s.phase==="draft" && prior && prior.snapshot===plan?.snapshot && !!plan?.commands.health;
  useEffect(()=>{
    if (!intent) return;
    consumed?.();
    expand(true);
    requestAnimationFrame(()=>panel.current?.scrollIntoView({block:"start"}));
    if (flow.controller || flow.state.loading || flow.state.cloudBusy || watch) return;
    if (flow.state.task && flow.state.task !== intent.draft &&
        !window.confirm(t("Replace the current brief and reset its checks?","기존 명세를 바꾸고 검사 결과를 초기화할까요?"))) return;
    if (flow.state.task !== intent.draft) flow.edit({task:intent.draft,criteria:""});
  },[intent]);
  useEffect(()=>{
    if (!expanded) return;
    let mounted = true;
    if (!flow.state.plan && main && !flow.state.error) void flow.load(main.path,true);
    void api.checkModelConnection?.().then(info=>{
      if (!mounted) return;
      const list = available(info);
      connect(list);
      if (list.length && !flow.controller && !list.some(e=>e.id === flow.state.engine))
        flow.set({engine:list[0].id as typeof s.engine});
    }).catch(()=>{});
    return ()=>{ mounted = false; };
  },[expanded,main?.path,flow]);

  async function createCopy() {
    if (!main || busy || flow.controller) return;
    flow.set({loading:true,error:""});
    try {
      if ((await api.gitStatus(main.path)).length) throw Error(t("Commit changes before creating a copy.","작업본을 만들기 전에 원본 변경을 커밋하세요."));
      const branch = "fanout/delivery-"+Date.now().toString(36)+"/build";
      const {createdPath:path} = await api.createWorktree({repoPath:root,branchName:branch,baseRef:main.head});
      ws.setLedger(prev=>saveCopy(prev,{root,path,branch,base:main.branch,start:main.head,time:Date.now(),label:t("Delivery","출시 작업")}));
      await ws.refreshRepos();
      flow.set({loading:false});
      await flow.load(path,true);
    } catch(e) { flow.set({loading:false,error:String(e)}); }
  }

  async function start(action: Action, automatic=false) {
    if (!options || !plan || !tree || busy || flow.controller || s !== flow.state) return;
    if (missing(options,action).length) return;
    if (action === "deploy" && (s.phase !== "ready" || !s.verified)) return;
    if ((action === "rollback" || action === "health") && !operating && !(action==="health" && resume)) return;
    const review = action === "develop" ? [s.engine+" · "+tree.branch,s.task,s.criteria] :
      action === "check" ? [...gates.map(k=>labels[k]+" · "+(k==="review" && s.agentReview?s.engine:plan.commands[k])),
        ...(s.repair==="off"?[]:[labels.fix+" · "+(s.repair==="agent"?s.engine:plan.commands.fix)])] :
      [labels[action], plan.target, plan.commands[action], action!=="health"?plan.commands.health:""].filter(Boolean);
    if (!automatic && !window.confirm([t("Run in this trusted project?","신뢰하는 프로젝트에서 실행할까요?"),tree.path,
      ...review, ...(action==="develop" || (action==="check" && (s.agentReview || s.repair==="agent")) ?
        [t("Sends the brief and criteria to the selected AI.","명세와 완료 기준을 선택한 AI에 보냅니다.")]:[])].join("\n"))) return;
    const controller = new AbortController();
    flow.controller = controller;
    stop(false);
    flow.set({phase:"running",action,error:"",verified:undefined,entries:action==="check" || action==="develop"?[]:s.entries});
    let refresh = false;
    let recommendation = plan.recommendation;
    try {
      const outcome = await deliver(options,action,{
        async inspect() {
          const actual = await inspect();
          recommendation = actual.recommendation;
          return actual;
        }, signal:controller.signal,
        start:active=>flow.set({active}),
        finish(step,result,attempt,duration) {
          const item:Receipt = {step,attempt,duration,passed:result.ok,time:Date.now(),path:s.path,root,head:plan.head,snapshot:plan.snapshot};
          ws.setLedger(prev=>({...prev,releases:[item,...(prev.releases??[])].slice(0,250)}));
          flow.set({entries:[...flow.state.entries,{...result,step,attempt,duration,log:result.log.slice(-4000)}].slice(-25)});
        },
        async command(step,cmd) {
          const result = step==="health" || step==="deploy" || step==="rollback" || step==="fix"
            ? await api.runCheck(s.path,cmd,step==="health"?30000:600000)
            : await runProjectCheck(s.path,plan.head,cmd);
          if (step==="fix") invalidateCheck(s.path);
          return {ok:checkPassed(result),log:(result.timedOut?t("Timed out","시간 초과"):"exit "+result.exitCode)+"\n"+result.output};
        },
        async agent(step,spec,failure) {
          const prompt = step==="develop"
            ? "Implement the specification in this worktree. Add local QA, stress, defensive security and counterexample tests plus a build command. Describe those commands in .manta-delivery.json under commands with keys qa, stress, security, review and build. Do not deploy, publish, modify credentials or access external targets."
            : step==="review"
            ? "Independently review the specification against the implementation and tests. Look for missed requirements, boundary cases and data loss. Read only. Do not probe external systems. Reply with a single line containing only PASS if satisfied or FAIL if not. Give concrete evidence and counterexamples below it. Do not repeat the verdict."
            : "Fix the cause of the failed "+failure+" gate in this worktree. Preserve tests and the delivery profile. Do not deploy, publish or access external targets.";
          if(step!=="review") invalidateCheck(s.path);
          return handoff(api,s.path,s.engine,prompt,spec,controller.signal,step==="review"?"plan":"build");
        },
      },s.verified);
      flow.set({phase:action==="health" && s.phase==="restored" && outcome.status==="live"?"restored":outcome.status,verified:outcome.snapshot,
        plan:outcome.snapshot ? {...plan,recommendation,snapshot:outcome.snapshot} : plan});
      refresh = action==="develop" && outcome.status==="draft";
      if (outcome.status==="incident") monitor(false);
    } catch(e) {
      const drift = e instanceof Error && e.message==="STALE";
      flow.set({phase:!drift && ["deploy","health","rollback"].includes(action)?"incident":
        controller.signal.aborted?"stopped":"failed",error:drift?stale:controller.signal.aborted?"":String(e)});
      monitor(false);
    } finally {
      flow.controller=undefined;
      flow.set({active:undefined,action:undefined});
      stop(false);
      if (refresh) {
        const entries=flow.state.entries;
        await flow.load(s.path,true);
        flow.set({entries});
      }
      if (action !== "health") { void ws.refreshRepos(); data.refresh(); }
    }
  }

  useEffect(()=>{
    if (!watch || !operating || !tree || !expanded) return;
    const timer = setTimeout(()=>void start("health",true),60000);
    return ()=>clearTimeout(timer);
  },[watch,s,expanded,tree?.path]);

  if (page==="history") return history.length ? <details className="delivery">
    <summary>{t("Delivery history","출시 기록")} · {history.length}</summary>
    {history.slice(0,50).map((r,i)=><div key={i} className="dl-line">
      {r.passed?<Check size={14}/>:<X size={14}/>}<strong>{labels[r.step]}</strong>
      <small title={r.path}>{r.head.slice(0,8)} · {r.duration} ms · {new Date(r.time).toLocaleString()}</small>
    </div>)}</details>:null;
  if (page==="live" && !busy && !operating && !expanded && !s.entries.length && !savedCloud) return null;
  if (!main) return null;
  const newest = [...s.entries].reverse();
  const passed = gates.filter(k=>newest.find(e=>e.step===k)?.ok).length;
  return <section ref={panel} className="delivery" data-phase={s.phase}>
    <button className="dl-heading" aria-expanded={expanded} onClick={()=>{expand(!expanded); monitor(false);}}>
      <Route size={17}/><strong>{t("From brief to launch","명세부터 출시까지")}</strong>
      <span>{s.active ? labels[s.active]+" · "+status.running : status[s.phase]}</span>
      {!!s.entries.length && <small>{passed}/{gates.length}</small>}
      {expanded?<ChevronDown size={15}/>:<ChevronRight size={15}/>}
    </button>
    {expanded && <div className="dl-body">
      <div className="dl-line">
        <select disabled={busy || watch} aria-label={t("Worktree","검사 작업본")} value={s.path}
          onChange={e=>void flow.load(e.target.value,true)}>
          {current.worktrees.map(w=><option key={w.path} value={w.path}>{w.branch || w.path}{w.isMain?t(" · original"," · 원본"):""}</option>)}
        </select>
        <button disabled={busy || watch} onClick={()=>void flow.load(s.path,true)}><RefreshCw size={13}/>{t("Reload plan","계획 새로 읽기")}</button>
        {!isolated && <button disabled={busy || watch} onClick={createCopy}>{t("Create safe copy","작업본 만들기")}</button>}
        {isolated && copy && <button disabled={busy} onClick={()=>pick(copy)}>{t("Review & merge","변경 검토·병합")}</button>}
        {tree && <button onClick={()=>open(s.path,undefined,true)}>{t("Files","파일 확인")}</button>}
      </div>
      {s.error && <p role="alert">{s.error}</p>}
      {s.loading && <p>{t("Reading project…","프로젝트를 읽고 있습니다…")}</p>}
      {plan && options && <>
        <fieldset disabled={busy || watch}>
          <label>{t("What should change?","무엇을 만들까요?")}
            <textarea rows={2} value={s.task} onChange={e=>flow.edit({task:e.target.value})}
              placeholder={t("The task owner can mark it complete.","업무 담당자가 완료 처리할 수 있게 해 주세요.")}/></label>
          <label>{t("How do we know it works?","어떻게 되면 완료인가요?")}
            <textarea rows={2} value={s.criteria} onChange={e=>flow.edit({criteria:e.target.value})}
              placeholder={t("The status survives refresh. Readers cannot change it.","새로고침해도 상태가 유지되고, 조회자에게는 수정 권한이 없어요.")}/></label>
          <div className="dl-line">
            {engines.length>0 && <select aria-label="AI" value={s.engine} onChange={e=>flow.edit({engine:e.target.value as typeof s.engine})}>
              {engines.map(a=><option key={a.id} value={a.id}>{a.label}</option>)}</select>}
            <button disabled={!isolated || !connected || !s.task.trim() || !s.criteria.trim()} onClick={()=>start("develop")}>
              {t("Implement with AI","AI에 구현 맡기기")}</button>
            <small>{!isolated?t("Use a copy for AI edits or repairs.","AI 구현과 자동 수정은 별도 작업본에서 가능합니다."):
              !connected?needAgent:t("Review generated commands before running.","생성된 명령을 확인하고 검사를 시작하세요.")}</small>
          </div>
          <div className="dl-gates">
            {gates.map(k=>{
              const row=newest.find(e=>e.step===k);
              return <span key={k} data-mark={s.active===k?"active":row?row.ok?"pass":"fail":"todo"}>
                {s.active===k?"…":row?row.ok?"✓":"×":needs.includes(k)?"–":"○"} {labels[k]}</span>;
            })}
          </div>
          <details className="dl-commands">
            <summary>{t("Check & release commands","검사·출시 명령")} · {plan.head.slice(0,8)}</summary>
            <p>{t("Project scripts run locally. Use a test environment for load and defensive checks. Keep secrets outside commands.",
              "프로젝트의 명령을 실행합니다. 부하·보안 검사는 테스트 환경에서만 진행하고 명령에 인증 정보를 적지 마세요.")}</p>
            {commands.map(k=><label key={k}>{labels[k]}<input value={plan.commands[k]??""} maxLength={1000}
              placeholder={t("Enter a command","실행 명령 입력")} onChange={e=>flow.edit({plan:{...plan,commands:{...plan.commands,[k]:e.target.value.trimStart()}}})}/></label>)}
            <label>{t("Destination","배포 대상")}<input value={plan.target} onChange={e=>flow.edit({plan:{...plan,target:e.target.value}})}/></label>
          </details>
          <div className="dl-line">
            <label>{t("On failure","실패할 때")}
              <select value={s.repair} onChange={e=>flow.edit({repair:e.target.value as Options["repair"]})}>
                <option value="off">{t("Stop","중지")}</option>
                <option value="fix" disabled={!isolated}>{t("Run fix once","자동 수정 명령 1회")}</option>
                <option value="agent" disabled={!isolated || !connected}>{t("AI repair once","AI 자동 수정 1회")}</option>
              </select></label>
            <label><input type="checkbox" disabled={!connected} checked={s.agentReview}
              onChange={e=>flow.edit({agentReview:e.target.checked})}/>{t("Independent AI review instead of review command","레드팀 검토를 별도 AI 세션에 맡기기")}</label>
          </div>
        </fieldset>
        {!!needs.length && <p>{t("Set up","설정 필요")} · {needs.map(k=>labels[k]).join(" · ")}</p>}
        <div className="dl-line" aria-live="polite">
          {s.cloudBusy ? <small>{t("Contacting destination…","배포 대상 확인 중…")}</small> : busy?<button onClick={()=>{stop(true);flow.controller?.abort();}} disabled={stopping || !flow.controller}>
            {stopping?t("Finishing current command","현재 명령 완료 대기"):t("Stop after current command","후속 작업 중지")}</button>:<>
            {(!operating || cloudOpen) && <button className={s.phase==="ready"?"":"ah-primary"} disabled={!tree || !canCheck}
              onClick={()=>start("check")}>{t("Run all checks","전체 검사")}</button>}
            {!cloudOpen && resume && <button disabled={!tree} onClick={()=>start("health")}>{t("Check previous deployment","이전 배포 상태 확인")}</button>}
            {!cloudOpen && s.phase==="ready" && <>
              <button className="ah-primary" disabled={!tree || !!missing(options,"deploy").length} onClick={()=>start("deploy")}>
                {t("Approve deployment","배포 승인")} {plan.target}</button>
              {!!missing(options,"deploy").length && <small>{t("Set a destination, deploy and health commands.","배포 대상과 배포·운영 확인 명령을 설정하세요.")}</small>}
            </>}
            {!cloudOpen && operating && <>
              <button disabled={!tree} onClick={()=>start("health")}>{t("Check now","지금 상태 확인")}</button>
              <button disabled={!tree || !plan.commands.rollback || watch || s.phase==="restored"} onClick={()=>start("rollback")}>{labels.rollback}</button>
              <label><input type="checkbox" disabled={!tree} checked={watch} onChange={e=>monitor(e.target.checked)}/>
                {t("Check every minute while open","열어 둔 동안 1분마다 확인")}</label>
            </>}
          </>}
          {!busy && <small>{status[s.phase]}</small>}
        </div>
        {api.cloud && <Cloud key={s.path} {...{ws, current, ko, plan, flow, busy, cloudOpen, watch}}/>}
        {!!s.entries.length && <div className="dl-results">
          {newest.map((entry,i)=><details key={s.entries.length-i} open={!entry.ok && i===0}>
            <summary>{entry.ok?"✓":"×"} {labels[entry.step]} · {entry.attempt>1?t("Retest · ","재검사 · "):""}{entry.duration} ms</summary>
            <pre>{entry.log}</pre>
          </details>)}
        </div>}
      </>}
    </div>}
  </section>;
}
