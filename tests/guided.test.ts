import { expect, test } from "bun:test";
import { localPreview, templates, verifyState } from "../src/renderer/features/studio/guided";
import { execute } from "../src/renderer/features/studio/graph";
import type { RepoState, WorkspaceTask } from "../src/shared/types";

const trial = { path:"/copy", branch:"safe/abc", base:"main", start:"aabbccd" };
function project():RepoState {
  return { path:"/app", name:"Example", isGit:true, worktrees:[
    { path:"/app", branch:"main", head:trial.start, dirtyCount:0, isMain:true },
    { path:trial.path, branch:trial.branch, head:"1122334", dirtyCount:0, isMain:false },
  ] };
}
test("only the verified versions of both clean checkouts qualify",()=>{
  expect(verifyState(project(),trial,"1122334")).toBe(true);
  for (const i of [0,1]) {
    for(const patch of [{head:"1234567"},{dirtyCount:1},{branch:"switched"}]){
      const r=project();
      Object.assign(r.worktrees[i],patch);
      expect(verifyState(r,trial,"1122334")).toBe(false);
    }
    const removed=project();
    removed.worktrees.splice(i,1);
    expect(verifyState(removed,trial,"1122334")).toBe(false);
  }
  expect(verifyState(project(),trial,"")).toBe(false);
});
test("preview accepts local servers and rejects remote or credentialed URLs",()=>{
  for (const host of ["localhost","127.0.0.1","[::1]"])
    expect(localPreview("http://"+host+":3000")).toEndWith(":3000/");
  for (const url of ["file:///C:/tmp","https://localhost.example.org","http://user@localhost","data:text/html,hello"])
    expect(()=>localPreview(url)).toThrow();
});
const tasks:WorkspaceTask[]=["test","build","lint"].map(name=>({name,source:"package.json",command:"bun run "+name}));
test("templates bind only discovered task IDs, not commands",()=>{
  const t=templates(tasks,["feature"]);
  expect(t.release?.map(n=>n.task)).toEqual(["package.json/test","package.json/build"]);
  expect(t.quality?.map(n=>n.task)).toEqual(["package.json/lint","package.json/test"]);
  expect(t.parallel?.[1].branch).toBe("feature");
  expect(JSON.stringify(t)).not.toContain("bun run");
  const single=templates(tasks.slice(0,1),[]);
  expect(single.release).toBeNull();
  expect(single.parallel).toBeNull();
  expect(single.quality).toBeNull();
});
test("failed checks prevent downstream builds in the release template",async()=>{
  const g=templates(tasks,[]).release!;
  const out=await execute(g,async()=>({ok:false,log:"broken"}),()=>{},new AbortController().signal);
  expect(out.map(r=>r.state)).toEqual(["fail","skipped"]);
});
