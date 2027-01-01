import type { IdeApi } from "../../../shared/api";
import type { FanoutAgent } from "../../../shared/fanout";
import { readable } from "../../../shared/selectiveMerge";
import { threeWay } from "../../../shared/threeWay";
import type { Handoff } from "../../../shared/handoff";
import type { WorkCopy } from "../../../shared/workspace";
import type { Ledger } from "./model";
export type { WorkCopy } from "../../../shared/workspace";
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

// The desktop host can change its loopback port between launches. Use the
// workspace ledger, which travels with the profile, instead of origin storage.
export function readCopy(ledger:Ledger,root:string,path:string,branch:string){
  if(!branch.startsWith("fanout/") || !Array.isArray(ledger.copies))return;
  return ledger.copies.find(c=>c.root===root && c.path===path && c.branch===branch && c.start && c.base);
}
export function saveCopy(ledger:Ledger,copy:WorkCopy):Ledger{
  const previous=ledger.copies ?? [];
  return {...ledger,copies:[copy,...previous.filter(c=>c.root!==copy.root || c.path!==copy.path)].slice(0,500)};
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
