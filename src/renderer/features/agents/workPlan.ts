import type { IdeApi } from "../../../shared/api";
import type { FanoutAgent } from "../../../shared/fanout";
import { readable } from "../../../shared/selectiveMerge";
import { threeWay } from "../../../shared/threeWay";
import type { Handoff } from "../../../shared/handoff";
import type { Trial } from "../studio/guided";
import type { Overlap } from "./model";

export type Connection=Awaited<ReturnType<NonNullable<IdeApi["checkModelConnection"]>>>;
export function available(info?:Connection):FanoutAgent[]{
  const e=info?.engines;
  const agents:FanoutAgent[]=[];
  function add(id:string,label:string) {agents.push({id,label,kind:"chat",target:id});}
  if(e?.codexInstalled && e.codexSignedIn) add("codex","Codex");
  if(info?.connected) add("manta-native","Manta");
  if(e?.opencodeInstalled) add("opencode","OpenCode");
  if(e?.claudeInstalled) add("claude","Claude Code");
  if(e?.agyInstalled) add("agy","Antigravity");
  return agents;
}

export type WorkCopy=Trial & {time:number; label:string; applied?:number; restored?:number};
const key=(root:string,path:string)=>"manta.work.v1."+JSON.stringify([root,path]);
export function readCopy(root:string,path:string,branch:string|null){
  try{
    const copy:WorkCopy=JSON.parse(localStorage.getItem(key(root,path)) || "null");
    if(copy?.path===path && copy.branch===branch && branch?.startsWith("fanout/") && copy.start && copy.base) return copy;
  }catch{ /* Keep manual review available if profile storage is unavailable. */ }
}
export function saveCopy(root:string,copy:WorkCopy){
  localStorage.setItem(key(root,copy.path),JSON.stringify(copy));
}

// A handoff is only a hint. Recheck the exact pair and file after each scan:
// partial picks, later edits, and unreadable files must remain reviewable.
export async function resolved(risk:Overlap,items:Handoff[],api:Pick<IdeApi,"readFile"|"gitMergeBaseFile">){
  if(risk.trees.length!==2) return false;
  for(const target of risk.trees){
    const source=risk.trees.find(w=>w.path!==target.path)!;
    if(!items.some(h=>h.path===target.path && h.recent.some(e=>e.file===risk.file &&
      e.source.kind==="tree" && e.source.id===source.path))) continue;
    try{
      const [a,b,base]=await Promise.all([api.readFile(target.path,risk.file),api.readFile(source.path,risk.file),
        api.gitMergeBaseFile(source.path,target.path,risk.file)]);
      return readable(a) && readable(b) && threeWay(base,a.content,b.content)?.edits.length===0;
    }catch{return false;}
  }
  return false;
}
