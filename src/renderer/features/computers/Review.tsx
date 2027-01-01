import { useEffect, useState } from "react";
import { combine, compareText, type Review } from "../../../shared/selectiveMerge";
import { Sheet } from "../desk/DeskRail";
import { rpc, safeFile, type Machine } from "./model";

export function DesktopReview({m,ko,close,refresh}:{m:Machine;ko:boolean;close:()=>void;refresh:()=>void}){
  const t=(en:string,kr:string)=>ko?kr:en;
  const [files,setFiles]=useState<string[]>();
  const [file,setFile]=useState("");
  const [data,setData]=useState<{before:string|null;review:Review}>();
  const [picked,setPicked]=useState(new Set<number>());
  const [error,setError]=useState("");
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(false);
  const id=m.id;
  useEffect(()=>{
    let live=true;
    void rpc<string[]>("files",{id}).then(list=>{
      if(live){setFiles(list);setFile(list[0]??"");}
    }).catch(e=>live && setError(String(e)));
    return ()=>{live=false;};
  },[id]);
  useEffect(()=>{
    let live=true;
    setData(undefined);setPicked(new Set());setSaved(false);setError("");
    if(!file)return;
    if(!safeFile(file)){setError(t("Unsupported path","지원하지 않는 경로입니다."));return;}
    void Promise.all([rpc<string|null>("local",{id,file}),rpc<string>("read",{id,file})]).then(([before,source])=>{
      if(!live)return;
      const review=compareText(before??"",source);
      if(!review)throw Error(t("Too many changes.","변경 범위가 너무 큽니다."));
      setData({before,review});
    }).catch(e=>live&&setError(String(e)));
    return ()=>{live=false;};
  },[file,id,ko]);
  const save=async()=>{
    if(!data || !picked.size)return;
    setSaving(true);setError("");
    try{
      const {before,review}=data;
      if(await rpc<string>("read",{id,file})!==review.source)throw Error(t("Guest file changed. Reopen review.","게스트 파일이 바뀌었습니다. 검토를 다시 여세요."));
      await rpc("save",{id,file,before,text:combine(review,picked)});
      refresh();setSaved(true);
    } catch(e){setError(String(e));} finally {setSaving(false);}
  };
  return <Sheet title={m.name+" · "+t("Review","변경 검토")} locked={saving} close={()=>{if(!saving)close();}}>
    <p>{t("Compare with the current file on this PC. Checked edits write directly to","현재 PC의 파일과 비교합니다. 체크한 부분을 다음 폴더에 직접 저장합니다.")}</p>
    <code>{m.path}</code>
    <small>{t("First 500 files · UTF-8 up to 256 KiB · Deletions are not imported.","최대 500개 · UTF-8 256 KiB 이하 · 삭제된 파일은 가져오지 않습니다.")}</small>
    {files?.length===0 && <p>{t("No changes.","변경된 파일이 없습니다.")}</p>}
    {!!files?.length && <select disabled={saving} value={file} onChange={e=>setFile(e.target.value)}>{files.map(f=><option key={f}>{f}</option>)}</select>}
    {error && <p role="alert">{error}</p>}
    {saved?<p role="status">{t("Saved locally without staging.","이 PC에 저장했습니다. Git 스테이징은 하지 않았습니다.")}</p>:data && <>
      {!data.review.edits.length?<p>{t("Files match.","같은 내용입니다.")}</p>:<>
        <div className="mc-diff">{data.review.edits.map((edit,i)=><label key={i}>
          <input type="checkbox" disabled={saving} checked={picked.has(i)} onChange={()=>{const next=new Set(picked);if(!next.delete(i))next.add(i);setPicked(next);}}/> L{edit.at+1}
          {!!edit.before.length&&<pre className="mc-minus">− {edit.before.join("")}</pre>}
          {!!edit.after.length&&<pre className="mc-plus">+ {edit.after.join("")}</pre>}
        </label>)}</div>
        <div className="desk-options"><button disabled={saving} onClick={()=>setPicked(picked.size===data.review.edits.length?new Set():new Set(data.review.edits.keys()))}>{t("Toggle all","전체 선택·해제")}</button>
        <button className="preset-btn primary" disabled={saving||!picked.size} onClick={save}>{t("Apply to this PC","이 PC에 적용")} · {picked.size}</button></div>
      </>}
    </>}
  </Sheet>;
}
