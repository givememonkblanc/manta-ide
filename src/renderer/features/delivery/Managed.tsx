import { useEffect, useState } from "react";
import { approve, defaults, statusKind, type Op, type Reply, type Request, type Settings } from "../../../shared/managed";
import type { Plan, Receipt } from "../../../shared/delivery";
import type { HubProps } from "../agents/AgentHub";
import type { session } from "./session";

type Props = Pick<HubProps,"ws"|"current"|"ko"> & {
  plan:Plan; flow:ReturnType<typeof session>; busy:boolean;
};

export function Managed({ws,current,ko,plan,flow,busy}:Props) {
  const t=(en:string,kr:string)=>ko?kr:en;
  const s=flow.state;
  const [target,set]=useState<Settings>(()=>ws.ledger.awsTargets?.[s.path] ?? defaults(current.name,plan.recommendation));
  const [proof,review]=useState<Reply>();
  const [info,show]=useState<Reply>();
  const [selected,select]=useState("");
  const [message,warn]=useState("");
  const [pending,wait]=useState<Op>();
  const [started,track]=useState<{time:number;restore:boolean}>();
  const ready=s.phase==="ready" && !!s.verified;
  const active=info && statusKind(info.state);
  const connecting=active==="pending";
  const docker=target.kind==="docker";
  const account=target.account;
  const cost=t("Billable · EC2 t3.small, EBS, public IPv4, NAT gateway, S3, CloudFront and traffic",
    "유료 · EC2 t3.small, EBS, 공인 IP, NAT 게이트웨이, S3, CloudFront, 전송량")+
    ((proof?.postgres ?? !!target.postgres)?t(", RDS PostgreSQL, Secrets Manager and snapshots",", RDS PostgreSQL, 비밀 정보 보관, 스냅샷"):"");
  const title=[account, "us-east-1", target.name, (proof?.domain ?? target.domain) || t("CloudFront HTTPS address","CloudFront 기본 HTTPS 주소")].join(" · ");
  const valid=!!target.name && !!target.profile && !!target.probe && (docker?!!target.internal:!!target.folder);
  function change(patch:Partial<Settings>){
    set({...target,...patch}); review(undefined); show(undefined); select(""); warn(""); track(undefined);
  }
  useEffect(()=>{review(undefined);},[s.verified]);
  useEffect(()=>{
    if (!connecting || busy || message) return;
    const id=setTimeout(()=>void run("status"),15000);
    return ()=>clearTimeout(id);
  },[info,busy,message]);

  async function run(op:Op) {
    if (busy || pending || flow.state.cloudBusy || flow.controller || flow.state!==s) return;
    if ((op==="plan" || op==="apply") && !ready) return;
    let req:Request=target;
    try {
      if (op==="apply" || op==="restore") {
        if (!proof || (op==="restore" && !selected)) return;
        req=approve(target,proof,s.verified,op==="restore"?selected:undefined);
        const note=op==="restore"
          ? t("Pause writes first. Switch to a new database from this snapshot? Later changes will be absent. The original database stays billable.",
            "먼저 쓰기 작업을 중지하세요. 이 백업으로 새 DB를 만들어 전환할까요? 백업 이후 변경은 반영되지 않고 기존 DB에도 요금이 부과됩니다.")+"\n"+selected
          : t("Create or replace the server and publish this release over HTTPS? AWS charges continue while Manta is closed.",
            "서버를 생성하거나 교체하고 HTTPS로 공개할까요? 만타를 꺼도 요금이 발생합니다.");
        if (!window.confirm([note,title,cost].join("\n"))) return;
      } else if(op==="backup"){
        if(!info?.database || !window.confirm(t("Create a billable manual snapshot?","수동 백업을 생성할까요? 보관 비용이 발생할 수 있습니다.")+"\n"+account+" · "+info.database))return;
        req={...target,approve:info.database};
      } else if(op==="restore-plan"){
        if(!selected)return;
        req={...target,backupId:selected};
      }
      wait(op);flow.set({cloudBusy:true});warn("");
      const res=await window.ide.aws!(s.path,op,req);
      if(op==="connect"||op==="login"){
        if(!res.account)throw Error("Missing AWS identity");
        const next={...target,account:res.account};
        change(next);
        ws.setLedger(prev=>({...prev,awsTargets:{...prev.awsTargets,[s.path]:next}}));
      }else if(op==="plan"||op==="restore-plan"){
        approve(target,res,s.verified,op==="restore-plan"?selected:undefined);
        review(res);
      }else if(op==="backup"){
        review(undefined);select("");show({...info!,backupId:res.backupId});
      }else if(op==="status"){
        show(res);
        if(started && !["absent","pending"].includes(statusKind(res.state))){
          const passed=statusKind(res.state)==="complete";
          const row:Receipt={root:current.path,path:s.path,step:started.restore?"rollback":"deploy",
            head:plan.head,snapshot:plan.snapshot,time:Date.now(),duration:Date.now()-started.time,attempt:1,passed};
          ws.setLedger(prev=>({...prev,releases:[row,...(prev.releases??[])].slice(0,250)}));
          flow.set({phase:passed?(started.restore?"restored":"live"):"incident"});
          track(undefined);
        }
      }else{
        review(undefined);select("");show(res);track({time:Date.now(),restore:op==="restore"});
        flow.set({verified:undefined,phase:"draft"});
        ws.setLedger(prev=>({...prev,awsTargets:{...prev.awsTargets,[s.path]:target}}));
      }
    }catch(e){
      review(undefined);
      const msg=String(e);
      warn(msg.includes("STALE")?t("Run checks and review again.","전체 검사 후 다시 검토하세요."):
        msg.includes("Install AWS CLI")?t("Install AWS CLI v2 and retry.","AWS CLI v2를 설치한 뒤 다시 연결하세요."):msg);
    }finally{wait(undefined);flow.set({cloudBusy:false});}
  }

  return <div className="dl-managed">
    <fieldset disabled={busy}>
      <div className="dl-line">
        <strong>{t("1 · AWS account","1 · AWS 계정")}</strong>
        <input aria-label={t("AWS profile","AWS 프로필")} placeholder="default" value={target.profile}
          onChange={e=>change({profile:e.target.value,account:undefined})}/>
        <button disabled={!target.profile} onClick={()=>run("login")}>{t("Browser sign-in","브라우저 로그인")}</button>
        <button disabled={!target.profile} onClick={()=>run("connect")}>{t("Connect profile","프로필 연결")}</button>
      </div>
      {!account && <p>{t("AWS CLI v2 required. Sign in or connect a profile you already use. Keys stay in AWS CLI.",
        "최신 AWS CLI v2가 필요합니다. 처음이면 브라우저로 로그인하고, 기존 프로필이 있으면 바로 연결하세요. 만타에 키를 입력할 필요가 없습니다.")}</p>}
      {account && <>
        <small>✓ {account} · us-east-1 · {t("N. Virginia","미국 버지니아 북부")}</small>
        <div className="dl-line"><strong>{t("2 · App and address","2 · 앱과 주소")}</strong></div>
        <div className="dl-target">
          <label>{t("Service name","서비스 이름")}<input value={target.name} maxLength={32} onChange={e=>change({name:e.target.value})}/></label>
          <label>{t("Runtime","실행 방식")}<select value={target.kind} onChange={e=>change({kind:e.target.value as Settings["kind"],postgres:undefined})}>
            <option value="static">{t("Static site","정적 사이트")}</option><option value="docker">Dockerfile</option>
          </select></label>
          {docker?<label>{t("App port","앱 포트")}<input value={target.internal} onChange={e=>change({internal:e.target.value})}/></label>:
            <label>{t("Build folder","빌드 폴더")}<input value={target.folder} onChange={e=>change({folder:e.target.value})}/></label>}
          <label>{t("Health path","상태 확인 경로")}<input value={target.probe} onChange={e=>change({probe:e.target.value})}/></label>
        </div>
        <label>{t("Route 53 domain (optional)","Route 53 도메인 (선택)")}<input placeholder={t("Leave empty for automatic HTTPS","비워 두면 HTTPS 주소 자동 발급")} value={target.domain??""}
          onChange={e=>change({domain:e.target.value.trim().toLowerCase()||undefined})}/></label>
        {docker && <label className="dl-postgres"><input type="checkbox" checked={!!target.postgres} onChange={e=>change({postgres:e.target.checked?"yes":undefined})}/>
          {t("PostgreSQL · DATABASE_URL · 7 days of automatic backups","PostgreSQL · DATABASE_URL 연결 · 자동 백업 7일 보관")}</label>}
        <p>{t("Choose the domain and database before first launch. Server and checks restart on boot.",
          "첫 배포 전에 도메인과 DB를 정하세요. 서버가 재부팅되면 앱과 상태 검사가 다시 시작됩니다.")}</p>
        <div className="dl-line">
          <button disabled={!ready||!valid||connecting} onClick={()=>run("plan")}>{t("Review AWS plan","생성 내역 확인")}</button>
          {!ready && !info && <small>{t("Run all checks first.","위에서 전체 검사를 먼저 실행하세요.")}</small>}
        </div>
        {proof && <div className="dl-aws-review">
          <strong>{title}</strong><p>{cost}</p>
          {!!proof.files?.length && <><p>{t("Review these files for secrets. A server role and private network will be created or updated.",
            "서버 권한과 사설망도 생성 또는 갱신됩니다. 전송할 파일에 비밀 정보가 없는지 확인하세요.")}</p>
            <pre>{proof.files.join("\n")}</pre>
            <button className="ah-primary" disabled={!ready} onClick={()=>run("apply")}>{t("Approve paid deployment","비용 확인 후 배포")}</button></>}
          {!proof.files?.length && proof.backupId && <><p>{proof.backupId}</p><button disabled={!selected} onClick={()=>run("restore")}>{t("Restore and switch","새 DB로 복구 후 전환")}</button></>}
        </div>}
        <div className="dl-line">
          <strong>{t("3 · Operations","3 · 운영")}</strong>
          <button disabled={!valid} onClick={()=>run("status")}>{t("AWS status","AWS 상태 조회")}</button>
        </div>
        {info && <div role="status">
          <strong>{active==="pending"?t("Provisioning · checking every 15 seconds","생성·변경 중 · 15초마다 확인"):
            active==="absent"?t("No stack found","아직 생성된 서버가 없습니다"):
            active==="complete"?t("Stack ready","인프라 구성 완료"):t("Inspect CloudFormation events","CloudFormation 이벤트 확인 필요")}</strong>
          <p>{info.stack} · {info.state}</p>
          {info.host && <code>https://{info.host}</code>}
          {info.database && <>
            <div className="dl-line"><strong>PostgreSQL</strong><button disabled={connecting} onClick={()=>run("backup")}>{t("Back up now","지금 백업")}</button></div>
            {info.backupId && <p>{t("Requested. Refresh to check.","백업 요청 완료 · 상태를 다시 조회하세요.")} {info.backupId}</p>}
            <div className="dl-line">
              <select aria-label={t("Backup","복구할 백업")} value={selected} onChange={e=>{select(e.target.value);review(undefined);}}>
                <option value="">{t("Select a snapshot","복구할 백업 선택")}</option>
                {info.backups?.map(b=><option key={b.id} value={b.id} disabled={b.state!=="available"}>{b.at?new Date(b.at).toLocaleString():""} · {b.id} · {b.state}</option>)}
              </select>
              <button disabled={!selected||connecting} onClick={()=>run("restore-plan")}>{t("Review restore","복구 내역 확인")}</button>
            </div>
          </>}
        </div>}
      </>}
    </fieldset>
    {!account && <details><summary>{t("First time with AWS?","AWS가 처음인가요?")}</summary>
      <p>{t("Install AWS CLI v2 from the official site. Use a separate profile and sign in through your browser. If AWS asks for a region, choose us-east-1.",
        "AWS 공식 사이트에서 CLI v2를 설치하세요. 전용 프로필 이름을 적고 브라우저에서 로그인하세요. 리전을 묻는 경우 us-east-1을 선택하세요.")}</p>
      <code>https://aws.amazon.com/cli/</code>
    </details>}
    {pending && <small>{t("Waiting for AWS…","AWS 응답 대기 중…")}</small>}
    {message && <p role="alert">{message}</p>}
  </div>;
}
