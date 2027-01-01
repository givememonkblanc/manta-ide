export type Mode = "local" | "private" | "quick" | "workers" | "aws";
export type Action = "tools" | "peers" | "private" | "quick" | "stop" | "status" | "accounts" | "login" | "preview" | "publish";
export type Request = { port?:string; confirmed?:boolean; email?:string; name?:string; folder?:string; account?:string; snapshot?:string; digest?:string };
export type Peer = { name:string; alias:string };
export type Result = {
  state?: "starting"|"active"|"stopped"|"published"|"review";
  name?:string; quick?:boolean; tailscale?:boolean; workers?:boolean;
  peers?: Peer[]; accounts?:{id:string;name:string}[];
  url?:string; provider?:"private"|"quick"; port?:number; restricted?:boolean;
  files?:string[]; digest?:string; snapshot?:string; account?:string;
};

export function portOK(port:string) {
  return /^\d{4,5}$/.test(port) && Number(port)>=1024 && Number(port)<=65535;
}
export function publishRequest(input:Request, proof:Result, verified?:string):Request {
  if (!input.account || input.account!==proof.account || !proof.digest || !proof.files?.length ||
      proof.state!=="review" || !verified || verified!==proof.snapshot) throw Error("STALE");
  return {...input,digest:proof.digest,snapshot:verified};
}
export function shareError(err:unknown,ko:boolean) {
  const msg=String(err);
  const errors:Record<string,[string,string]>={
    TAILSCALE_MISSING:["Install Tailscale on both devices and sign in.","두 기기에 Tailscale을 설치하고 로그인하세요."],
    TAILSCALE_OFFLINE:["Connect Tailscale and retry.","Tailscale에 로그인하고 연결을 켜세요."],
    TAILSCALE_BUSY:["An existing Serve or Funnel is in use. It was left untouched.","기존 Serve 또는 Funnel 설정이 있어 변경하지 않았습니다."],
    TAILSCALE_ENABLE_SERVE:["Enable HTTPS and Serve in your Tailscale network.","Tailscale 네트워크에서 HTTPS와 Serve를 허용하세요."],
    TAILSCALE_SERVE_FAILED:["Check Tailscale login, HTTPS and Serve permissions.","Tailscale 로그인과 HTTPS, Serve 권한을 확인하세요."],
    APP_OFFLINE:["Start your local HTTP app and check its port.","이 PC에서 앱을 먼저 실행하고 HTTP 포트를 확인하세요."],
    INVALID_PORT:["Choose your app's port, outside the IDE.","만타 관리 포트를 제외한 앱의 포트를 입력하세요."],
    WRANGLER_MISSING:["Install Node.js and Wrangler 4.","Node.js와 Wrangler 4를 설치하세요."],
    CLOUDFLARED_MISSING:["Install cloudflared and retry.","cloudflared를 설치한 뒤 다시 시도하세요."],
    WORKERS_AUTH:["Connect the intended Cloudflare account again.","Cloudflare 계정을 다시 연결하세요."],
    WORKERS_DEPLOY_FAILED:["Check Wrangler 4, account permissions and static files.","Wrangler 4와 계정 권한, 정적 파일을 확인하세요."],
    QUICK_FAILED:["Check your connection and cloudflared configuration.","인터넷 연결과 cloudflared 설정을 확인하세요."],
    TUNNEL_TIMEOUT:["Connection timed out. Retry after checking the provider.","연결 시간이 초과됐습니다. 연결 상태를 확인하고 다시 시도하세요."],
    STALE:["Run the checks and review the files again.","전체 검사 후 파일을 다시 검토하세요."],
    SHARE_BUSY:["Stop the current share first.","현재 공유를 먼저 종료하세요."],
  };
  const key=Object.keys(errors).find(k=>msg.includes(k));
  return key?errors[key][ko?1:0]:msg;
}
