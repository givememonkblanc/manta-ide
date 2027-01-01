import { useState } from "react";
import type { ChatThread } from "../../../shared/chat";
import { MarkdownBlock } from "../chat/MarkdownBlock";

export function teamStep(name:string,ko:boolean){
  if(!ko)return name;
  if(name==="Pado · Task")return "Pado · 업무 인계";
  if(name==="Pado · Record")return "Pado · 검증 결과 기록";
  const [agent,action]=name.split(" · ");
  const label=({Plan:"업무 분배",Build:"작업",Verify:"독립 검증",Fix:"자동 수정"} as Record<string,string>)[action];
  return label?agent+" · "+label:name;
}

export function TaskResult({thread,ko,details,done,review,blocked,started}:{
  thread:ChatThread;ko:boolean;details:()=>void;done:()=>void;review?:()=>void;blocked:boolean;started:()=>void;
}){
  const t=(en:string,kr:string)=>ko?kr:en;
  const [draft,write]=useState("");
  const [sending,lock]=useState(false);
  const [error,fail]=useState("");
  const last=thread.messages.at(-1);
  const team=thread.backend==="team";
  const answer=last?.role==="assistant"?last:undefined;
  const request=[...thread.messages].reverse().find(m=>m.role==="user");
  const tool=answer?.toolCalls?.find(c=>c.status==="running");
  const failed=answer?.toolCalls?.filter(c=>c.status==="failed").length??0;
  const busy=thread.busy||sending;
  const linked=team && answer?.toolCalls?.find(c=>c.name==="Pado · Task" && c.status==="completed")?.output;
  const steps=team && answer?.toolCalls?.map(step=>{
    const check=step.name.startsWith("Manta · ");
    const failed=step.status==="failed" || (check && step.output && !step.output.split("\n")[0].endsWith("exit 0"));
    return <div key={step.id}>
      <small>{failed?"!":step.status==="completed"?"✓":busy?"●":"–"} {teamStep(step.name,ko)}</small>
      {step.output && <TeamReport name={step.name} output={step.output} ko={ko}/>}
    </div>;
  });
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
      {team && thread.messages.length>2 && <><small>{t("Goal","목표")}</small><p>{thread.messages[0].content}</p></>}
      {linked && <p>{linked}</p>}
      <small>{t("Request","요청")}</small><p>{request?.content}</p>
      <small>{busy?t("In progress","진행 중"):team?t("Result","결과"):t("Response","AI 답변")}</small>
      {team && (busy?steps:<details><summary>{t("Team activity","협업 과정")} · {steps && steps.length || 0}</summary>{steps}</details>)}
      {!team && tool && <p>{t("Running","실행 중")} · {["command_execution","run_command"].includes(tool.name)?t("Terminal command","터미널 명령"):tool.name}</p>}
      {answer?.error==="Task stopped by user"?<p>{t("Task stopped. Check any pending edits before continuing.","작업을 중지했습니다. 중지 전 변경된 파일을 확인하고 이어서 요청하세요.")}</p>:team && answer?.error?null:answer?.content?<MarkdownBlock text={team && ko?answer.content.replace(/ · exit 0$/, " · 검사 통과"):answer.content}/>:busy && !tool?<p>{t("Waiting for a response…","답변을 기다리고 있습니다…")}</p>:null}
      {answer?.error && answer.error!=="Task stopped by user" && <p role="alert">{answer.error}</p>}
      {!team && failed>0 && <p role="alert">{t("Some actions failed. Check details before using the result.","실패한 단계가 있습니다. 결과를 반영하기 전에 상세 내용을 확인하세요.")}</p>}
    </div>
    {!blocked && <textarea rows={2} value={draft} disabled={sending} onChange={e=>write(e.target.value)}
      placeholder={team?t("Clarify the same goal…","같은 목표에 대해 추가로 요청하세요."):t("Ask this agent to continue…","이 AI에게 추가로 요청할 내용을 적어 주세요.")}/>}
    {error && <p role="alert">{error}</p>}
    <div className="task-buttons">
      <button onClick={details}>{t("Full conversation","전체 대화")}</button>
      {review && !busy && <button onClick={review}>{t("Review changes","변경 검토")}</button>}
      {!busy && !draft && <button onClick={done}>{t("Mark reviewed","확인 완료")}</button>}
      {!blocked && <button className="ah-primary" disabled={!draft.trim()||busy} onClick={()=>void send()}>{t("Follow up","추가 요청")}</button>}
    </div>
  </div>;
}

function TeamReport({name,output,ko}:{name:string;output:string;ko:boolean}){
  if(name.endsWith(" · Plan") || name.endsWith(" · Verify")){
    try {
      const data=JSON.parse(output.replace(/^```json|```$/g,""));
      if(typeof data.evidence==="string")return data.decision==="pass"?null:<p>{data.evidence}</p>;
      if(typeof data.firstTask==="string" && typeof data.secondTask==="string"){
        const first=data.first==="codex"?"Codex":"OpenCode";
        return <p>{first} · {data.firstTask}<br/>{first==="Codex"?"OpenCode":"Codex"} · {data.secondTask}</p>;
      }
    } catch { /* malformed decisions remain inspectable */ }
  }
  return <details><summary>{name.startsWith("Manta")?output.split("\n")[0]:ko?"작업 내용":"Work report"}</summary><p>{output}</p></details>;
}
