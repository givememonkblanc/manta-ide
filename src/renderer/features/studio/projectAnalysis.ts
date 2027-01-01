import type { WorkspaceTask } from "../../../shared/types";

export function profile(files:string[], manifest:string, tasks:WorkspaceTask[]) {
  const has=(name:string)=>files.includes(name);
  let pkg:Record<string,unknown>={};
  let invalid=false;
  if (has("package.json")) {
    try {
      const data=JSON.parse(manifest);
      if (!data || typeof data!=="object" || Array.isArray(data)) throw Error();
      pkg=data;
    } catch { invalid=true; }
  }
  const deps=Object.keys({...Object(pkg.dependencies),...Object(pkg.devDependencies)});
  const frameworks=["next","react","vue","svelte","vite","electron","express","nuxt"].filter(n=>deps.includes(n));
  const stack=[has("package.json") && "Node.js", (has("tsconfig.json") || deps.includes("typescript")) && "TypeScript",
    has("Cargo.toml") && "Rust", (has("pyproject.toml") || has("requirements.txt")) && "Python",
    has("go.mod") && "Go",has("index.html") && "HTML",...frameworks].filter(Boolean).join(" · ");
  const manager=typeof pkg.packageManager==="string" && /^(npm|bun|yarn|pnpm)@/.test(pkg.packageManager)
    ? pkg.packageManager.split("@")[0] : has("bun.lock") || has("bun.lockb") ? "bun" :
      has("pnpm-lock.yaml") ? "pnpm" : has("yarn.lock") ? "yarn" : "npm";
  const normalized=tasks.map(task=>!task.resolved && task.source==="package.json" && /^[a-z0-9:_-]+$/i.test(task.name)
    ? {...task, command:manager+" run "+task.name} : task);
  const detected=tasks.find(task=>task.resolved && task.source==="package.json")?.command.split(" ")[0];
  const packageTool=detected==="node"?undefined:detected ?? manager;
  const launch=["dev","start","serve","preview","run","make dev","make serve","make run"]
    .flatMap(name=>normalized.filter(task=>task.name===name));
  if (!launch.length && has("Cargo.toml")) launch.push({name:"cargo run",command:"cargo run",source:"cargo"});
  const tests=normalized.filter(o=>/^(?:(?:cargo|make) )?(?:test|check|build|lint|typecheck|clippy)$/i.test(o.name))
    .sort((a,b)=>Number(/test$/i.test(b.name))-Number(/test$/i.test(a.name)));
  return {stack, invalid, install:deps.length && packageTool ? packageTool+" install" : "", launch, tests};
}

export function plainOutput(output:string) {
  return output.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g,"")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,"").replace(/\r/g,"");
}

export function localAddress(output:string) {
  const urls=plainOutput(output).match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d{1,5}(?![\w.])/gi);
  if (!urls) return "";
  try {
    const u=new URL(urls[0]);
    if (u.hostname==="0.0.0.0") u.hostname="127.0.0.1";
    return u.href;
  } catch { return ""; }
}

export function intent(q:string) {
  if (/복원|되돌|취소|undo|restore|rollback/i.test(q)) return "restore";
  if (/이어서|이전|어제|최근|기록|resume|history|yesterday/i.test(q)) return "resume";
  if (/병렬|여러|동시|둘 다|두 ai|parallel|multiple/i.test(q)) return "parallel";
  if (/화면|비교|compare|visual/i.test(q)) return "visual";
  if (/테스트|검사|검증|test|check|build|빌드/i.test(q)) return "checks";
  if (/설치|실행|서버|미리보기|run|start|install|preview/i.test(q)) return "launch";
  if (/변경|보고서|결과|report|changes/i.test(q)) return "report";
  if (/안전|기능|수정|개선|safe|feature|edit/i.test(q)) return "safe";
  return "overview";
}

export function diagnosis(log:string,ko:boolean) {
  const t=(en:string,kr:string)=>ko?kr:en;
  if (/EADDRINUSE|address already in use/i.test(log)) return t("Port in use. Stop the other server or change the port.","같은 포트를 쓰는 서버를 중지하거나 포트를 바꿔 주세요.");
  if (/MODULE_NOT_FOUND|Cannot find (module|package)|not recognized|not found|인식되지/i.test(log))
    return t("Check installed tools and project dependencies.","실행 도구와 프로젝트 패키지 설치 상태를 확인하세요.");
  if (/permission denied|EACCES|권한/i.test(log)) return t("Check folder permissions.","폴더 읽기와 쓰기 권한을 확인하세요.");
  return t("Review the output, fix the first error and retry.","출력에서 첫 오류를 확인하고 수정한 뒤 다시 시도하세요.");
}
