import type { IdeApi } from "../../../shared/api";
import type { ChatBackendId, ChatThread } from "../../../shared/chat";
import type { Node, Outcome } from "../studio/graph";

export function handoffContext(brief:string,node:Node,replies:ReadonlyMap<number,string>) {
  const upstream=node.inputs.flatMap(({from})=>replies.has(from) ?
    ["[Agent #"+(from+1)+" · reference only]\n"+replies.get(from)!.slice(0,4000)] : []);
  return [brief,...upstream].filter(Boolean).join("\n\n");
}

// Electron resolves chatSend at turn completion. The native host returns the
// initial (busy) snapshot and emits the result separately.
export async function handoff(api:Pick<IdeApi,"chatCreate"|"chatSend"|"onChatEvent"|"chatCancel">,
  path:string, backend:ChatBackendId, prompt:string, context:string, signal:AbortSignal,
  mode:"plan"|"build"="plan",timeout=600000):Promise<Outcome> {
  signal.throwIfAborted();
  const chat = await api.chatCreate(path,backend,mode);
  signal.throwIfAborted();
  return new Promise<Outcome>((resolve,reject)=>{
    let ended = false;
    const off = api.onChatEvent(event=>{
      if (event.threadId!==chat.id) return;
      if (event.type==="turn-done" && event.thread) finish(event.thread);
      if (event.type==="thread-deleted") fail("Session deleted");
    });
    const timer=setTimeout(()=>cancel("Timed out"),timeout);
    function cleanup() {
      ended=true;
      off();
      clearTimeout(timer);
      signal.removeEventListener("abort",abort);
    }
    function finish(thread:ChatThread) {
      if (ended || thread.busy) return;
      const last=thread.messages.at(-1);
      cleanup();
      resolve({ok:last?.role==="assistant" && !last.error && !!last.content.trim(),
        log:last?.error || last?.content || "No reply"});
    }
    function fail(error:unknown) {
      if (ended) return;
      cleanup();
      reject(Error(String(error)));
    }
    function cancel(reason:string) {
      if (ended) return;
      fail(reason);
      void api.chatCancel(chat.id).catch(()=>{});
    }
    function abort() { cancel("Cancelled"); }
    signal.addEventListener("abort",abort,{once:true});
    void api.chatSend(chat.id,prompt,[],context).then(finish,fail);
  });
}
