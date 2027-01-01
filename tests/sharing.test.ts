import { expect, test } from "bun:test";
import { portOK, publishRequest, shareError, type Result } from "../src/shared/sharing";

test("a share accepts a single unprivileged HTTP port",()=>{
  for(const p of ["3000","1024","65535"])expect(portOK(p)).toBeTrue();
  for(const p of ["22","0","65536","0001","-1","https://localhost:3000","1234/"])expect(portOK(p)).toBeFalse();
});

test("Workers upload cannot use an anonymous preview or a stale account",()=>{
  const target={name:"demo",account:"one",folder:"dist"};
  const proof:Result={state:"review",snapshot:"checked",account:"one",digest:"files",files:["index.html"]};
  expect(publishRequest(target,proof,"checked")).toEqual({...target,digest:"files",snapshot:"checked"});
  for(const patch of [{files:[]},{digest:undefined},{account:undefined},{account:"two"},{snapshot:"yesterday"}]){
    expect(()=>publishRequest(target,{...proof,...patch},"checked")).toThrow("STALE");
  }
  expect(()=>publishRequest(target,proof)).toThrow("STALE");
});

test("connection errors give actionable messages in both languages",()=>{
  expect(shareError(new Error("TAILSCALE_BUSY"),true)).toContain("기존 Serve");
  expect(shareError(new Error("APP_OFFLINE"),false)).toContain("HTTP");
  expect(shareError("INVALID_PORT",true)).toContain("만타 관리");
});
