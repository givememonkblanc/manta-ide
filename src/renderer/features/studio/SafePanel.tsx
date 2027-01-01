import { useEffect, useState } from "react";
import { useWork } from "./Work";
import { invalidateCheck, runProjectCheck } from "./checkHistory";
import { checkPassed } from "../../../shared/check";
import type { RepoState, WorkspaceTask } from "../../../shared/types";
import { spaceId } from "./book";
import { verifyState, type Trial } from "./guided";

export const trialKey = (path:string) => "manta.safe.v1."+path;
export function getTrial(repo:RepoState):Trial | undefined {
  try {
    const s = JSON.parse(localStorage.getItem(trialKey(repo.path)) ?? "null");
    if (s?.branch?.startsWith("safe/") && typeof s.path==="string" && typeof s.start==="string") return s;
  } catch { /* Unavailable profile. */ }
}
type Props = {
  checked?:(check:NonNullable<import("../../../shared/workspace").WorkCopy["check"]>)=>void;
  guided?:boolean; repo:RepoState; trial?:Trial; ko:boolean; blocked:boolean; busy:boolean;
  lock:(v:boolean)=>void; refresh:()=>Promise<void>; open:(path:string)=>void;
  close:()=>void; record:(s:Trial)=>void; visual:()=>void;
};

export function SafePanel({guided,checked,close,repo,trial,ko,blocked,busy,lock,refresh,open,record,visual}:Props) {
  const t=(en:string,kr:string)=>ko?kr:en;
  const work=useWork();
  const base=repo.worktrees.find(w=>w.isMain);
  const copy=repo.worktrees.find(w=>w.path===trial?.path && w.branch===trial.branch);
  const [error,setError]=useState("");
  const [log,setLog]=useState("");
  const [tested,setTested]=useState("");
  const [tasks,setTasks]=useState<WorkspaceTask[]>([]);
  const [choice,setChoice]=useState(0);
  const [files,setFiles]=useState<string[]>([]);
  const [ready,setReady]=useState(false);
  const [diff,setDiff]=useState("");
  const [pending,setPending]=useState("");
  const [message,setMessage]=useState(guided?"Update "+trial?.branch:"");
  const stale=t("The original or copy changed. Check the latest version.","원본 또는 작업본이 변경되었습니다. 최신 상태를 확인하세요.");
  const missing=t("A clean, committed original is required.","원본의 변경 사항을 먼저 커밋하세요. 저장하지 않은 파일은 복사되지 않습니다.");
  const api=window.ide;
  const latest=async()=>{
    const r=(await api.listRepos()).find(r=>r.path===repo.path);
    if (!r) throw Error(stale);
    return r;
  };
  const cleanPair=async(head:string)=>{
    if (!base || !trial || !copy || !head) throw Error(stale);
    const [snapshot,originalChanges,copyChanges,summary]=await Promise.all([
      latest(),api.gitStatus(base.path),api.gitStatus(copy.path),api.gitBranchSummary(copy.path,trial.base),
    ]);
    if (!verifyState(snapshot,trial,head) || originalChanges.length || copyChanges.length ||
        !summary || summary.ahead<1 || summary.behind!==0) throw Error(stale);
  };
  const load=async()=>{
    if (!copy || trial?.undo) return;
    const [changes,available,patch]=await Promise.all([api.gitStatus(copy.path),api.listTasks(copy.path),
      api.gitBranchDiff(copy.path,undefined,trial?.base)]);
    if(guided && changes.length) setPending((await api.gitDiff(copy.path)).slice(0,64000));
    setFiles(changes.map(c=>c.path));
    setTasks(available.filter(o=>/^(?:(?:cargo|make) )?(?:test|check|build|lint|typecheck|clippy)$/i.test(o.name))
      .sort((a,b)=>Number(/test$/i.test(b.name))-Number(/test$/i.test(a.name))));
    setChoice(0);
    setDiff(patch.length>64000 ? patch.slice(0,64000)+t("\n… truncated","\n… 이후 생략") : patch);
    setReady(true);
  };
  useEffect(()=>{ void load().catch(e=>setError(String(e))); },[copy?.path,copy?.head,!!trial?.undo]);
  const perform=async(action:()=>Promise<void>)=>{
    if (busy) return;
    lock(true); setError(""); setLog("");
    try { await action(); }
    catch(e){
      const detail=e instanceof Error?e.message:String(e);
      setError(/uncommitted changes/i.test(detail) ? t("Save pending changes before continuing.","미저장 변경이 있어 중단했습니다. 먼저 변경 내용을 저장하세요.") :
        /new commits/i.test(detail) ? t("Newer commits are protected.","더 최근에 저장한 변경이 있어 복원하지 않았습니다.") : detail);
      setTested("");
    }
    finally { try{await refresh();}finally{lock(false);} }
  };
  const start=async()=>{
    if (!base || !base.head || !base.branch || base.branch==="HEAD" ||
        (await api.gitStatus(base.path)).length || (await latest()).worktrees.find(w=>w.isMain)?.head!==base.head)
      throw Error(missing);
    // Refuse before creating a copy when the profile cannot retain its pointer.
    const probe=trialKey(repo.path)+".probe";
    localStorage.setItem(probe,"1");
    localStorage.removeItem(probe);
    const branch="safe/"+spaceId().slice(0,12);
    const {createdPath}=await api.createWorktree({repoPath:repo.path,branchName:branch,baseRef:base.head});
    record({branch,path:createdPath,base:base.branch,start:base.head});
    await refresh();
    open(createdPath);
  };
  const check=async()=>{
    if (!trial || !copy || !tasks[choice]) return;
    setTested(""); setLog("");
    await cleanPair(copy.head);
    const result=await runProjectCheck(copy.path,copy.head,tasks[choice].command);
    const ok=checkPassed(result);
    setLog((ok?t("Passed","통과"):t("Failed","실패"))+" · "+result.durationMs+" ms\n"+result.output);
    await cleanPair(copy.head);
    checked?.({head:copy.head,passed:ok,time:Date.now(),duration:result.durationMs});
    if (ok) setTested(copy.head);
  };
  const save=async()=>{
    if (!trial || !copy || !message.trim()) return;
    const current=await latest();
    const list=(await api.gitStatus(copy.path)).map(c=>c.path);
    if (!current.worktrees.some(w=>w.path===copy.path && w.branch===trial.branch && w.head===copy.head) ||
      JSON.stringify(list)!==JSON.stringify(files) || !list.length) throw Error(stale);
    for (const file of list) await api.gitStage(copy.path,file);
    await api.gitCommit(copy.path,message.trim());
    setTested(""); setMessage(""); await load();
  };
  const apply=async()=>{
    if (!trial || !copy || !tested) throw Error(stale);
    await cleanPair(tested);
    const m=await api.mergeWorktree(copy.path,"no-ff",undefined,false);
    if (!m.merged || !m.preMergeHead || !m.mergedHead) throw Error(m.conflicts.join(", ") || stale);
    invalidateCheck(repo.path);
    work.finish(copy.path);
    record({...trial,undo:{repoPath:repo.path,base:m.base,branch:m.branch,preMergeHead:m.preMergeHead,mergedHead:m.mergedHead}});
    setTested(""); setLog(t("Applied locally. Your copy is retained.","로컬 원본에 적용했습니다. 작업본도 그대로 남아 있습니다."));
  };
  const restore=async()=>{
    const u=trial?.undo;
    if (!u || u.repoPath!==repo.path || u.branch!==trial.branch || u.base!==trial.base ||
        !u.preMergeHead.startsWith(trial.start)) throw Error(stale);
    const original=(await latest()).worktrees.find(w=>w.isMain);
    if (!original || original.branch!==u.base || !original.head || !u.mergedHead.startsWith(original.head))
      throw Error(t("The original has moved. Nothing was restored.","원본 버전이 달라져 복원하지 않았습니다."));
    if ((await api.gitStatus(original.path)).length)
      throw Error(t("Save pending changes before restoring.","원본에 미저장 변경이 있어 복원하지 않았습니다. 먼저 변경 내용을 저장하세요."));
    const result=await api.undoMerge({repoPath:repo.path,base:u.base,branch:u.branch,preMergeHead:u.preMergeHead,mergedHead:u.mergedHead});
    if (!result.undone) throw Error(stale);
    invalidateCheck(original.path);
    record({...trial,undo:undefined}); setTested("");
    setLog(t("Restored the original. Your copy is retained.","적용 전 원본으로 복원했습니다. 작업본은 유지됩니다."));
  };
  const changed=!!copy && !!trial && copy.head!==trial.start;
  return <section className="safe-panel">
    <strong>{repo.name} · {base?.branch} · {base?.head}</strong>
    <p>{guided?t("Review → save to copy → verify → apply locally","변경 확인 → 작업본에 저장 → 검사 → 로컬 원본에 적용"):t("Create a copy → edit → verify → apply locally. No push.","작업본 만들기 → 수정 → 검사 → 원본에 적용. 원격에는 푸시하지 않습니다.")}</p>
    {base && (!base.head || !base.branch || base.branch==="HEAD") && <p>{missing}</p>}
    {document.querySelector<HTMLTextAreaElement>(".chat-textarea")?.value &&
      <p>{t("Your draft will follow you to the copy. Send it there when ready.","작성 중인 초안은 작업본으로 가져갑니다. 이동한 뒤 직접 보내세요.")}</p>}
    {blocked && <p>{t("Finish active work before continuing.","진행 중인 요청이나 반복 검사를 먼저 마쳐 주세요.")}</p>}
    {busy && <p role="status">{t("Working…","처리 중…")}</p>}
    {error && <p role="alert">{error}</p>}
    <fieldset disabled={busy || blocked}>
      {trial?.undo ? <>
        <p>{t("Undo this local merge only while the original is clean and unchanged.","원본에 새 커밋이나 미저장 변경이 없을 때만 이 로컬 병합을 취소합니다.")}</p>
        <button onClick={()=>{if(work.inspect(repo.path,"checks"))close();}}>{t("Check original","원본에서 검사")} →</button>
        <button onClick={()=>void perform(restore)}>{t("Restore original","원클릭 복원")} · {trial.start}</button>
      </> : copy && trial && <>
        <button onClick={()=>open(copy.path)}>{t("Continue in copy","작업본에서 계속하기")} · {copy.branch}</button>
        {ready && files.length>0 && <>
          <p>{t("Save all listed changes to the copy. For individual files use Changes.","아래 파일 전체를 작업본에 기록합니다. 일부만 저장하려면 변경사항에서 선택하세요.")}</p>
          <pre>{files.join("\n")}</pre>
          {guided && <details open><summary>{t("Tracked changes (up to 64k characters)","추적 파일 변경 미리보기 · 최대 6.4만 자")}</summary>
            <pre>{pending}</pre><button onClick={()=>open(copy.path)}>{t("Inspect all files","새 파일 포함 전체 확인")}</button></details>}
          <input className="compare-check-input" value={message} onChange={e=>setMessage(e.target.value)}
            placeholder={t("Describe this change","변경 내용을 한 줄로 입력하세요")}/>
          <button disabled={!message.trim()} onClick={()=>void perform(save)}>{t("Save to copy","작업본에 저장")} ({files.length})</button>
        </>}
        {ready && !files.length && !changed && <p>{t("Edit files or ask the AI in the copy, then return here.","작업본에서 AI에게 요청하거나 파일을 수정한 뒤 다시 여세요.")}</p>}
        {ready && changed && !files.length && <>
          <details><summary>{t("Review code","코드 변경 확인")}</summary><pre>{diff}</pre></details>
          {tasks.length ? <>
            <select aria-label={t("Verification","검사 명령")} value={choice} onChange={e=>{setChoice(+e.target.value);setTested("");setLog("");}}>
              {tasks.map((o,i)=><option key={i} value={i}>{o.command}</option>)}
            </select>
            <button onClick={()=>void perform(check)}>{t("Run verification","검사 실행")}</button>
            <button className="primary" disabled={!tested || tested!==copy.head} onClick={()=>void perform(apply)}>
              {t("Apply verified changes to","검증한 변경 적용")} · {trial.base}</button>
          </> : <p>{t("Add a test or build task to verify this project.","검증을 위해 프로젝트에 test 또는 build 작업을 추가하세요.")}</p>}
        </>}
        {!guided && <button onClick={visual}>{t("Compare screens","변경 전후 화면 비교")}</button>}
      </>}
      {!guided && base && (!copy || trial?.undo || trial?.start!==base.head) && <>
        {!!base.dirtyCount && <p>{missing}</p>}
        <button disabled={!!base.dirtyCount || !base.head || !base.branch || base.branch==="HEAD"} onClick={()=>void perform(start)}>{t("Create safe copy","안전 작업본 만들기")}</button>
        {trial && <p>{t("Starting over replaces this shortcut. Existing copies stay on disk.","새로 시작하면 현재 복원·작업본 바로가지를 교체합니다. 기존 작업본은 유지됩니다.")}</p>}
      </>}
    </fieldset>
    {log && <pre role="status">{log}</pre>}
  </section>;
}
