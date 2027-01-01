import { createContext, useContext } from "react";
import { ArrowRight } from "lucide-react";
import type { Application, Handoff } from "../../../shared/handoff";
import type { CheckResult } from "../../../shared/check";
import { useLastCheck } from "./checkHistory";
import type { RepoState } from "../../../shared/types";
import { nextAction } from "../../../shared/handoff";

type Work = {
  basic:boolean;
  items: Handoff[];
  acceptedFiles?: Handoff[];
  applied: (path:string, entry:Application, check?:{command:string;result:CheckResult})=>void;
  inspect: (path:string,page:"checks"|"report")=>boolean;
  resume: (path:string, entry:Application)=>boolean;
  draftFix?: (path:string,text:string)=>boolean;
  finish: (path:string)=>void;
};
export const WorkContext = createContext<Work | null>(null);
export function useWork() {
  const work=useContext(WorkContext);
  if (!work) throw Error("Missing work context");
  return work;
}

/** Use the existing toolbar so switching views never stacks two progress bars. */
export function ContinueWork({ko,repos,active,disabled}:{
  ko:boolean;repos:RepoState[];active:string|null;disabled?:boolean;
}) {
  const {items,inspect}=useWork();
  const item=items.find(i=>i.path===active) ?? items[0];
  const receipt=useLastCheck(item?.path ?? "");
  if (!item) return null;
  const repo=repos.find(r=>r.worktrees.some(w=>w.path===item.path));
  const tree=repo?.worktrees.find(w=>w.path===item.path);
  if (!tree || !repo) return null;
  const step=nextAction(tree.head,receipt);
  const labels=ko?{check:"변경 검사",fix:"실패 확인",finish:"결과 확인"}:
    {check:"Check changes",fix:"Review failure",finish:"Review result"};
  return <button className="work-continue" disabled={disabled} title={item.path}
    onClick={()=>inspect(item.path,step==="check"?"checks":"report")}>
    {item.path!==active && repo.name+" / "+tree.branch+" · "}{labels[step]} <ArrowRight size={13}/>
  </button>;
}
