import { useEffect, useRef, useState } from "react";
import type { RepoState, WorkspaceTask } from "../../../shared/types";
import { rememberCheck } from "./Companion";
import { checkPassed } from "../../../shared/check";
import { conditions, execute, example, levels, limit, node, parseGraph, removeNode,
  type Graph, type Condition, type Node, type Result } from "./graph";

interface Props {
  ko:boolean; running:boolean; blocked:boolean; setRunning:(v:boolean)=>void;
  root:string; repo:RepoState; graph?:Graph; save:(g:Graph)=>void;
}

export function GraphPanel({ ko, running, blocked, setRunning, root, repo, graph, save }: Props) {
  const t = (en:string,kr:string) => ko ? kr : en;
  const kinds = { task:t("Task","작업"), join:t("All passed?","모두 통과?"), report:t("Finish","도착") };
  const labels = { pass:t("Pass","성공"), fail:t("Fail","실패"), always:t("Either","완료"),
    running:t("Running","실행 중"), waiting:t("Waiting","대기"), skipped:t("Skipped","건너뜀"), stopped:t("Stopped","중지") };
  const branches = repo.worktrees.filter(w => w.path !== root && w.branch).map(w => w.branch);
  const [initial] = useState(() => example(["", ...branches.slice(0,1)]));
  const nodes = graph ?? initial;
  const [selected,setSelected] = useState(0);
  const [error,setError] = useState("");
  const [results,setResults] = useState<Result[]>([]);
  const [stopping,setStopping] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const [tasks,setTasks] = useState<Map<string,WorkspaceTask[]>>(new Map());
  const targets = nodes.map(n => n.branch ? repo.worktrees.find(w => w.branch === n.branch)?.path : root);
  const paths = JSON.stringify([...new Set(targets.filter((p,i) => p && nodes[i].kind === "task"))]);
  useEffect(() => {
    let live = true;
    const list:string[] = JSON.parse(paths);
    void Promise.all(list.map(async path => [path,await window.ide.listTasks(path).catch(() => [])] as const))
      .then(entries => { if (live) setTasks(new Map(entries)); });
    return () => { live = false; };
  },[paths]);
  useEffect(() => () => { controller.current?.abort(); },[]);
  const options = (i:number) => tasks.get(targets[i] ?? "") ?? [];
  const resolve = (i:number) => {
    const name = nodes[i].task;
    return options(i).find(o => o.source + "/" + o.name === name) ??
      (name === "test" ? options(i).find(o => /^(?:(?:cargo|make) )?test$/i.test(o.name)) : undefined);
  };
  const invalid = nodes.some((n,i) => n.kind === "task" && !resolve(i)) ||
    !nodes.some(n => n.kind === "task") || nodes.some(n => n.kind !== "task" && !n.inputs.length);
  const active = nodes[selected];
  const update = (next:Graph, index=selected) => {
    if (running) return;
    try {
      save(parseGraph(next)); setSelected(index); setError(""); setResults([]);
    } catch { setError(t("Invalid link or cycle. Graph unchanged.","잘못된 연결 또는 순환 경로입니다. 기존 그래프를 유지합니다.")); }
  };
  const patch = (p:Partial<Node>) => update(nodes.map((n,i) => i === selected ? {...n,...p} : n));
  const start = async () => {
    if (blocked || invalid || controller.current) return;
    const control = new AbortController();
    controller.current = control;
    setRunning(true); setStopping(false); setError("");
    try {
      save(nodes);
      await execute(nodes,async i => {
        const task = resolve(i)!;
        const result = await window.ide.runCheck(targets[i]!, task.command);
        const target=targets[i]!;
        rememberCheck(target,{head:repo.worktrees.find(w=>w.path===target)?.head ?? "",
          command:task.command,passed:checkPassed(result),duration:result.durationMs,time:Date.now()});
        return { ok:checkPassed(result), log:(result.timedOut ? t("Timeout","시간 초과") : "exit " + result.exitCode) +
          " · " + result.durationMs + " ms\n" + result.output };
      },setResults,control.signal);
    } catch(e) { setError(String(e)); }
    finally { controller.current = null; setRunning(false); }
  };
  const depths = levels(nodes);
  const columns = Array.from({length:Math.max(...depths)+1},(_,d) => depths.flatMap((v,i) => v === d ? [i] : []));
  const rows = Math.max(...columns.map(c => c.length));
  const point = (i:number) => {
    const col = columns[depths[i]];
    return { x:16+depths[i]*240, y:12+((rows-col.length)/2+col.indexOf(i))*106 };
  };
  const state = (i:number) => results[i]?.state ?? "waiting";
  const branch = (i:number) => nodes[i].branch || repo.worktrees.find(w => w.path === root)?.branch || repo.name;
  const title = (i:number) => {
    const n = nodes[i];
    if (n.kind === "task") return resolve(i)?.name ?? n.task;
    if (n.kind === "report" && n.inputs.length === 1) return labels[n.inputs[0].when] + " · " + kinds.report;
    return kinds[n.kind];
  };
  const cardState = (i:number) => {
    const n = nodes[i];
    return n.kind === "report" && state(i) === "pass" ? "reached" : state(i);
  };
  const failed = results.filter((r,i) => nodes[i]?.kind === "task" && r.state === "fail").length;
  return <section className="flow-board">
    <div className="desk-options">
      <strong>{repo.name} · {t("Parallelism","동시 실행")} ≤ 4</strong>
      {running ? <button disabled={stopping} onClick={() => { controller.current?.abort(); setStopping(true); }}>
        {stopping ? t("Finishing active tasks","실행 중인 작업 완료 대기") : t("Stop scheduling","후속 실행 중지")}</button> :
        <button className="preset-btn primary" disabled={blocked || invalid} onClick={start}>{t("Run graph","그래프 실행")}</button>}
    </div>
    <p role="status">{error || (blocked ? t("Execution unavailable","현재 실행할 수 없습니다.") :
      invalid ? t("Choose available tasks and connect all joins and finishes.","작업을 선택하고 합류·도착 노드에 선행 경로를 연결하세요.") :
      running ? t("Running","실행 중") : results.length ? (stopping ? labels.stopped : failed ? t("Failed tasks","실패한 작업") + " · " + failed : t("Completed","완료")) :
      t("Select nodes to edit incoming links. Independent tasks run together.","노드를 선택해 들어오는 연결을 편집하세요. 독립 작업은 동시에 실행됩니다."))}</p>
    <div className="flow-map"><div style={{width:columns.length*240-28,height:rows*106+6,position:"relative"}}>
      <svg width="100%" height="100%" aria-hidden>
        {nodes.map((n,i) => n.inputs.map(({from,when},j) => {
          const a = point(from), b = point(i);
          const y = b.y+84*(j+1)/(n.inputs.length+1);
          return <g key={from+"-"+i} data-state={when}>
            <path d={"M"+(a.x+180)+" "+(a.y+42)+" C"+(a.x+210)+" "+(a.y+42)+" "+(b.x-30)+" "+y+" "+b.x+" "+y}/>
            <text x={b.x-30} y={y-6}>{labels[when]}</text>
          </g>;
        }))}
      </svg>
      {nodes.map((n,i) => <button key={i} data-state={cardState(i)} className="flow-card" aria-pressed={selected===i}
        style={{left:point(i).x,top:point(i).y}} onClick={() => {setSelected(i);setError("");}}>
        <small>#{i+1} · {cardState(i) === "reached" ? t("Reached","경로 선택됨") : labels[state(i)]}</small><b>{title(i)}</b>
        <small>{n.kind==="task" ? branch(i) : n.inputs.map(l => "#"+(l.from+1)).join(n.any?" ∨ ":" ∧ ")}</small>
      </button>)}
    </div></div>
    <fieldset disabled={running}>
      <p>{t("Edit the selected node · Incoming conditions wait for all predecessors.",
        "선택한 노드 설정 · 선행 작업이 모두 끝난 뒤 아래 연결 조건을 평가합니다.")}</p>
      <div className="flow-line">
        <strong>#{selected+1}</strong>
        <select aria-label={t("Node type","노드 종류")} value={active.kind} onChange={e => patch({kind:e.target.value as Node["kind"]})}>
          {Object.entries(kinds).map(([k,v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        {active.kind === "task" && <>
          <select aria-label={t("Worktree","작업 트리")} value={active.branch} onChange={e => patch({branch:e.target.value,task:"test"})}>
            <option value="">{t("Current","현재 작업 트리")}</option>
            {active.branch && !targets[selected] && <option value={active.branch}>? {active.branch}</option>}
            {repo.worktrees.filter(w=>w.branch).map(w => <option key={w.path} value={w.branch}>{w.branch}</option>)}
          </select>
          <select aria-label={t("Task","작업")} value={active.task} onChange={e => patch({task:e.target.value})}>
            <option value="test">{t("Auto · test","자동 · test")}</option>
            {options(selected).map(o => <option key={o.source+"/"+o.name}>{o.source+"/"+o.name}</option>)}
          </select>
        </>}
        <button disabled={nodes.length<=1} onClick={() => update(removeNode(nodes,selected),0)}>{t("Remove","삭제")}</button>
        <button disabled={nodes.length>=limit} onClick={() => update([...nodes,node("task",[{from:selected,when:"pass"}],active.kind==="task" ? active.branch : "")],nodes.length)}>
          ＋ {t("Next","후속 작업")}</button>
        <button disabled={nodes.length>=limit} onClick={() => update([...nodes,node("task")],nodes.length)}>＋ {t("Parallel","병렬 작업")}</button>
      </div>
      <div className="flow-line">
        <select aria-label={t("Join rule","합류 규칙")} value={active.any?"any":"all"} onChange={e=>patch({any:e.target.value==="any"})}>
          <option value="all">{t("All links","모든 조건")}</option><option value="any">{t("Any link","하나 이상")}</option>
        </select>
        {nodes.map((_,i) => i!==selected && <label key={i}>#{i+1}
          <select aria-label={"#"+(i+1)+" → #"+(selected+1)} value={active.inputs.find(e=>e.from===i)?.when ?? ""}
            onChange={e => {
              const inputs = active.inputs.filter(link => link.from !== i);
              if (e.target.value) inputs.push({from:i,when:e.target.value as Condition});
              patch({inputs});
            }}><option value="">—</option>{conditions.map(c => <option key={c} value={c}>{labels[c]}</option>)}</select></label>)}
      </div>
    </fieldset>
    <div className="flow-plan">
      <small>{t("Execution plan · Select a task for logs","실행 계획 · 작업을 누르면 로그를 볼 수 있습니다")}</small>{nodes.map((n,i) => n.kind === "task" &&
      <button key={i} title={targets[i]} onClick={()=>setSelected(i)}>#{i+1} · {branch(i)} · {resolve(i)?.command ?? "?"}
        {results[i]?.start !== undefined && " · "+results[i].start+"–"+(results[i].end ?? "…")+" ms"}</button>)}</div>
    {results[selected]?.log && <pre>#{selected+1} · {results[selected].log}</pre>}
  </section>;
}
