import { ChevronDown, FolderGit2 } from "lucide-react";
import type { useWorkspaceState } from "../../hooks/useWorkspaceState";

export function ProjectPicker({ws,path,ko,busy}:{
  ws:ReturnType<typeof useWorkspaceState>;path:string;ko:boolean;busy:boolean;
}){
  return <label className="project-picker" title={path}>
    <FolderGit2 size={16}/>
    <select aria-label={ko?"프로젝트":"Project"} value={path} disabled={busy}
      onChange={e=>ws.setActiveWorktreePath(ws.repos.find(r=>r.path===e.target.value)?.worktrees.find(w=>w.isMain)?.path ?? e.target.value)}>
      {ws.repos.map(r=><option key={r.path} value={r.path}>{r.name}</option>)}
    </select>
    <ChevronDown size={13}/>
  </label>;
}
