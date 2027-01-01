import {useSyncExternalStore} from "react";
import type {Request,Result} from "../../../shared/sharing";

let current:{info?:Result;error?:string;waiting?:boolean}={};
let timer:ReturnType<typeof setTimeout>|undefined;
const listeners=new Set<()=>void>();
function update(value:typeof current){
  current=value;
  listeners.forEach(f=>f());
}
let generation=0;
export async function control(path:string,op:"status"|"private"|"quick"|"stop",req?:Request){
  if(!window.ide.share)return;
  const id=++generation;
  clearTimeout(timer);
  if(op!=="status") update({info:current.info,waiting:true});
  try{
    const info=await window.ide.share(path,op,req);
    if(id!==generation)return;
    update({info});
    if(info.state==="active"||info.state==="starting"){
      timer=setTimeout(()=>void control("","status"),info.state==="starting"?600:3500);
    }
  }catch(err){
    if(id!==generation)return;
    update({error:String(err),info:op==="stop"?current.info:undefined});
    if(op==="stop"||String(err).includes("SHARE_BUSY"))timer=setTimeout(()=>void control("","status"),1200);
  }
}
function subscribe(cb:()=>void){
  listeners.add(cb);
  if(listeners.size===1 && !current.info && !current.waiting)void control("","status");
  return ()=>{listeners.delete(cb);};
}
export function useSharing(){
  return useSyncExternalStore(subscribe,()=>current,()=>current);
}
