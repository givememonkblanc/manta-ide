import { useEffect, useMemo, useRef, useState } from "react";
import type { ChatThread } from "../../../shared/types";
import type { useWorkspaceState } from "../../hooks/useWorkspaceState";
import { attention, conversation, output, overlaps, scanTrees, terminal, type Agent, type Pulse, type Scan } from "./model";

export function useAgents(ws: ReturnType<typeof useWorkspaceState>, threads:ChatThread[], visible:boolean) {
  const {repos,sessions,ledger,setLedger} = ws;
  const [now,tick] = useState(Date.now);
  const pulses = useRef(new Map<string,Pulse>());
  const [scans,setScans] = useState<Scan[]>([]);
  const [refresh,refreshNow] = useState(0);
  const [scanning,setScanning] = useState(false);
  const trees = useMemo(()=>repos.flatMap(repo=>repo.worktrees.map(tree=>({...tree,repo}))),[repos]);
  const paths = useMemo(()=>new Set(trees.map(t=>t.path)),[trees]);
  const key = JSON.stringify(trees.filter(t=>t.repo.isGit || t.folderTeam).map(t=>[t.repo.path,t.path,t.branch,t.head]));
  useEffect(()=>{
    const ids=new Set(sessions.map(s=>s.id));
    const timer = setInterval(()=>tick(Date.now()),visible || sessions.some(s=>s.running && s.preset!=="shell") ? 2000 : 60000);
    const off = window.ide.onTerminalData(({sessionId,data,seq})=>{
      if (!ids.has(sessionId)) return;
      const map = pulses.current;
      map.set(sessionId,output(map.get(sessionId),data,seq,Date.now()));
    });
    return ()=>{clearInterval(timer);off();};
  },[visible,sessions]);
  useEffect(()=>{
    const valid = new Set(sessions.map(s=>s.id));
    for (const id of pulses.current.keys()) if (!valid.has(id)) pulses.current.delete(id);
    let live = true;
    for (const s of sessions) if (!pulses.current.has(s.id)) {
      void window.ide.getTerminalBuffer(s.id).then(({buffer,lastSeq})=>{
        if (live && buffer) pulses.current.set(s.id,output(pulses.current.get(s.id),buffer,lastSeq,Date.now()));
      }).catch(()=>{});
    }
    return ()=>{live=false;};
  },[sessions]);
  useEffect(()=>{
    const control = new AbortController();
    let timer:number;
    async function scan() {
      setScanning(true);
      const results = await scanTrees(trees.filter(t=>t.repo.isGit || t.folderTeam),window.ide,control.signal);
      if (control.signal.aborted) return;
      setScans(results);
      setScanning(false);
      timer = window.setTimeout(scan,visible ? 15000 : 60000);
    }
    void scan();
    return ()=>{control.abort();clearTimeout(timer);};
  },[key,refresh,visible]);

  const agents = useMemo(()=>[
    ...threads.filter(t=>paths.has(t.worktreePath) && (t.busy || t.messages.length)).map(conversation),
    ...sessions.filter(s=>paths.has(s.worktreePath)).map(s=>terminal(s,pulses.current.get(s.id),now))
  ].sort((a,b)=>b.created-a.created),[threads,paths,sessions,now]);
  const current = useMemo(()=>scans.filter(s=>paths.has(s.tree.path)),[scans,paths]);
  const risks = useMemo(()=>overlaps(current),[current]);
  const inbox = agents.filter(a=>attention(a) && !ledger.seen.includes(a.ticket))
    .sort((a,b)=>Number(a.state==="review")-Number(b.state==="review") || b.time-a.time);
  const acknowledge = (a:Agent)=>setLedger(l=>({...l,seen:[a.ticket,...l.seen.filter(id=>id!==a.ticket)].slice(0,500)}));
  // Record state changes only. Never persist terminal output, prompts or responses here.
  const last = useRef(new Map<string,string>());
  useEffect(()=>{
    if (!ws.ready) return;
    const keys = new Set(agents.map(a=>a.key));
    for (const id of last.current.keys()) if (!keys.has(id)) last.current.delete(id);
    const events:typeof ledger.history = [];
    for (const a of agents) {
      const prev = last.current.get(a.key);
      if (prev===a.ticket) continue;
      last.current.set(a.key,a.ticket);
      if (!prev && ledger.history.some(h=>h.ticket===a.ticket)) continue;
      events.push({key:a.key,path:a.path,engine:a.engine,state:a.state,
        time:prev ? Date.now() : a.time,ticket:a.ticket});
    }
    if (events.length) setLedger(l=>({...l,history:[...events,...l.history].slice(0,300)}));
  },[ws.ready,agents,ledger.history,setLedger]);
  return {threads,trees,agents,inbox,acknowledge,risks,scans:current,scanning,refresh:()=>refreshNow(n=>n+1),now};
}
