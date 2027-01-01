export type Recommendation = {
  kind:"static"|"docker"|"desktop"|"unknown";
  evidence:string;
  folder:string;
  dockerfile:boolean;
  stateful:boolean;
};
export type Target = {
  host:string; name:string; port:string; kind:"static"|"docker";
  folder:string; internal:string; probe:string;
  digest?:string; snapshot?:string;
};
export type Operation = "doctor"|"preview"|"deploy"|"status"|"rollback"|"stop";
export type Response = {
  state?:string; digest?:string; snapshot?:string; files?:string[];
  accepted?:boolean; port?:number; previous?:string; checked?:number;
  existing?:boolean; portFree?:boolean; portUsable?:boolean;
  python?:string; docker?:boolean; space?:number;
  events?:{event:string;time:number}[];
};

export function suggest(name:string, hint?:Recommendation):Target {
  return {name:name.toLowerCase().replace(/[^a-z0-9_-]/g,"-").replace(/^[-_]+/,"").slice(0,40) || "my-app",
    host:"local", port:"18080", kind:hint?.kind==="docker"?"docker":"static",
    folder:hint?.folder || "dist", internal:"8080", probe:"/"};
}

export function validTarget(t:Target) {
  const port=(value:string,min:number)=>/^\d{1,5}$/.test(value) && Number(value)>=min && Number(value)<=65535;
  return /^[a-zA-Z0-9][\w.-]*(?:@[a-zA-Z0-9][\w.-]*)?$/.test(t.host) && t.host.length<=200 &&
    /^[a-zA-Z0-9][\w-]{0,47}$/.test(t.name) && port(t.port,1024) && port(t.internal,1) &&
    /^\/(?!\/)[\w./-]{0,255}$/.test(t.probe) &&
    (t.kind==="docker" || t.folder.split("/").every(x=>x && x!=="." && x!==".." && !/[\\:]/.test(x)));
}

export function approvedTarget(target:Target, proof:Response, verified?:string):Target {
  if (!validTarget(target) || !verified || proof.snapshot!==verified || !proof.digest ||
    !proof.files?.length) throw Error("STALE");
  return {...target,digest:proof.digest,snapshot:verified};
}
