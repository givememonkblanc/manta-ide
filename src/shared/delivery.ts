/** Commands come from the reviewed project profile. Discovery never executes them. */
export const gates = ["qa", "stress", "security", "review", "build"] as const;
export const commands = [...gates, "fix", "deploy", "health", "rollback"] as const;
export type Command = typeof commands[number];
export type Step = Command | "spec" | "develop";
export type Plan = {
  recommendation?: import("./cloud").Recommendation;
  head: string;
  snapshot: string;
  spec: string;
  target: string;
  commands: Partial<Record<Command, string>>;
};
export type Receipt = {
  root: string;
  path: string;
  head: string;
  snapshot: string;
  time: number;
  step: Step;
  passed: boolean;
  duration: number;
  attempt: number;
};
export type Action = "check" | "develop" | "deploy" | "health" | "rollback";
export type Status = "draft" | "running" | "stopped" | "failed" | "ready" | "live" | "incident" | "restored";
export type Result = { ok: boolean; log: string };
export type Options = {
  plan: Plan;
  task: string;
  criteria: string;
  repair: "off" | "fix" | "agent";
  agentReview: boolean;
  isolated: boolean;
};
export type Runner = {
  inspect: () => Promise<Plan>;
  command: (step: Command, command: string) => Promise<Result>;
  agent: (step: "develop" | "review" | "fix", spec: string, failure?: Step) => Promise<Result>;
  start: (step: Step) => void;
  finish: (step: Step, result: Result, attempt: number, elapsed: number) => void;
  signal: AbortSignal;
};

export function missing(o: Options, action: Action): Step[] {
  if (action === "health") return o.plan.commands.health ? [] : ["health"];
  if (action === "rollback") return (["rollback","health"] as const).filter(k=>!o.plan.commands[k]);
  const requirements: Step[] = [];
  if (!o.task.trim() || !o.criteria.trim()) requirements.push("spec");
  if (action === "develop" || o.repair !== "off") {
    if (!o.isolated) requirements.push("develop");
  }
  if (action === "develop") return requirements;
  for (const stage of gates) {
    if (stage === "review" && o.agentReview) continue;
    if (!o.plan.commands[stage]) requirements.push(stage);
  }
  if (o.repair === "fix" && !o.plan.commands.fix) requirements.push("fix");
  if (action === "deploy") {
    if (!o.plan.target.trim() || !o.plan.commands.deploy) requirements.push("deploy");
    if (!o.plan.commands.health) requirements.push("health");
  }
  return requirements;
}

// Direct agents may prepend progress updates to their final response.
export function reviewPassed(log: string) {
  const lines = log.split(/\r?\n/).map(line=>line.trim());
  const votes = lines.filter(line=>/^(?:PASS|FAIL)\b/i.test(line));
  return votes.length === 1 && votes[0] === "PASS" &&
    lines.slice(lines.indexOf("PASS")+1).some(line=>line.length >= 8);
}

export type Verdict = { status: Status; snapshot?: string };
export async function deliver(o: Options, action: Action, io: Runner, verified?: string): Promise<Verdict> {
  const absent = missing(o, action);
  if (absent.length) throw Error("Missing: " + absent.join(", "));
  const spec = [o.task.trim(), o.criteria.trim()].join("\n\n");
  let attempt = 1;
  const guard = () => io.signal.throwIfAborted();
  async function run(step: Step, failure?: Step) {
    guard();
    const start = Date.now();
    io.start(step);
    let result: Result;
    try {
      if (step === "spec") result = {ok: true, log: spec};
      else if (step === "develop" || (step === "review" && o.agentReview) ||
               (step === "fix" && o.repair === "agent")) {
        result = await io.agent(step, spec, failure);
        if (step === "review") result.ok = result.ok && reviewPassed(result.log);
      } else result = await io.command(step, o.plan.commands[step]!);
    } catch (error) {
      result = {ok: false, log: String(error)};
    }
    io.finish(step, result, attempt, Date.now() - start);
    guard();
    return result.ok;
  }
  async function same(snapshot?: string) {
    guard();
    const current = await io.inspect();
    guard();
    if (!snapshot || current.snapshot !== snapshot) throw Error("STALE");
    return current;
  }

  if (action === "health" || action === "rollback") {
    if (action === "rollback" && !await run("rollback")) return {status: "incident"};
    if (!o.plan.commands.health || !await run("health")) return {status: "incident"};
    return {status: action === "rollback" ? "restored" : "live"};
  }
  if (action === "deploy") {
    await same(verified);
    if (!await run("deploy") || !await run("health")) return {status: "incident"};
    return {status: "live"};
  }
  await run("spec");
  if (action === "develop") {
    if (!await run("develop")) return {status: "failed"};
    // Newly generated commands require review before they may run.
    return {status: "draft"};
  }
  let snapshot = o.plan.snapshot;
  const original = await same(snapshot);
  for (;;) {
    let failed: Step | undefined;
    for (const step of gates) {
      if (!await run(step)) { failed = step; break; }
    }
    await same(snapshot);
    if (!failed) return {status: "ready", snapshot};
    if (attempt !== 1 || o.repair === "off" || !await run("fix", failed)) return {status: "failed"};
    const changed = await io.inspect();
    // Never silently adopt a different command or deployment destination after a repair.
    if (JSON.stringify(changed.commands) !== JSON.stringify(original.commands) ||
        changed.target !== original.target || changed.spec !== original.spec) throw Error("STALE");
    snapshot = changed.snapshot;
    attempt++;
  }
}
