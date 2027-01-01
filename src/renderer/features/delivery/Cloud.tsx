import { Managed } from "./Managed";
import { useEffect, useState } from "react";
import { Cloud as CloudIcon, Check, ChevronDown, Server } from "lucide-react";
import { approvedTarget, suggest, validTarget, type Operation, type Response, type Target } from "../../../shared/cloud";
import type { Plan, Receipt } from "../../../shared/delivery";
import type { HubProps } from "../agents/AgentHub";
import type { session } from "./session";

type Props = Pick<HubProps,"ws"|"current"|"ko"> & {
  plan: Plan; flow: ReturnType<typeof session>; busy:boolean; cloudOpen:boolean; watch:boolean;
};

export function Cloud({ws,current,ko,plan,flow,busy,cloudOpen,watch}:Props) {
  const t=(en:string,kr:string)=>ko?kr:en;
  const s=flow.state;
  const hint=plan.recommendation;
  const saved=ws.ledger.cloudTargets?.[s.path];
  const [managed,chooseManaged]=useState(!!ws.ledger.awsTargets?.[s.path] && !!window.ide.aws);
  const [target,set]=useState<Target>(()=>saved ?? suggest(current.name,hint));
  const [folderEdited, customFolder]=useState(!!saved);
  const [hosts,list]=useState<string[]>([]);
  const [doctor,report]=useState<Response>();
  const [proof,preview]=useState<Response>();
  const [service,show]=useState<Response>();
  const [error,warn]=useState("");
  const [pending,request]=useState<Operation>();
  const ready=s.phase==="ready" && !!s.verified;
  const blocked=busy || watch || !!pending;
  const valid=validTarget(target);
  const local=target.host==="local";
  const endpoint=target.host+" · "+target.name+" · 127.0.0.1:"+target.port;
  const recommendation=hint?.kind==="desktop"?t("Desktop installer","데스크톱 설치 파일"):
    hint?.kind==="docker"?t("Linux VM · Docker service","리눅스 서버 · Docker 서비스"):
    hint?.kind==="static"?t("Static hosting","정적 사이트 호스팅"):t("Choose a runtime","실행 방식 선택");
  const states:Record<string,string>={
    healthy:t("Healthy","정상"),restored:t("Restored","복구 완료"),recovering:t("Recovering","복구 중"),
    rejected:t("Rejected · previous version retained","새 버전 실패 · 이전 버전 유지"),
    incident:t("Needs attention","점검 필요"),offline:t("Monitor offline","감시 연결 끊김"),
    starting:t("Starting","시작 중"),stopped:t("Stopped","중지됨"),degraded:t("Check failed","응답 이상"),
  };
  const events:Record<string,string>={
    "probe-failed":t("HTTP check failed","HTTP 확인 실패"),restart:t("Restart requested","재시작 요청"),
    recovered:t("Recovered","자동 복구 완료"),start:t("Starting service","서비스 시작"),
    "automatic-rollback":t("Previous release restored","이전 버전 자동 복구"),
    "recovery-paused":t("Recovery paused","자동 복구 중단"),stop:t("Stopped","서비스 중지"),
  };
  const actions:Record<Operation,string>={
    doctor:t("Check connection","연결 검사"),preview:t("Review files","전송 파일 확인"),
    deploy:t("Approve & deploy","승인 후 배포"),status:t("Read status","운영 상태 조회"),
    rollback:t("Rollback","이전 버전 복구"),stop:t("Stop service","서비스 중지"),
  };
  useEffect(()=>{
    if (cloudOpen) void window.ide.cloudHosts?.().then(list).catch(()=>{});
  },[cloudOpen]);
  useEffect(()=>{preview(undefined);},[s.verified]);
  useEffect(()=>{
    if(!folderEdited && hint?.folder) set(value=>({...value,folder:hint.folder}));
  },[hint?.folder,folderEdited]);
  function edit(patch:Partial<Target>) {
    if(patch.folder!==undefined) customFolder(true);
    set({...target,...patch});report(undefined);preview(undefined);show(undefined);warn("");
  }
  async function run(op:Operation) {
    if(!valid || blocked || flow.state.cloudBusy || flow.controller || flow.state!==s) return;
    if((op==="preview" || op==="deploy") && (!ready || doctor?.state!=="ready"))return;
    if(op==="deploy" && !proof)return;
    if(["rollback","stop","deploy"].includes(op) && !window.confirm([actions[op], endpoint,
      ...(op==="deploy"?[
        target.kind+" · "+proof?.files?.length+t(" files","개 파일"),
        doctor?.existing?t("Replace the existing service on this host.","같은 이름의 기존 서비스를 교체합니다."):"",
        t("A supervisor will keep running on the destination after Manta exits.",
          "만타를 종료해도 대상에서 감시와 복구가 계속됩니다.")]:[])].filter(Boolean).join("\n"))) return;
    request(op);flow.set({cloudBusy:true});warn("");
    const start=Date.now();
    const record=(passed:boolean)=>{
      if(op!=="deploy" && op!=="rollback" && op!=="status")return;
      const row:Receipt={root:current.path,path:s.path,step:op==="status"?"health":op,head:plan.head,
        snapshot:plan.snapshot,time:Date.now(),duration:Date.now()-start,attempt:1,passed};
      ws.setLedger(prev=>({...prev,releases:[row,...(prev.releases??[])].slice(0,250)}));
    };
    try {
      const args=op==="deploy"?approvedTarget(target,proof!,s.verified):target;
      const result=await window.ide.cloud!(s.path,op,args);
      if(op==="doctor"){
        report(result);preview(undefined);
        if(result.state==="ready")ws.setLedger(prev=>({...prev,cloudTargets:{...prev.cloudTargets,[s.path]:target}}));
      } else if(op==="preview"){
        approvedTarget(target,result,s.verified);
        preview(result);
      } else {
        show(result);
        const ok=["healthy","restored"].includes(result.state??"");
        record(ok);
        if(op!=="status") {
          preview(undefined);
          flow.set({verified:undefined,phase:op==="stop"?"stopped":ok?"live":"incident"});
          if(op==="deploy") report(existing=>({...existing,existing:true}));
        }
      }
    }catch(e){
      record(false);
      preview(undefined);
      if (op==="doctor") report(undefined);
      const message=e instanceof Error?e.message:String(e);
      warn(message.includes("STALE")?t("Source changed. Reload and check again.","소스가 바뀌었습니다. 계획을 새로 읽고 검사하세요."):message);
    }finally{flow.set({cloudBusy:false});request(undefined);}
  }
  return <div className="dl-cloud">
    <button className="dl-cloud-title" disabled={blocked} aria-expanded={cloudOpen}
      onClick={()=>flow.set({cloudOpen:!cloudOpen})}>
      <CloudIcon size={16}/><strong>{t("Suggested environment","추천 환경")} · {recommendation}</strong>
      <small>{hint?.evidence}</small><span>{cloudOpen?t("Use project commands","프로젝트 명령으로 전환"):t("Set up deployment","배포 설정")}</span><ChevronDown size={14}/>
    </button>
    {cloudOpen && <>
      {window.ide.aws && <div className="dl-line">
        <button disabled={blocked} aria-pressed={!managed} onClick={()=>chooseManaged(false)}>{t("My PC or server","이 PC · 기존 서버")}</button>
        <button disabled={blocked} aria-pressed={managed} onClick={()=>chooseManaged(true)}>{t("Create on AWS","AWS 자동 생성")}</button>
      </div>}
      {managed ? <Managed {...{ws,current,ko,plan,flow,busy:blocked}}/> : <>
      {hint?.kind==="desktop" && <p>{t("Package the native application as an installer. Select only its web component here.",
        "네이티브 앱은 설치 파일로 배포하세요. 여기서는 웹 구성 요소만 선택할 수 있습니다.")}</p>}
      {hint?.stateful && <p>{t("Database detected. Configure durable storage and backups separately. Rollback only restores the app.",
        "데이터베이스가 감지됐습니다. 저장소와 백업을 별도로 준비하세요. 복구 대상은 앱 버전입니다.")}</p>}
      <fieldset disabled={blocked}>
        <div className="dl-line"><Server size={15}/><strong>{t("1 · Destination","1 · 배포할 곳")}</strong>
          <select aria-label={t("Destination type","연결 방식")} value={local?"local":"ssh"} onChange={e=>edit({host:e.target.value==="local"?"local":""})}>
            <option value="local">{t("Try on this PC","이 PC에서 체험")}</option>
            <option value="ssh">{t("Cloud VM via SSH","클라우드 서버 연결")}</option>
          </select>
          {!local && <input aria-label="SSH" list="dl-hosts" value={target.host} placeholder={t("SSH alias or user@server","SSH 별칭 또는 사용자@서버")} onChange={e=>edit({host:e.target.value.trim()})}/>}
          <datalist id="dl-hosts">{hosts.map(h=><option key={h} value={h}/>)}</datalist>
        </div>
        <p>{local?t("Uses local Python 3.10+. The PC must stay on.","로컬 Python 3.10 이상으로 실행합니다. PC는 켜 두세요."):
          t("Use an existing Linux SSH connection with a verified host key and Python 3.10+. No password is saved.",
            "기존 SSH 별칭을 고르거나 주소를 입력하세요. 호스트 키를 확인한 Linux 서버와 Python 3.10 이상이 필요합니다. 비밀번호는 저장하지 않습니다.")}</p>
        <div className="dl-target">
          <label>{t("Service name","서비스 이름")}<input value={target.name} maxLength={48} onChange={e=>edit({name:e.target.value})}/></label>
          <label>{t("Host port","서버 포트")}<input inputMode="numeric" value={target.port} onChange={e=>edit({port:e.target.value})}/></label>
          <label>{t("Runtime","실행 방식")}<select value={target.kind} onChange={e=>edit({kind:e.target.value as Target["kind"]})}>
            <option value="static">{t("Static site","정적 사이트")}</option><option value="docker">Dockerfile</option>
          </select></label>
          {target.kind==="static"?<label>{t("Build folder","빌드 폴더")}<input value={target.folder} onChange={e=>edit({folder:e.target.value})}/></label>:
            <label>{t("Container port","컨테이너 포트")}<input value={target.internal} onChange={e=>edit({internal:e.target.value})}/></label>}
          <label>{t("Health path","상태 확인 경로")}<input value={target.probe} onChange={e=>edit({probe:e.target.value})}/></label>
        </div>
        {!valid && <p>{t("Enter a valid SSH destination, service name, port (1024–65535), relative folder and HTTP path.",
          "SSH 주소, 서비스 이름, 포트(1024~65535), 상대 폴더와 /로 시작하는 경로를 확인하세요.")}</p>}
        <div className="dl-line">
          <button disabled={!valid} onClick={()=>run("doctor")}>{actions.doctor}</button>
          {doctor?.state==="ready" && <><Check size={14}/><small>{t("Saved","저장됨")} · Python {doctor.python} · {doctor.space} MiB {doctor.existing?t("· Existing service","· 기존 서비스"):""}</small></>}
          {doctor?.state==="blocked" && <span role="alert">{!doctor.portUsable?t("Choose another name or port.","다른 서비스 이름이나 포트를 선택하세요."):
            doctor.docker===false?t("Start Docker on this host.","대상에서 Docker를 시작하세요."):t("Python 3.10+ required.","Python 3.10 이상이 필요합니다.")}</span>}
        </div>
        <div className="dl-line">
          <strong>{t("2 · Release","2 · 배포")}</strong>
          <button disabled={!ready || doctor?.state!=="ready"} onClick={()=>run("preview")}>{actions.preview}</button>
          <small>{!ready?t("Requires all checks to pass.","전체 검사 통과 후 진행하세요."):t("Check the destination and review the artifact.","연결을 검사하고 파일 목록을 확인하세요.")}</small>
        </div>
        {proof && ready && <div>
          <p>{target.kind==="docker"?t("All tracked files go to the server before Docker ignores are applied.","Docker 제외 규칙 적용 전에 Git 추적 파일이 서버에 전송됩니다."):
            t("Includes ignored files in the build folder.","빌드 폴더 안의 Git 제외 파일도 포함됩니다.")} {t("Check for secrets before approving.","승인 전에 민감한 정보가 없는지 확인하세요.")}</p>
          <pre>{proof.files?.join("\n")}</pre>
          <button className="ah-primary" onClick={()=>run("deploy")}>{actions.deploy} · {endpoint}</button>
        </div>}
        <div className="dl-line">
          <strong>{t("3 · Operations","3 · 운영")}</strong>
          <button disabled={!valid} onClick={()=>run("status")}>{actions.status}</button>
          {service && service.state!=="stopped" && <>
            <button disabled={!service.previous} onClick={()=>run("rollback")}>{actions.rollback}</button>
            <button onClick={()=>run("stop")}>{actions.stop}</button>
          </>}
        </div>
        {service?.state && <div className="dl-line" role="status"><strong>{states[service.state]??service.state}</strong>
          <small>{target.host} · 127.0.0.1:{service.port} · {service.checked?new Date(service.checked*1000).toLocaleString():""}</small>
          {!!service.events?.length && <details><summary>{t("Server events","서버 기록")}</summary>
            {[...service.events].reverse().map((r,i)=><div key={i}>{new Date(r.time*1000).toLocaleTimeString()} · {events[r.event]??states[r.event]??r.event}</div>)}</details>}
        </div>}
      </fieldset>
      {!local && <details><summary>{t("Connecting for the first time?","처음 서버를 연결하나요?")}</summary>
        <p>{t("Use a Linux server that you manage. Verify its host key with the provider, connect once with your SSH key, and select its SSH alias here. Use a dedicated account that keeps processes running after logout. Docker services require Docker access.",
        "직접 관리하는 Linux 서버를 준비하세요. 제공업체에서 호스트 키를 확인하고 SSH 키로 한 번 접속한 뒤 여기서 별칭을 선택하세요. 로그아웃 후에도 프로세스가 유지되는 전용 계정을 권장합니다. Docker 앱은 Docker 실행 권한이 필요합니다.")}</p>
      </details>}
      <p>{t("Runs on the host after Manta closes. Three missed checks trigger a restart, then rollback if available. Loopback only. Configure public HTTPS separately.",
        "만타를 닫아도 대상에서 감시합니다. 3회 연속 실패하면 재시작하고, 복구되지 않으면 이전 정상 버전으로 되돌립니다. 서버 내부에서만 접속할 수 있으며 외부 HTTPS는 별도 설정이 필요합니다.")}</p>
      {pending && <small>{actions[pending]}…</small>}
      {error && <p role="alert">{error}</p>}
      </>}
    </>}
  </div>;
}
