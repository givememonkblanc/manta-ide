import { shareError, type Peer } from "../../../shared/sharing";
import { useState } from "react";
import { Laptop, Monitor, Server } from "lucide-react";
import { Sheet } from "../desk/DeskRail";
import { rpc, type Host, type HostStatus } from "./model";
import type { FleetState } from "./useFleet";

export function hostName(h:Host,ko:boolean){
  if(h.kind==="local")return ko?"가상 컴퓨터 · 기본 Docker":"Virtual · Default Docker";
  return (h.kind==="pc"?"PC":ko?"서버":"Server")+" · "+h.name;
}

export function Hosts({ko,state,close,create}:{
  ko:boolean;state:FleetState;close:()=>void;create:(key:string)=>void;
}){
  const t=(en:string,kr:string)=>ko?kr:en;
  const [name,rename]=useState("");
  const [alias,choose]=useState("");
  const [peers,setPeers]=useState<Peer[]>();
  const [kind,select]=useState<"pc"|"server">("pc");
  const [busy,wait]=useState("");
  const [error,report]=useState("");
  const [forget,confirm]=useState("");
  const act=async(op:string,host="")=>{
    if(busy)return;
    wait(op);report("");confirm("");
    try{
      if(op==="peers"){
        setPeers(undefined);
        const data=await window.ide.share!("","peers");
        setPeers(data.peers??[]);
        return;
      }
      if(op==="addHost"){
        await rpc(op,{name:name.trim()||alias.trim(),alias:alias.trim(),kind});
        rename("");choose("");
      }else if(op!=="list")await rpc(op,{host});
      void state.refresh();
    }catch(e){report(op==="peers"?shareError(e,ko):String(e));}
    finally{wait("");}
  };
  const status=(h:HostStatus)=>!h.enabled?t("Disconnected","연결 해제됨"):
    h.error?t("Unavailable","연결 실패"):!h.fleet?t("Connecting…","연결 중…"):
    h.fleet.ready?t("Connected","연결됨"):t("Image needed","이미지 필요");
  return <Sheet title={t("Where to run","작업할 컴퓨터")} locked={!!busy} close={()=>{if(!busy)close();}}>
    <div className="mc-connections">
    <section className="mc-hosts">
    <strong>{t("My computers","등록한 컴퓨터")}</strong>
    {state.hosts.map(h=>{
      const Icon=h.kind==="local"?Monitor:h.kind==="pc"?Laptop:Server;
      return <div className="mc-host" key={h.key}>
        <div className="mc-row"><Icon size={16}/><strong title={h.alias}>{hostName(h,ko)}</strong>
          <small data-live={!!h.fleet}>{status(h)}</small></div>
        {h.alias&&<small>SSH · {h.alias}</small>}
        <div className="mc-row">
          {h.fleet&&<button disabled={!!busy} className="mc-primary" onClick={()=>h.fleet?.ready?create(h.key):act("prepare",h.key)}>
            {h.fleet.ready?t("New desktop here","여기서 작업 시작"):t("Prepare Linux image","Linux 이미지 준비")}</button>}
          {h.error&&(h.key?<button disabled={!!busy} onClick={()=>act("list")}>{t("Retry","다시 시도")}</button>:
            <button disabled={!!busy} onClick={()=>act("startDocker")}>{t("Start Docker Desktop","Docker Desktop 시작")}</button>)}
          {h.key&&<button disabled={!!busy} onClick={()=>act(h.enabled?"disconnectHost":"connectHost",h.key)}>
            {h.enabled?t("Disconnect","연결 해제"):t("Reconnect","다시 연결")}</button>}
          {!h.enabled&&<button disabled={!!busy} onClick={()=>forget===h.key?act("forgetHost",h.key):confirm(h.key)}>
            {forget===h.key?t("Confirm removal","목록에서 삭제 확인"):t("Forget","목록에서 삭제")}</button>}
        </div>
        {h.error&&<details><summary>{t("Connection details","연결 오류 보기")}</summary><pre>{h.error}</pre></details>}
      </div>;
    })}
    {state.hosts.length>1&&<small>{t("Disconnecting leaves desktops running. Remove desktops before forgetting a host.","연결을 해제해도 작업은 계속됩니다. 목록에서 삭제하려면 먼저 해당 작업 공간을 삭제하세요.")}</small>}
    </section>
    <section className="mc-add-host">
    <strong>{t("Add a connection","연결 추가")}</strong>
    <div className="mc-row mc-kind">
      <button aria-pressed={kind==="pc"} onClick={()=>select("pc")}><Laptop size={15}/>{t("Another PC","별도 PC")}</button>
      <button aria-pressed={kind==="server"} onClick={()=>select("server")}><Server size={15}/>{t("Remote server","원격 서버")}</button>
    </div>
    {window.ide.share && <>
      <button disabled={!!busy} onClick={()=>act("peers")}>{t("Find Tailscale devices","Tailscale 기기 찾기")}</button>
      {peers && (peers.length ? <label className="mc-field">{t("Online devices","온라인 기기")}
        <select value={peers.some(peer=>peer.alias===alias)?alias:""} onChange={e=>{
          const peer=peers.find(v=>v.alias===e.target.value);
          if(peer){choose(peer.alias);rename(peer.name);}
        }}>
          <option value="">{t("Choose a computer","컴퓨터 선택")}</option>
          {peers.map(peer=><option key={peer.alias} value={peer.alias}>{peer.name} · {peer.alias}</option>)}
        </select>
      </label> : <small>{t("No other device online.","현재 연결된 다른 기기가 없습니다.")}</small>)}
    </>}
    <label className="mc-field">{t("SSH host or alias","SSH 호스트 또는 별칭")}
      <input value={alias} maxLength={128} placeholder={kind==="pc"?"office-pc":"build-server"} onChange={e=>choose(e.target.value)}/></label>
    <label className="mc-field">{t("Display name (optional)","표시 이름 · 선택")}
      <input value={name} maxLength={40} placeholder={alias||t("My machine","장비 이름")} onChange={e=>rename(e.target.value)}/></label>
    <details><summary>{t("How to connect","처음 연결하는 방법")}</summary>
      <p>{t("On the other device, enable SSH and Linux containers in Docker. Use a trusted host. Set up key login, verify its host key and test this command from your terminal first.","상대 장비에서 SSH와 Docker의 Linux 컨테이너를 켜세요. 신뢰하는 장비에 키 로그인을 설정하고 호스트 키를 확인한 뒤 이 PC의 터미널에서 먼저 테스트하세요.")}</p>
      <code>ssh {kind==="pc"?"office-pc":"build-server"} docker info</code>
      <p>{t("Set user and port in ~/.ssh/config. Enter the alias only. Never paste a key or password here.","사용자와 포트는 ~/.ssh/config에 설정하고 위에는 별칭만 입력하세요. 비밀번호와 키는 입력하지 마세요.")}</p>
    </details>
    <small>{t("SSH + Docker required. Connecting alone sends no project files.","SSH와 Docker가 필요해요. 연결만으로 프로젝트 파일이 전송되지는 않아요.")}</small>
    <button className="mc-primary" disabled={!!busy||!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(alias.trim())||(!name.trim()&&alias.trim().length>40)}
      onClick={()=>act("addHost")}>{t("Test and connect","확인 후 연결")}</button>
    </section>
    </div>
    {error&&<p role="alert">{error}</p>}
    {busy&&<p role="status">{busy==="prepare"?t("Building Linux desktop…","Linux 작업 환경 준비 중…"):t("Checking connection…","연결 확인 중…")}</p>}
  </Sheet>;
}
