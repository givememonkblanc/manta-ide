import type { PadoWorker } from "../../../shared/api";
import type { WorkCopy } from "../../../shared/workspace";
import type { Agent } from "../agents/model";

export type Flow = NonNullable<WorkCopy["flow"]>;
export type Copy = WorkCopy & { flow: Flow };
export type Stage = Flow["stage"];
export type State = "need" | "run" | "wait" | "fin";
export const stages: Stage[] = ["plan", "build", "verify"];
export type Turn = {
  number: number;
  engine: string;
  request: string;
  reply: string;
  succeeded: boolean;
  review: boolean;
};
export type Activity = {
  goal?: string;
  running?: boolean;
  stage?: Stage;
  engine?: string;
  history?: Turn[];
  files?: string[];
  problem?: string;
  status?: string;
  checked?: boolean;
};
export type Role = { stage: Stage; state: State; engine: string; detail: string };
export type Lane = {
  key: string;
  root: string;
  path: string;
  space: string;
  title: string;
  goal: string;
  time: number;
  roles: Role[];
  copy?: Copy;
  activity?: Activity;
  agent?: Agent;
};
export type Choice = Pick<Flow, "plan" | "build" | "verify" | "auto">;
export const divider = "\n\n[Manta · planning turn]";
export function goalOf(s: string) {
  return s.split(divider)[0].split("\n\n[Manta · folder]")[0].trim();
}
export const display = (s: string, n = 45) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
export function summary(text: string) {
  return text
    .replace(/^[#>*\s-]+/gm, "")
    .replace(/[\x60*]|[-|]{3,}/g, "")
    .replace(/\s+/g, " ")
    .trim();
}
export function question(t?: Turn) {
  const prefix = "MANTA_QUESTION:";
  return t?.succeeded && !t.review && t.reply.trim().startsWith(prefix)
    ? t.reply.trim().slice(prefix.length).trim()
    : undefined;
}
export function verdict(turn?: Turn) {
  if (!turn?.review) return;
  try {
    const v = JSON.parse(turn.reply);
    if (Array.isArray(v.evidence) && v.evidence.every((e: unknown) => typeof e === "string"))
      return { decision: String(v.decision), text: v.evidence.join("\n"), check: v.check };
  } catch {
    /* A partial reply is not a decision. */
  }
}
export function allowed(tool: PadoWorker, stage: Stage) {
  return (
    tool.installed &&
    (stage === "build" ? tool.canWrite : !tool.requiresWrite && (stage !== "verify" || tool.verify))
  );
}
export function suggest(tools: PadoWorker[], stage: Stage, avoid = "") {
  const order = ["codex", "pi", "opencode", "claude", "agy"];
  const available = tools.filter((w) => w.engine !== avoid && allowed(w, stage));
  return order.find((id) => available.some((w) => w.engine === id)) ?? available[0]?.engine ?? "";
}
export function assignments(tools: PadoWorker[]): Choice {
  const build = suggest(tools, "build"),
    verify = suggest(tools, "verify", build);
  const plan = suggest(tools, "plan");
  return { plan, build, verify, auto: Boolean(verify && plan) };
}
export function locked(l: Lane, r: Role) {
  const c = l.copy;
  if (!c || c.applied || c.restored || (l.activity?.running && c.flow.stage !== r.stage)) return true;
  return r.state === "fin" && !(r.stage === "build" && !c.flow.stamp && !l.activity?.running);
}
export function outcome(roles: Role[]): State {
  return (
    (["run", "need", "wait", "fin"] as State[]).find((s) => roles.some((r) => r.state === s)) ?? "wait"
  );
}
export function isCopy(c: WorkCopy): c is Copy {
  return !!c.flow && stages.includes(c.flow.stage) && !!c.flow.id;
}

export function rolesFor(copy: Copy, a: Activity, ko = true): Role[] {
  const f = copy.flow,
    stage = a.stage ?? f.stage;
  const h = a.history ?? [],
    last = h.at(-1);
  const current = verdict(last);
  const result = !a.problem && current?.decision === "pass" && last?.succeeded && f.stamp && f.checked;
  const msg = (kr: string, en: string) => (ko ? kr : en);
  return stages.map((s) => {
    const engine =
      stage === s && a.engine ? a.engine : s === "plan" && !f.plan ? (ko ? "사용자" : "You") : f[s];
    const turn = [...h]
      .reverse()
      .find((t) =>
        s === "verify" ? t.review : !t.review && t.request.includes(divider) === (s === "plan"),
      );
    let state: State = "wait",
      detail = msg("이전 단계 대기", "Waiting for earlier work");
    if (copy.applied || copy.restored) {
      state = "fin";
      detail = copy.restored ? msg("복원 완료", "Restored") : msg("반영 완료", "Applied");
    } else if (stage === s && a.running) {
      state = "run";
      detail = a.status ?? msg("작업 중", "Running");
    } else if (stage === s && (a.problem || f.paused || (last && !last.succeeded))) {
      state = "need";
      detail = a.problem || msg("중단됨 · 이어서 진행", "Paused · continue");
    } else if (s === "plan" && !f.plan) {
      state = "fin";
      detail = msg("사용자 목표 확정", "Goal supplied");
    } else if (s === "verify" && stage === "verify" && result) {
      state = "fin";
      detail = msg("테스트와 검증 통과", "Tests and review passed");
    } else if (
      s !== "verify" &&
      turn?.succeeded &&
      (s === "plan" || stage === "verify" || stage === "build")
    ) {
      state = "fin";
      detail =
        turn.reply.replace(/HANDOFF-[A-Fa-f0-9]{8}/g, "").trim() || msg("작업 기록 저장", "Work saved");
    } else if (s === stage) {
      state = "need";
      detail = msg("진행 확인 필요", "Check progress");
    } else if (
      s === "verify" &&
      stage === "build" &&
      !a.running &&
      !a.problem &&
      !f.paused &&
      last?.succeeded
    ) {
      state = "need";
      detail = msg("독립 검증 요청", "Request independent review");
    }
    return { stage: s, engine, state, detail };
  });
}
export function historyText(t: Turn) {
  return question(t) || verdict(t)?.text || t.reply || (t.succeeded ? "" : "—");
}
export function routing(stage: Stage, target: string, h: Turn[]) {
  const last = [...h].reverse().find((t) => !t.review);
  if (stage === "verify") {
    if (!last || last.engine === target) throw Error("A different reviewer is required.");
    return "verify";
  }
  return !last ? "start" : last.engine === target ? "resume" : "switch";
}
export function editsAllowed(c: Copy, a: Activity) {
  return (
    !a.problem &&
    !c.flow.paused &&
    !a.running &&
    !c.applied &&
    !c.restored &&
    !!c.flow.stamp &&
    c.flow.checked &&
    a.history?.at(-1)?.succeeded &&
    verdict(a.history.at(-1))?.decision === "pass"
  );
}
