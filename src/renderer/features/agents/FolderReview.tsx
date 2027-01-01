import { useEffect, useState } from "react";
import type { WorktreeInfo } from "../../../shared/workspace";
import type { IdeApi } from "../../../shared/api";

type Preview=Awaited<ReturnType<NonNullable<IdeApi["reviewFolderFile"]>>>;
type Props={root:string;tree:WorktreeInfo;ko:boolean;busy:boolean;blocked:boolean;lock:(busy:boolean)=>void;refresh:()=>void};

export function FolderReview({root,tree,ko,busy,blocked,lock,refresh}:Props){
  const t=(en:string,kr:string)=>ko?kr:en;
  const [files,setFiles]=useState<string[]>();
  const [file,select]=useState("");
  const [preview,show]=useState<Preview>();
  const [error,fail]=useState("");
  const api=window.ide;
  useEffect(()=>{
    let live=true;
    api.gitStatus(tree.path).then(changes=>{
      if(!live)return;
      const paths=changes.map(c=>c.path);
      setFiles(paths);select(paths[0]??"");
    }).catch(e=>{if(live)fail(String(e));});
    return ()=>{live=false;};
  },[tree.path,blocked]);
  useEffect(()=>{
    if(!file)return;
    let live=true;
    show(undefined);fail("");
    api.reviewFolderFile!(root,tree.path,file).then(result=>{if(live)show(result);})
      .catch(e=>{if(live)fail(String(e));});
    return ()=>{live=false;};
  },[root,tree.path,file]);
  async function apply(){
    if(!preview?.verified || preview.conflict || preview.applied || busy || blocked)return;
    lock(true);fail("");
    try{
      show(await api.reviewFolderFile!(root,tree.path,file,preview.after));
      refresh();
    }catch(e){fail(String(e));}
    finally{lock(false);}
  }
  return <section className="safe-panel">
    <strong>{root}</strong>
    <p>{tree.copied?t("Source files copied","작업본에 복사한 소스 파일")+" · "+tree.copied:
      t("Started with an empty copy. The dataset stays in the original folder.","복사할 코드가 없어 빈 작업본에서 시작했습니다. 데이터셋은 원본에 그대로 있습니다.")}</p>
    {blocked && <p>{t("Wait until the task finishes.","작업이 끝날 때까지 기다려 주세요.")}</p>}
    {files?.length===0 && <p>{t("No changes to review.","변경된 파일이 없습니다.")}</p>}
    {!!files?.length && <select disabled={busy} aria-label={t("Changed file","변경 파일")} value={file}
      onChange={e=>{show(undefined);select(e.target.value);}}>
      {files.map(path=><option key={path} value={path}>{path}</option>)}
    </select>}
    {preview && <>
      {preview.before!==null && <details><summary>{t("Before","작업 전")}</summary><pre>{preview.before}</pre></details>}
      <p>{preview.before===null?t("New file","새 파일"):t("After","작업 후")}</p>
      <pre>{preview.after}</pre>
      {preview.conflict?<p role="alert">{t("The original changed. It will not be overwritten.","원본이 변경되어 덮어쓰기를 막았습니다.")}</p>:
       preview.applied?<p role="status">{t("Applied","원본 반영 완료")}</p>:
       !preview.verified?<p role="alert">{t("Verification is incomplete or the copy changed. Ask the team to check it again.","검증이 끝나지 않았거나 작업본이 변경됐습니다. 추가 요청으로 다시 검증하세요.")}</p>:
       <button className="primary" disabled={busy || blocked} onClick={()=>void apply()}>{t("Apply this file","이 파일만 반영")}</button>}
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
