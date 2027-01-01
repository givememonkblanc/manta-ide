import { useCallback, useEffect, useRef, useState } from "react";
import { combineHosts, localHost, rpc, type Fleet, type Host, type HostStatus } from "./model";

// A slow or lost SSH connection must not block other screens or their controls.
export function useFleet(enabled:boolean,live:boolean){
  const [hosts,setHosts]=useState<HostStatus[]>([localHost]);
  const [error,report]=useState("");
  const revision=useRef(0);
  const pending=useRef(new Map<string,number>());
  const refresh=useCallback(async(force=true)=>{
    if(!enabled)return;
    const ticket=++revision.current;
    try{
      const list=[localHost,...await rpc<Host[]>("hosts")];
      if(ticket!==revision.current)return;
      report("");
      const keys=new Set(list.filter(h=>h.enabled).map(h=>h.key));
      for(const key of pending.current.keys())if(!keys.has(key))pending.current.delete(key);
      setHosts(prev=>list.map(h=>h.enabled?{...prev.find(p=>p.key===h.key),...h}:h));
      await Promise.all(list.map(async host=>{
        const key=host.key;
        if(!host.enabled || (!force && pending.current.has(key)))return;
        pending.current.set(key,ticket);
        let next:HostStatus;
        try{ next={...host,fleet:await rpc<Fleet>("list",{host:key})}; }
        catch(e){ next={...host,error:String(e)}; }
        if(pending.current.get(key)!==ticket)return;
        pending.current.delete(key);
        setHosts(rows=>rows.map(r=>r.key===key?next:r));
      }));
    }catch(e){if(ticket===revision.current)report(String(e));}
  },[enabled]);
  useEffect(()=>{
    if(!enabled)return;
    void refresh();
    const update=()=>{if(!document.hidden)void refresh(false);};
    const timer=setInterval(update,live?5000:20000);
    window.addEventListener("focus",update);
    return ()=>{
      ++revision.current;pending.current.clear();
      clearInterval(timer);window.removeEventListener("focus",update);
    };
  },[enabled,live,refresh]);
  return {hosts,fleet:combineHosts(hosts),connection:error||hosts[0].error||"",refresh};
}
export type FleetState=ReturnType<typeof useFleet>;
