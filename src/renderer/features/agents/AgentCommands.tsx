import { useEffect, useState } from "react";

export function AgentCommands({ko}:{ko:boolean}){
  const [open,setOpen]=useState(false);
  const [tools,setTools]=useState<{engine:string;managed:boolean}[]>([]);
  const [agent,setAgent]=useState("");
  const [query,setQuery]=useState("");
  const [rows,setRows]=useState<string[]>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    let active=true;
    if(!open)return;
    setError(false);
    setRows(undefined);
    window.ide.padoCommands?.(agent).then(data=>{
      if(!active)return;
      if(Array.isArray(data))setTools(data.filter(t=>t.installed));
      else setRows(data.matches);
    }).catch(()=>{if(active)setError(true);});
    return ()=>{active=false;};
  },[agent,open]);
  const matches=rows?.filter(text=>text.toLowerCase().includes(query.trim().toLowerCase()));
  return <details className="team-source agent-commands" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>{ko?"AI 명령어 찾기":"Find agent commands"}</summary>
    <label>
      <select value={agent} aria-label={ko?"설치된 AI":"Installed agent"} onChange={e=>setAgent(e.target.value)}>
        <option value="">{ko?"설치된 AI 선택":"Select an installed agent"}</option>
        {tools.map(t=><option key={t.engine} value={t.engine}>{t.engine}{t.managed?"":ko?" · 도움말만":" · Help only"}</option>)}
      </select>
      <input type="search" aria-label={ko?"명령어 검색":"Search commands"} placeholder={ko?"예) resume, model":"e.g. resume, model"} value={query} onChange={e=>setQuery(e.target.value)}/>
    </label>
    {error?<small role="alert">{ko?"도움말을 불러올 수 없습니다.":"Help is unavailable."}</small>:agent &&
      <div className="agent-help">
        <small>{matches ? (ko?"설치된 버전의 --help · 실행하지 않음":"Local --help · Reference only")+" ("+matches.length+")":ko?"불러오는 중…":"Loading…"}</small>
        {matches?.map((text,i)=><p key={i}>{text}</p>)}
      </div>}
  </details>;
}
