import { useEffect, useRef, useState, type PointerEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { coordinates, keyName, rpc, type Input } from "./model";

export function Screen({id,control,ko,off,zoom,quality}:{id:string;control:boolean;ko:boolean;off:()=>void;zoom:()=>void;quality:number}){
  const [error,setError]=useState("");
  const [loaded,show]=useState(false);
  const [inputError,report]=useState("");
  const img=useRef<HTMLImageElement>(null);
  const surface=useRef<HTMLDivElement>(null);
  const stream=useRef<Input[]>([]);
  const sending=useRef(false);
  const delay=useRef(quality);
  delay.current=quality;
  const drag=useRef<["up",number,number,number]|undefined>(undefined);
  useEffect(()=>{
    let alive=true;
    let timer:number;
    let failures=0;
    const next=async()=>{
      if (!alive) return;
      if (!document.hidden) {
        try {
          const frame=await rpc<string>("frame",{id});
          if (!alive) return;
          if(img.current) img.current.src="data:image/jpeg;base64,"+frame;
          failures=0; setError("");
        } catch(e) {
          if(!alive)return;
          if(++failures>2)setError(String(e));
        }
      }
      timer=window.setTimeout(next,failures?1600:delay.current);
    };
    void next();
    return ()=>{alive=false;clearTimeout(timer);void rpc("detach",{id}).catch(()=>{});};
  },[id]);
  useEffect(()=>{if(control)surface.current?.focus();},[control]);
  const push=async(event:Input)=>{
    const queue=stream.current;
    if(event[0]==="move" && queue.at(-1)?.[0]==="move")queue.pop();
    queue.push(event);
    if(sending.current)return;
    sending.current=true;
    try {
      while(queue.length)await rpc("input",{id,events:queue.splice(0,40)});
      report("");
    } catch(e){queue.length=0;report(String(e));}
    finally {sending.current=false;}
  };
  const release=()=>{
    const end=drag.current;
    if(end)void push(end);
    drag.current=undefined;
  };
  const point=(e:PointerEvent<HTMLDivElement>,action:"down"|"move"|"up")=>{
    if(!control)return;
    const pos=coordinates(e.currentTarget.getBoundingClientRect(),e.clientX,e.clientY);
    if(action==="up"){release();return;}
    if(!pos)return;
    if(action==="down"){
      e.currentTarget.focus();e.currentTarget.setPointerCapture(e.pointerId);
      drag.current=["up",...pos,e.button+1];
    }
    if(drag.current) {drag.current[1]=pos[0];drag.current[2]=pos[1];}
    void push([action,...pos,e.button+1]);
  };
  return <div className="mc-screen" data-control={control} tabIndex={control?0:-1} ref={surface}
    aria-label={ko?"가상 데스크톱":"Guest desktop"}
    onContextMenu={e=>e.preventDefault()} onDoubleClick={()=>{if(!control)zoom();}}
    onPointerDown={e=>point(e,"down")} onPointerUp={e=>point(e,"up")} onPointerMove={e=>point(e,"move")}
    onPointerCancel={release} onBlur={release}
    onWheel={e=>{
      if(!control)return;
      const pos=coordinates(e.currentTarget.getBoundingClientRect(),e.clientX,e.clientY);
      if(pos)void push(["wheel",...pos,e.deltaY>0?5:4]);
    }}
    onKeyDown={e=>{
      if(!control)return;
      e.stopPropagation();e.preventDefault();
      if(e.key==="Escape" && e.shiftKey){off();return;}
      const key=keyName(e.nativeEvent);
      if(key)void push(["key",key]);
    }}>
    <img alt="" draggable={false} ref={img} hidden={!loaded} onLoad={()=>show(true)}/>
    {!loaded && !error && <span className="mc-loading" role="status"><LoaderCircle size={19}/>{ko?"화면 연결 중…":"Connecting to desktop…"}</span>}
    {(error||inputError) && <span role="alert">{error||inputError}</span>}
  </div>;
}
