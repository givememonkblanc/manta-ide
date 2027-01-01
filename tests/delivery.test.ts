import { expect, test } from "bun:test";
import { commands, deliver, gates, missing, reviewPassed, type Options, type Runner, type Step } from "../src/shared/delivery";

function project() {
  const plan = { snapshot:"a", head:"HEAD", spec:"task", target:"local", commands:Object.fromEntries(commands.map(k=>[k,k])) };
  const o: Options = {task:"task", criteria:"done", plan, repair:"off", agentReview:false, isolated:true};
  const calls:Step[] = [];
  const control = new AbortController();
  let current = {...plan};
  const io: Runner = {
    inspect: async()=>current, signal:control.signal, start:k=>calls.push(k), finish:()=>{},
    command: async()=>({ok:true,log:"test"}), agent:async()=>({ok:true,log:"PASS\nevidence"}),
  };
  return {o,io,calls,control,change:(patch:Partial<typeof plan>)=>{current={...current,...patch};}};
}

test("no release from missing criteria, missing security test or absent approval",async()=>{
  const {o,io,calls} = project();
  expect(missing({...o,criteria:" "},"check")).toEqual(["spec"]);
  await expect(deliver(o,"deploy",io)).rejects.toThrow("STALE");
  delete o.plan.commands.security;
  await expect(deliver(o,"check",io)).rejects.toThrow("security");
  expect(calls).toEqual([]);
});

test("five gates precede explicit approval, deployment and operation",async()=>{
  const {o,io,calls,change} = project();
  const {snapshot,status} = await deliver(o,"check",io);
  expect(status).toBe("ready");
  expect(calls).toEqual(["spec",...gates]);
  expect((await deliver(o,"deploy",io,snapshot)).status).toBe("live");
  expect(calls.slice(-2)).toEqual(["deploy","health"]);
  change({snapshot:"b"});
  await expect(deliver(o,"deploy",io,snapshot)).rejects.toThrow("STALE");
  expect(calls.filter(k=>k==="deploy")).toHaveLength(1);
});

test("a repair reruns all gates and cannot loop or edit the original",async()=>{
  const {o,io,calls,change} = project();
  o.repair="fix";
  await expect(deliver({...o,isolated:false},"check",io)).rejects.toThrow();
  io.command=async k=>{
    if(k==="fix") change({snapshot:"b"});
    return {ok:k!=="stress",log:k};
  };
  expect((await deliver(o,"check",io)).status).toBe("failed");
  expect(calls).toEqual(["spec","qa","stress","fix","qa","stress"]);
});

test("an agent must supply evidence and a changed repair profile needs new approval",async()=>{
  const {o,io,change,calls} = project();
  o.agentReview=true;
  io.agent=async()=>({ok:true,log:"PASS"});
  expect((await deliver(o,"check",io)).status).toBe("failed");
  expect(calls).not.toContain("build");
  o.repair="agent";
  io.agent=async k=>{
    if(k==="fix") change({target:"external"});
    return {ok:true,log:"FAIL\nwrong result"};
  };
  await expect(deliver(o,"check",io)).rejects.toThrow("STALE");
});

test("a successful agent repair is checked against the new snapshot",async()=>{
  const {o,io,change,calls} = project();
  o.repair="agent";
  let valid=false;
  io.command=async k=>({ok:k!=="qa" || valid,log:k});
  io.agent=async(step,spec,failed)=>{
    expect([step,failed]).toEqual(["fix","qa"]);
    expect(spec).toContain("done");
    valid=true;
    change({snapshot:"b"});
    return {ok:true,log:"fixed"};
  };
  expect(await deliver(o,"check",io)).toEqual({status:"ready",snapshot:"b"});
  expect(calls.slice(-5)).toEqual([...gates]);
});

test("a failed health check requires intervention and rollback is verified",async()=>{
  const {o,io,calls}=project();
  io.command=async k=>({ok:k!=="health",log:k});
  expect((await deliver(o,"deploy",io,"a")).status).toBe("incident");
  expect(calls).not.toContain("rollback");
  io.command=async()=>({ok:true,log:"ok"});
  expect((await deliver(o,"rollback",io)).status).toBe("restored");
  expect(calls.slice(-2)).toEqual(["rollback","health"]);
});

test("stop waits for the current command and prevents later side effects",async()=>{
  const {o,io,calls,control}=project();
  io.command=async()=>{control.abort();return {ok:true,log:"done"};};
  await expect(deliver(o,"check",io)).rejects.toThrow();
  expect(calls).toEqual(["spec","qa"]);
});

test("review accepts a single supported verdict after progress, rejecting ambiguous or empty replies",()=>{
  expect(reviewPassed("Checking local tests.\n\nPASS\n\n- Empty count is zero.")).toBe(true);
  for(const value of ["PASS", "PASS\nFAIL\nA regression", "PASS\nPASS\nEvidence", "PASS without checks", "FAIL\nRejected"]) {
    expect(reviewPassed(value)).toBe(false);
  }
});
