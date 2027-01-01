import { useEffect, useState } from "react";
import { combine } from "../../../shared/selectiveMerge";
import { threeWay, toggleSafe, type MergeReview } from "../../../shared/threeWay";
import { MergeConflict } from "../fanout/MergeConflict";
import { useWork } from "../studio/Work";
import { Sheet } from "../desk/DeskRail";
import { rpc, safeFile, type Machine } from "./model";

export function DesktopReview({m,ko,close,next,initialFile}:{
  m:Machine;ko:boolean;close:()=>void;next?:{name:string;open:()=>void};initialFile?:string;
}){
  const work=useWork();
  const [seen,setSeen]=useState<string[]>([]);
  const t=(en:string,kr:string)=>ko?kr:en;
  const [files,setFiles]=useState<string[]>();
  const [file,setFile]=useState("");
  const [data,setData]=useState<{before:string|null;file:string;review:MergeReview}>();
  const [picked,setPicked]=useState(new Set<number>());
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(false);
  const [preview,setPreview]=useState(false);
  const [revision,reload]=useState(0);
  const id=m.id;
  const snapshot=()=>rpc<{base:string|null;source:string}>("snapshot",{id,file});
  useEffect(()=>{
    let live=true;
    void rpc<string[]>("files",{id}).then(list=>{
      if(live){setFiles(list);setFile(initialFile && list.includes(initialFile)?initialFile:list[0]??"");}
    }).catch(e=>live && setError(String(e)));
    return ()=>{live=false;};
  },[id,initialFile]);
  useEffect(()=>{
    let live=true;
    setData(undefined);setPreview(false);setPicked(new Set());setSaved(false);setError("");
    if(!file)return;
    if(!safeFile(file)){setError(t("Unsupported path","지원하지 않는 경로입니다."));return;}
    void Promise.all([rpc<string|null>("local",{id,file}),snapshot()]).then(([before,{base,source}])=>{
      if(!live)return;
      const review=threeWay(base,before,source);
      if(!review)throw Error(t("Too many changes.","변경 범위가 너무 큽니다."));
      setData({before,review,file});
    }).catch(e=>live&&setError(String(e)));
    return ()=>{live=false;};
  },[file,id,ko,revision]);
  const save=async()=>{
    if(!data || data.file!==file || !picked.size || saving)return;
    setSaving(true);setError("");
    try{
      const {before,review}=data;
      const current=await snapshot();
      if(current.base!==review.base || current.source!==review.source)throw Error(t("The agent file changed. Compare again.","에이전트 파일이 바뀌었습니다. 다시 비교하세요."));
      await rpc("save",{id,file,before,text:combine(review,picked)});
      work.applied(m.path,{file,source:{kind:"desktop",id,name:m.name}});
      setSaved(true);
      if (work.basic) {
        if (nextFile) step(nextFile);
        else if (next) next.open();
        else work.inspect(m.path,"checks");
      }
    } catch(e){
      const message=e instanceof Error?e.message:String(e);
      setError(message.includes("Host file changed") ? t("Local file changed. Compare again.","이 PC의 파일이 바뀌었습니다. 다시 비교하세요.") : message);
      setData(undefined);
    } finally {setSaving(false);}
  };
  const nextFile=files?.find(f=>f!==file && !seen.includes(f));
  const step=(f:string)=>{ setSeen(prev=>[...new Set([...prev,file])]); setFile(f); };
  const applied=work.items.find(i=>i.path===m.path);
  const proceed=nextFile?t("Apply & review next file","적용 후 다음 파일"):
    next?t("Apply, then review ","적용 → ")+next.name:t("Apply & choose check","적용 후 검사 선택");
  return <Sheet title={m.name+" · "+t("Review","변경 검토")} locked={saving} close={()=>{if(!saving)close();}}>
    {work.basic && <small>{t("Only the edits you select are saved to","선택한 부분만 저장합니다")} · {m.path}</small>}
    <details open={!work.basic}><summary>{t("Comparison details","비교 기준과 제한")}</summary>
    <p>{t("Three-way merge · Only incoming edits since the starting snapshot are shown. Apply to","3-way 병합 · 시작본에서 에이전트가 바꾼 부분만 표시합니다. 선택한 변경을 아래 폴더에 저장합니다.")}</p>
    <code>{m.path} · {m.head.slice(0,8)}</code>
    <small>{t("First 500 files · UTF-8 up to 256 KiB · Deletions are not imported.","최대 500개 · UTF-8 256 KiB 이하 · 삭제된 파일은 가져오지 않습니다.")}</small>
    </details>
    {files?.length===0 && <p>{t("No changes.","변경된 파일이 없습니다.")}</p>}
    {!!files?.length && <select disabled={saving} value={file} onChange={e=>step(e.target.value)}>{files.map(f=><option key={f}>{f}</option>)}</select>}
    {error && <div className="desk-options"><p role="alert">{error}</p>
      {file && <button onClick={()=>reload(n=>n+1)}>{t("Compare again","다시 비교")}</button>}
    </div>}
    {saved?<p role="status">{t("Saved locally without staging.","이 PC에 저장했습니다. Git 스테이징은 하지 않았습니다.")}</p>:data && <>
      {!data.review.edits.length?<p>{t("No new edits to apply.","새로 가져올 변경이 없습니다.")}</p>:<>
        {data.review.conflicts>0 && <small>{t("Conflicts","충돌")} {data.review.conflicts} · {t("Bulk selection skips conflicts. Keep current unless you choose incoming.","충돌은 일괄 선택에서 제외됩니다. 직접 선택해야 바뀝니다.")}</small>}
        {preview?<pre className="mc-diff mc-preview">{combine(data.review,picked)||t("(empty file)","(빈 파일)")}</pre>:
        <div className="mc-diff">{data.review.edits.map((edit,i)=>edit.conflict!==undefined?
          <MergeConflict key={i} edit={edit} disabled={saving} ko={ko} incoming={picked.has(i)}
            choose={incoming=>{const next=new Set(picked);if(incoming)next.add(i);else next.delete(i);setPicked(next);}}/>:
          <label key={i}>
          <input type="checkbox" disabled={saving} checked={picked.has(i)} onChange={()=>{const next=new Set(picked);if(!next.delete(i))next.add(i);setPicked(next);}}/> L{edit.at+1}
          {!!edit.before.length&&<pre className="mc-minus">− {edit.before.join("")}</pre>}
          {!!edit.after.length&&<pre className="mc-plus">+ {edit.after.join("")}</pre>}
        </label>)}</div>}
        <div className="desk-options">
        {!preview && data.review.edits.length>data.review.conflicts && <button disabled={saving} onClick={()=>setPicked(toggleSafe(data.review,picked))}>{data.review.edits.every((e,i)=>e.conflict!==undefined||picked.has(i))?
          t("Deselect","선택 해제"):data.review.conflicts?t("Select safe","충돌 제외 선택"):t("Select all","전체 선택")}</button>}
        <button disabled={saving} onClick={()=>setPreview(!preview)}>{preview?t("Back","선택 수정"):t("Preview","미리보기")}</button>
        <button className="preset-btn primary" disabled={saving||!picked.size} onClick={save}>{work.basic?(picked.size?proceed:t("Select edits","변경 선택 필요")):t("Apply to this PC","이 PC에 적용")+" · "+picked.size}</button></div>
      </>}
    </>}
    {!saving && (saved || !picked.size) && <div className="desk-options">
      {saved && <button onClick={()=>reload(n=>n+1)}>{t("Compare again","다시 비교")}</button>}
      {nextFile && <button title={nextFile} onClick={()=>step(nextFile)}>{t("Next file","다음 파일")} →</button>}
      {next && (!work.basic || !nextFile) && <button onClick={next.open}>{t("Review","검토")} · {next.name} →</button>}
      {applied && <button className={work.basic && (nextFile || next)?"preset-btn":"preset-btn primary"} onClick={()=>work.inspect(m.path,"checks")}>
        {t("Check merged work","병합 결과 검사")} →</button>}
    </div>}
  </Sheet>;
}
