export const apps = ["codex","claude","opencode","shell","editor","browser"] as const;
export type AppId = typeof apps[number];
export type Machine = {
  id:string; name:string; state:string; agent:AppId; path:string; head:string;
  cpu:number; memory:number; online:boolean; host?:string;
};
export type Fleet = { ready:boolean; machines:Machine[] };
export type Host={key:string;kind:"local"|"pc"|"server";name:string;alias:string;enabled:boolean};
export type HostStatus=Host & {fleet?:Fleet;error?:string};
export const localHost:Host={key:"",kind:"local",name:"",alias:"",enabled:true};
export function combineHosts(hosts:HostStatus[]):Fleet|undefined{
  const connected=hosts.filter(h=>h.enabled&&h.fleet);
  if(!connected.length)return;
  return {ready:connected.some(h=>h.fleet!.ready),
    machines:connected.flatMap(h=>h.fleet!.machines.map(m=>({...m,host:h.key})))};
}
export type Input = ["key"|"paste",string] | ["move"|"down"|"up"|"wheel",number,number,number];
export type View = {columns:number; order:string[]; hidden:string[]; split:number};
export const defaultView:View={columns:0,order:[],hidden:[],split:50};
export function rpc<T>(op:string, options:Record<string,unknown>={}) {
  return window.ide.computer!<T>({...options,op});
}
export function coordinates(rect:Pick<DOMRect,"left"|"top"|"width"|"height">,x:number,y:number) {
  const scale=Math.min(rect.width/1120,rect.height/700);
  const px=(x-rect.left-rect.width/2)/scale+560;
  const py=(y-rect.top-rect.height/2)/scale+350;
  if (!scale || px<0 || py<0 || px>=1120 || py>=700) return;
  return [Math.floor(px),Math.floor(py)] as const;
}
const names:Record<string,string>={
  ArrowLeft:"Left",ArrowUp:"Up",ArrowRight:"Right",ArrowDown:"Down",Enter:"Return",Escape:"Escape",
  " ":"space",Backspace:"BackSpace",Tab:"Tab",Delete:"Delete",Home:"Home",End:"End",
  PageUp:"Prior",PageDown:"Next",Insert:"Insert",
  "!":"exclam",'"':"quotedbl","#":"numbersign","$":"dollar","%":"percent","&":"ampersand",
  "'":"apostrophe","(":"parenleft",")":"parenright","*":"asterisk","+":"plus",",":"comma",
  "-":"minus",".":"period","/":"slash",":":"colon",";":"semicolon","<":"less","=":"equal",
  ">":"greater","?":"question","@":"at","[":"bracketleft","\\":"backslash","]":"bracketright",
  "^":"asciicircum","_":"underscore","§":"section","\u0060":"grave","{":"braceleft","|":"bar","}":"braceright","~":"asciitilde"
};
export function keyName(e:Pick<KeyboardEvent,"key"|"ctrlKey"|"altKey"|"shiftKey"|"metaKey">) {
  if(e.metaKey) return;
  const key = names[e.key] ?? (/^(?:[A-Za-z0-9]|F[1-9]|F1[0-2])$/.test(e.key) ? e.key : "");
  if(!key) return;
  return [e.ctrlKey&&"ctrl",e.altKey&&"alt",e.shiftKey&&(e.key.length>1||e.ctrlKey||e.altKey)&&"shift",key].filter(Boolean).join("+");
}
export function safeFile(file:string) {
  return file.length>0 && !/[\\:\x00-\x1f]/.test(file) && file.split("/").every(part=>
    part && part!=="." && part!==".." && !/^\.git$/i.test(part) && !/[. ]$/.test(part)
    && !/^(con|prn|aux|nul|git~1|com\d|lpt\d)(\.|$)/i.test(part));
}
export function gridColumns(count:number,width:number,manual:number){
  const fit=Math.max(1,Math.floor((width+12)/372));
  const preferred=count===3||count>4?3:2;
  return Math.max(1,Math.min(count,manual||Math.min(preferred,fit)));
}
export function arrange(list:Machine[],view:View){
  const ids=Array.from(new Set([...view.order,...list.map(m=>m.id)]));
  return ids.flatMap(id=>list.filter(m=>m.id===id&&!view.hidden.includes(id)));
}
