import { useCallback, useEffect, useRef, useState } from "react";
import { rpc, type Fleet } from "./model";

// One snapshot supplies both the overview and the Live grid. A mutation can
// invalidate a poll already in flight, including the initial empty snapshot.
export function useFleet(enabled:boolean,live:boolean){
  const [fleet,setFleet]=useState<Fleet>();
  const [connection,report]=useState("");
  const revision=useRef(0);
  const pending=useRef(false);
  const refresh=useCallback(async(force=true)=>{
    if(!enabled || (!force && pending.current))return;
    const ticket=++revision.current;
    pending.current=true;
    try{
      const next=await rpc<Fleet>("list");
      if(ticket===revision.current){setFleet(next);report("");}
    }catch(e){
      if(ticket===revision.current){setFleet(undefined);report(String(e));}
    }finally{if(ticket===revision.current)pending.current=false;}
  },[enabled]);
  useEffect(()=>{
    if(!enabled)return;
    void refresh();
    const update=()=>{if(!document.hidden)void refresh(false);};
    const timer=setInterval(update,live?5000:20000);
    window.addEventListener("focus",update);
    return ()=>{
      ++revision.current;pending.current=false;
      clearInterval(timer);window.removeEventListener("focus",update);
    };
  },[enabled,live,refresh]);
  return {fleet,connection,refresh};
}
export type FleetState=ReturnType<typeof useFleet>;
