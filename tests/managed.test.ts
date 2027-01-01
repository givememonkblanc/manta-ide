import {expect, test} from "bun:test";
import {approve, defaults, statusKind} from "../src/shared/managed";

const target={...defaults("My project / Demo"),account:"123456789012"};
const review={state:"review",account:target.account,digest:"reviewed",files:["index.html"],snapshot:"gates"};
test("managed hosting starts with a default domain and no billable database",()=>{
  expect(target.name).toBe("my-project-demo");
  expect(target.postgres).toBeUndefined();
  expect(target.domain).toBeUndefined();
});
test("deployment requires matching account and exact verified sources",()=>{
  expect(approve(target,review,"gates").approve).toBe("reviewed");
  expect(()=>approve(target,review,"other")).toThrow("STALE");
  expect(()=>approve(target,{...review,account:"321"},"gates")).toThrow("STALE");
  expect(()=>approve(target,{...review,files:[]},"gates")).toThrow("STALE");
});
test("restore permits the reviewed snapshot only and cannot reuse an app approval",()=>{
  const proof={...review,snapshot:"",files:[],backupId:"night"};
  expect(approve(target,proof,undefined,"night").backupId).toBe("night");
  expect(()=>approve(target,proof,undefined,"older")).toThrow("STALE");
  expect(()=>approve(target,review,"gates","night")).toThrow("STALE");
});
test("a submitted stack or rolled back update is never shown as successful",()=>{
  expect(statusKind("submitted")).toBe("pending");
  expect(statusKind("CREATE_IN_PROGRESS")).toBe("pending");
  expect(statusKind("UPDATE_ROLLBACK_COMPLETE")).toBe("attention");
  expect(statusKind("CREATE_COMPLETE")).toBe("complete");
});

test("a later app release can reference the database's previous recovery point",()=>{
  const request=approve(target,{...review,backupId:"earlier"},"gates");
  expect(request.approve).toBe("reviewed");
  expect(request.backupId).toBeUndefined();
});
