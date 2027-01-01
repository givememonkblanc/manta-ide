import {useEffect,useState} from "react";
import {Copy,Globe,Link2,Monitor,Smartphone} from "lucide-react";
import {portOK, publishRequest, shareError, type Mode, type Result, type Request} from "../../../shared/sharing";
import type {Plan,Receipt} from "../../../shared/delivery";
import type {HubProps} from "../agents/AgentHub";
import type {session} from "./session";
import {control,useSharing} from "./shareSession";
import {defaults} from "../../../shared/managed";

type Props=Pick<HubProps,"ws"|"current"|"ko"> & {
  flow:ReturnType<typeof session>; plan:Plan; busy:boolean; port:string; mode:Mode; choose:(v:Mode)=>void
};

function Link({url,ko}:{url:string;ko:boolean}){
  const [copied,set]=useState(false);
  return <div className="dl-line">
    <code>{url}</code>
    <button onClick={async()=>{await window.ide.writeClipboardText(url);set(true);setTimeout(()=>set(false),1800);}}>
      <Copy size={13}/>{copied?(ko?"복사됨":"Copied"):(ko?"링크 복사":"Copy link")}
    </button>
  </div>;
}

export function Sharing(p:Props){
  const {ko,mode,choose,flow,port,busy}=p;
  const t=(en:string,kr:string)=>ko?kr:en;
  const {info,error,waiting}=useSharing();
  const active=info?.state==="active"||info?.state==="starting";
  const [input,edit]=useState(port);
  const [email,setEmail]=useState("");
  const [tools,setTools]=useState<Result>();
  const [advanced,expand]=useState(mode==="aws");
  const privateOnly=mode==="private";
  const quick=mode==="quick";
  const options=[
    ["local",Monitor,t("On this PC","나만 사용")],
    ["private",Smartphone,t("My devices","다른 기기")],
    ["quick",Link2,t("Share link","링크 공유")],
    ["workers",Globe,t("Publish","정식 배포")],
  ] as const;
  useEffect(()=>{edit(port);},[port]);
  useEffect(()=>{void window.ide.share?.("","tools").then(setTools).catch(()=>{});},[mode]);
  function share(){
    if(!privateOnly&&!quick)return;
    const msg=privateOnly?t("Share this entire app with permitted devices on your Tailscale network?",
      "Tailscale 네트워크에서 권한이 있는 기기에 이 앱 전체를 공유할까요?"):
      email.trim()?t("Require a one-time PIN at this address?","이 이메일로 일회용 인증을 요청할까요?")+" "+email.trim():
      t("Anyone on the internet with this URL can access the entire app. Continue?","링크를 아는 누구나 인터넷에서 앱 전체에 접근할 수 있습니다. 공개할까요?");
    if(!window.confirm(msg+"\nhttp://127.0.0.1:"+input+"\n"+t("Stop sharing before switching apps on this port.","같은 포트에서 다른 앱을 실행하기 전에 공유를 종료하세요.")))return;
    void control(flow.state.path,mode,{port:input,confirmed:true,email:quick?email.trim()||undefined:undefined});
  }
  return <>
    <div className="dl-choices" role="group" aria-label={t("How will you use the app?","앱 사용 방식")}>
      {options.map(([key,Icon,title])=><button key={key} aria-pressed={key===mode} disabled={busy}
        onClick={()=>{choose(key);expand(false);}}><Icon size={15}/>{title}</button>)}
    </div>
    {active && <div className="dl-sharebox" role="status">
      <div className="dl-line">
        <strong>{info.provider==="private"?"Tailscale Serve":info.restricted?t("Email PIN","이메일 인증"):t("Public link","인터넷 공개")} · {info.port}</strong>
        <small>{info.state==="starting"?t("Connecting…","연결 중…"):t("Sharing · up to 1 hour","공유 중 · 최대 1시간")}</small>
        <button disabled={waiting} onClick={()=>void control("","stop")}>{t("Stop sharing","공유 종료")}</button>
      </div>
      {info.url && <Link url={info.url} ko={ko}/>}
    </div>}
    {(privateOnly||quick) && !active && <fieldset disabled={busy||waiting}>
      <strong>{privateOnly?"Tailscale Serve":"Cloudflare Quick Tunnel"}</strong>
      <p>{privateOnly?t("Only permitted devices on your Tailscale network can connect. Sign in on both devices and enable HTTPS.",
        "두 기기에서 Tailscale에 로그인하고 HTTPS와 Serve를 허용하세요. 네트워크에서 권한이 있는 기기만 접속합니다."):
        t("Share an app running on this PC. Leave email empty to allow anyone with the link. Temporary links do not support SSE.",
          "이 PC에서 실행 중인 앱을 공유합니다. 이메일을 비우면 링크를 아는 누구나 접속합니다. 임시 링크는 SSE를 지원하지 않습니다.")}</p>
      <div className="dl-target">
        <label>{t("Local HTTP port","앱의 HTTP 포트")}<input inputMode="numeric" value={input} maxLength={5} onChange={e=>edit(e.target.value)}/></label>
        {quick && <label>{t("Email PIN (optional)","이메일 인증 (선택)")}<input type="email" value={email} placeholder="visitor@example.com" onChange={e=>setEmail(e.target.value)}/></label>}
      </div>
      <div className="dl-line">
        <button className="ah-primary" disabled={!portOK(input)||(quick&&!!email.trim()&&!/^[\w.+-]+@[\w.-]+\.\w+$/.test(email.trim()))}
          onClick={share}>{privateOnly?t("Share privately","기기에 공유"):email.trim()?t("Create PIN link","인증 링크 만들기"):t("Create public link","공개 링크 만들기")}</button>
        <small>{t("Ends in 1 hour or when Manta closes.","1시간 뒤 또는 만타 종료 시 연결이 끊깁니다.")}</small>
      </div>
      {privateOnly&&tools?.tailscale===false&&<code>https://tailscale.com/download</code>}
      {quick&&tools?.quick===false&&<p>{t("Install cloudflared 2026.9.2 or later.","cloudflared 2026.9.2 이상을 설치하세요.")}</p>}
      <small>{t("No running app? Start one with On this PC. Never share an admin console.","실행 중인 앱이 없다면 ‘나만 사용’에서 먼저 배포하세요. 관리 화면은 공유하지 마세요.")}</small>
    </fieldset>}
    {error && (privateOnly||quick||active) && <p role="alert">{shareError(error,ko)}</p>}
    {mode==="workers" && <Workers {...p} installed={tools?.workers}/>}
    {window.ide.aws && <details className="dl-advanced" open={advanced || mode==="aws"}
      onToggle={e=>{const open=e.currentTarget.open;expand(open);if(!open && mode==="aws" && !busy)choose("local");}}>
      <summary>{t("Advanced settings","고급 설정")}</summary>
      <div className="dl-line"><button disabled={busy} aria-pressed={mode==="aws"} onClick={()=>choose("aws")}>
        {t("Create on AWS","AWS 자동 생성")}</button>
        <small>{t("Dedicated server · database · billable","독립 서버 · 데이터베이스 · 유료")}</small>
      </div>
    </details>}
  </>;
}

function Workers({ko,ws,current,flow,plan,busy,installed}:Props & {installed?:boolean}){
  const t=(en:string,kr:string)=>ko?kr:en;
  const s=flow.state;
  const [target,set]=useState<Request>(()=>{const d=defaults(current.name,plan.recommendation);return {name:d.name,folder:d.folder};});
  const [accounts,list]=useState<Result["accounts"]>();
  const [proof,review]=useState<Result>();
  const [pending,wait]=useState("");
  const [error,warn]=useState("");
  const ready=s.phase==="ready" && !!s.verified;
  const valid=!!target.name && /^[a-z0-9][a-z0-9-]{0,62}$/.test(target.name) && !target.name.endsWith("-") && !!target.folder;
  useEffect(()=>{review(prev=>prev?.state==="published"?prev:undefined);},[s.verified]);
  function edit(patch:Request){set({...target,...patch});review(undefined);warn("");}
  async function run(op:"login"|"accounts"|"preview"|"publish"){
    if(busy||pending||flow.state.cloudBusy||flow.state!==s)return;
    if((op==="preview"||op==="publish")&&!ready)return;
    const start=Date.now();
    try{
      let req:Request={};
      if(op==="preview")req=target;
      if(op==="publish"){
        if(!proof)return;
        req=publishRequest(target,proof,s.verified);
        if(!window.confirm([t("Create or replace this public Worker? Charges may apply.","이 이름의 Worker를 생성하거나 교체해 인터넷에 공개할까요? 비용이 발생할 수 있습니다."),target.account,target.name,target.folder].join("\n")))return;
      }
      wait(op);flow.set({cloudBusy:true});warn("");
      const res=await window.ide.share!(s.path,op,req);
      if(op==="login"||op==="accounts"){
        list(res.accounts);edit({account:res.accounts?.[0]?.id});
      }else if(op==="preview"){
        if(res.snapshot!==s.verified)throw Error("STALE");
        review(res);
      }else{
        const row:Receipt={root:current.path,path:s.path,step:"deploy",head:plan.head,snapshot:s.verified!,
          time:Date.now(),duration:Date.now()-start,attempt:1,passed:true};
        ws.setLedger(prev=>({...prev,releases:[row,...(prev.releases??[])].slice(0,250)}));
        review(res);flow.set({phase:"live",verified:undefined});
      }
    }catch(e){review(undefined);warn(shareError(e,ko));}
    finally{wait("");flow.set({cloudBusy:false});}
  }
  return <fieldset disabled={busy||!!pending}>
    <strong>Cloudflare Workers</strong>
    <p>{t("Publish a static site that stays online when this PC is off. For Docker or PostgreSQL open Advanced settings.",
      "이 PC를 꺼도 유지되는 정적 사이트입니다. Docker나 DB가 필요하면 고급 설정을 여세요.")}</p>
    {installed===false && <div>{t("Install Node.js and run","Node.js 설치 후 터미널에서 실행하세요")} <code>npm install -g wrangler@4</code></div>}
    <div className="dl-line">
      <button onClick={()=>run("login")}>{t("Sign in","Cloudflare 로그인")}</button>
      <button onClick={()=>run("accounts")}>{t("Check accounts","계정 확인")}</button>
      {accounts?.length===0 && <small>{t("Sign in before publishing.","발행 전 로그인하세요.")}</small>}
      {!!accounts?.length && <select aria-label="Cloudflare account" value={target.account} onChange={e=>edit({account:e.target.value})}>
        {accounts.map(a=><option key={a.id} value={a.id}>{a.name} · {a.id.slice(-6)}</option>)}
      </select>}
    </div>
    <div className="dl-target">
      <label>{t("Worker name","Worker 이름")}<input maxLength={63} value={target.name} onChange={e=>edit({name:e.target.value})}/></label>
      <label>{t("Build folder","빌드 폴더")}<input value={target.folder} onChange={e=>edit({folder:e.target.value})}/></label>
    </div>
    <div className="dl-line"><button disabled={!valid||!ready} onClick={()=>run("preview")}>{t("Dry run","배포 예행연습")}</button>
      {!ready && proof?.state!=="published"&&<small>{t("Run all checks first.","전체 검사 통과 후 진행하세요.")}</small>}
      {!!pending&&<small>{t("Waiting for Wrangler…","Wrangler 응답 대기 중…")}</small>}
    </div>
    {proof?.state==="review"&&ready&&<div className="dl-sharebox">
      <strong>{t("Dry run passed · no upload","예행연습 통과 · 아직 전송하지 않았습니다")}</strong>
      <pre>{proof.files?.join("\n")}</pre>
      <p>{t("Check the files for secrets. Connect an account and review again to publish.","민감한 파일이 없는지 확인하세요. 계정을 변경하면 예행연습을 다시 실행하세요.")}</p>
      <button className="ah-primary" disabled={!target.account} onClick={()=>run("publish")}>{t("Approve and publish","승인 후 발행")}</button>
    </div>}
    {proof?.state==="published"&&<div role="status">{t("Published","발행 완료")} · {proof.url?<Link ko={ko} url={proof.url}/>:proof.name}</div>}
    {error && <p role="alert">{error}</p>}
  </fieldset>
}
