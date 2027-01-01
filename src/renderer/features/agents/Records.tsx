import { useEffect, useState } from "react";
import { History, SearchX, CalendarDays } from "lucide-react";
import type { DeskProps } from "./Home";
import { lastCheck } from "../studio/checkHistory";
import type { WorkCopy } from "./workPlan";

type Acceptance={time:number;branch:string;base:string;task:string;commits:number};
export function Records({ko,ws,data,current,labels,open,copies,query,select}:DeskProps & {
  copies:WorkCopy[]; query:string; select:(path:string)=>void;
}){
  const t=(en:string,kr:string)=>ko?kr:en;
  const [events,show]=useState<Acceptance[]>([]);
  const [offline,warn]=useState(false);
  useEffect(()=>{
    let live=true;
    show([]);warn(false);
    void window.ide.pado?.<Acceptance[]>("/api/history",{root:current.path}).then(list=>{
      if(live && Array.isArray(list))show(list);
    }).catch(()=>{if(live)warn(true);});
    return ()=>{live=false;};
  },[current.path]);
  const matches=(s:string)=>s.toLowerCase().includes(query.trim().toLowerCase());
  const rows=events.map(e=>({time:e.time*1000,title:e.task || e.branch,detail:e.branch+" → "+e.base+" · "+e.commits+t(" commits","개 커밋"),actions:null as React.ReactNode}));
  for(const tree of current.worktrees){
    const path=tree.path;
    const copy=copies.find(c=>c.path===path);
    const check=lastCheck(path) ?? copy?.check;
    const files=data.scans.find(s=>s.tree.path===path)?.files.join(", ") ?? "";
    const agents=data.agents.filter(a=>a.path===path);
    const review=<button onClick={()=>copy?select(path):open(path,undefined,true)}>{copy?.undo?t("Review / restore","반영 확인·복원"):t("Changes","변경 확인")}</button>;
    const summary=check?(check.passed?t("Passed","검사 통과"):t("Failed","검사 실패"))+("command" in check?" · "+check.command:"")+" · "+check.duration+" ms":"";
    const agent=copy && agents[0];
    if(copy){
      const status=copy.restored?t("Restored","복원 완료"):copy.undo?t("Applied","원본 반영 완료"):
        agent?labels[agent.state]:t("Copy created","작업본 생성");
      rows.push({time:Math.max(copy.restored || copy.applied || copy.time,check?.time || 0,agent?.time || 0),
        title:copy.label+" · "+status+(agent?" · "+agent.title:""),
        detail:[summary,files,copy.undo?.mergedHead.slice(0,10),agent?.tokens!=null?agent.tokens+" tokens":"",
          agent?.usd!=null?"$"+agent.usd.toFixed(2):""].filter(Boolean).join(" · ") || tree.branch,
        actions:<>{agent && <button onClick={()=>open(path,agent)}>{t("Open","열기")}</button>}{review}</>});
    }else if(check)rows.push({time:check.time,title:summary,detail:tree.branch,actions:review});
    const seen=new Set<string>();
    for(const h of ws.ledger.history.filter(h=>h.path===path).sort((a,b)=>b.time-a.time)){
      if(agent?.key===h.key || seen.has(h.key))continue;
      seen.add(h.key);
      const a=agents.find(x=>x.key===h.key);
      const usage=[a?.tokens!=null?a.tokens+" tokens":"",a?.usd!=null?"$"+a.usd.toFixed(2):""].filter(Boolean).join(" · ");
      rows.push({time:h.time,title:a?.title || h.engine,detail:[h.engine,labels[h.state as keyof typeof labels],tree.branch,files,usage].filter(Boolean).join(" · "),
        actions:<>{a && <button onClick={()=>open(path,a)}>{t("Open","열기")}</button>}{!copy && files && review}</>});
    }
  }
  const found=rows.filter(r=>matches(r.title+" "+r.detail)).sort((a,b)=>b.time-a.time);
  return <>
    {offline && <small>{t("CLI history unavailable. Showing desktop records.","CLI 기록을 불러오지 못해 데스크톱 기록만 표시합니다.")}</small>}
    {!found.length?<div className="record-empty">{query?<SearchX size={26}/>:<History size={26}/>}<p>{query?t("No matches","검색 결과가 없어요"):t("Your work and checks will appear here.","작업과 검사 결과가 여기에 쌓여요.")}</p></div>:
      found.map((r,i)=><div key={i} className="ah-row record-row"><CalendarDays size={17}/><strong>{r.title}<small>{new Date(r.time).toLocaleString()} · {r.detail}</small></strong>{r.actions}</div>)}
  </>;
}
