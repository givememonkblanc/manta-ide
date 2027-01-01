import { useState } from "react";
import type { ChatThread } from "../../../shared/chat";
import { MarkdownBlock } from "../chat/MarkdownBlock";

export function TaskResult({thread,ko,details,done,review,blocked,started}:{
  thread:ChatThread;ko:boolean;details:()=>void;done:()=>void;review?:()=>void;blocked:boolean;started:()=>void;
}){
  const t=(en:string,kr:string)=>ko?kr:en;
  const [draft,write]=useState("");
  const [sending,lock]=useState(false);
  const [error,fail]=useState("");
  const last=thread.messages.at(-1);
  const answer=last?.role==="assistant"?last:undefined;
  const request=[...thread.messages].reverse().find(m=>m.role==="user");
  const tool=answer?.toolCalls?.find(c=>c.status==="running");
  const failed=answer?.toolCalls?.filter(c=>c.status==="failed").length??0;
  const busy=thread.busy||sending;
  const send=async()=>{
    if(!draft.trim()||busy||blocked)return;
    lock(true);fail("");started();
    try{
      await window.ide.chatSend(thread.id,draft.trim(),[]);
      write("");
    }catch(e){fail(String(e));}
    finally{lock(false);}
  };
  return <div className="task-result">
    <div className="task-answer">
      <small>{t("Request","요청")}</small><p>{request?.content}</p>
      <small>{busy?t("In progress","진행 중"):t("Response","AI 답변")}</small>
      {tool && <p>{t("Running","실행 중")} · {["command_execution","run_command"].includes(tool.name)?t("Terminal command","터미널 명령"):tool.name}</p>}
      {answer?.error==="Task stopped by user"?<p>{t("Task stopped. Check any pending edits before continuing.","작업을 중지했습니다. 중지 전 변경된 파일을 확인하고 이어서 요청하세요.")}</p>:answer?.content?<MarkdownBlock text={answer.content}/>:busy?<p>{t("Waiting for a response…","답변을 기다리고 있습니다…")}</p>:null}
      {answer?.error && answer.error!=="Task stopped by user" && <p role="alert">{answer.error}</p>}
      {failed>0 && <p role="alert">{t("Some actions failed. Check details before using the result.","실패한 단계가 있습니다. 결과를 반영하기 전에 상세 내용을 확인하세요.")}</p>}
    </div>
    {!blocked && <textarea rows={2} value={draft} disabled={sending} onChange={e=>write(e.target.value)}
      placeholder={t("Ask this agent to continue…","이 AI에게 추가로 요청할 내용을 적어 주세요.")}/>}
    {error && <p role="alert">{error}</p>}
    <div className="task-buttons">
      <button onClick={details}>{t("Full conversation","전체 대화")}</button>
      {review && !busy && <button onClick={review}>{t("Review changes","변경 검토")}</button>}
      {!busy && !draft && <button onClick={done}>{t("Mark reviewed","확인 완료")}</button>}
      {!blocked && <button className="ah-primary" disabled={!draft.trim()||busy} onClick={()=>void send()}>{t("Follow up","추가 요청")}</button>}
    </div>
  </div>;
}
