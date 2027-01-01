import { useSyncExternalStore } from "react";
import { checkPassed, type CheckResult } from "../../../shared/check";

type Receipt = { head:string; command:string; passed:boolean; time:number; duration:number; output?:string };
const receipts = new Map<string, Receipt | undefined>();
const commands = new Map<string, string>();
const revisions = new Map<string, number>();
const listeners = new Set<() => void>();
const key = (path:string) => "manta.lastCheck." + path;

export function lastCheck(path:string):Receipt|undefined {
  if (!receipts.has(path)) {
    try {
      const value = JSON.parse(sessionStorage.getItem(key(path)) ?? "null");
      if (typeof value?.command === "string") receipts.set(path,value);
    } catch { /* Optional session history. */ }
  }
  return receipts.get(path);
}
export function lastCommand(path:string) {
  return lastCheck(path)?.command ?? commands.get(path) ?? "";
}
function subscribe(listener:()=>void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useLastCheck(path:string) {
  return useSyncExternalStore(subscribe, () => lastCheck(path));
}

export function invalidateCheck(path:string) {
  const command = lastCommand(path);
  if (command) commands.set(path,command);
  revisions.set(path,(revisions.get(path) ?? 0) + 1);
  receipts.set(path,undefined);
  try { sessionStorage.removeItem(key(path)); } catch { /* optional */ }
  listeners.forEach(notify => notify());
}

export function recordCheck(path:string, head:string, command:string, result:CheckResult) {
  const receipt = {head,command,passed:checkPassed(result),duration:result.durationMs,time:Date.now()};
  // Keep output only in memory. It may include private project details.
  receipts.set(path,{...receipt,output:result.output.slice(-4000)});
  try { sessionStorage.setItem(key(path),JSON.stringify(receipt)); } catch { /* optional */ }
  listeners.forEach(notify => notify());
}

export async function runProjectCheck(path:string,head:string,command:string) {
  invalidateCheck(path);
  commands.set(path,command);
  const revision = revisions.get(path);
  const result = await window.ide.runCheck(path,command);
  // A new application or a later check supersedes an in-flight result.
  if (revision === revisions.get(path)) recordCheck(path,head,command,result);
  return result;
}
