import type { Recommendation } from "./cloud";

export type Op = "login" | "connect" | "plan" | "apply" | "status" | "backup" | "restore-plan" | "restore";
export type Settings = {
  profile: string;
  account?: string;
  name: string;
  kind: "static" | "docker";
  internal: string;
  folder: string;
  probe: string;
  domain?: string;
  postgres?: "yes";
};
export type Request = Settings & { approve?: string; backupId?: string };
export type Reply = {
  state: string;
  account?: string;
  stack?: string;
  digest?: string;
  files?: string[];
  snapshot?: string;
  host?: string;
  database?: string;
  backupId?: string;
  existing?: boolean;
  domain?: string;
  postgres?: boolean;
  backups?: { id: string; state: string; at?: string }[];
};

export function defaults(name: string, hint?: Recommendation): Settings {
  const service = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 32).replace(/^-|-$/g, "");
  return { profile: "default", name: service || "my-app", kind: hint?.kind === "docker" ? "docker" : "static",
    folder: hint?.folder || "dist", internal: "8080", probe: "/" };
}

export function approve(target: Settings, plan: Reply, verified?: string, backupId?: string): Request {
  if (!target.account || plan.account !== target.account || !plan.digest || plan.state !== "review") throw Error("STALE");
  if (backupId) {
    if (plan.backupId !== backupId || plan.snapshot) throw Error("STALE");
    return { ...target, approve: plan.digest, backupId };
  }
  if (!verified || plan.snapshot !== verified || !plan.files?.length) throw Error("STALE");
  return { ...target, approve: plan.digest };
}

export function statusKind(state: string) {
  if (state.endsWith("_IN_PROGRESS") || state === "submitted") return "pending";
  if (state === "CREATE_COMPLETE" || state === "UPDATE_COMPLETE") return "complete";
  if (state === "absent") return "absent";
  return "attention";
}
