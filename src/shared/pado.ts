/** What `pado api` answers. Pado keeps these records; the IDE only shows them and passes decisions on. */

export interface PadoTask {
  id: string;
  title: string;
  intent: string;
  state: string;
  branch: string;
  workdir: string;
  host: string;
  agent: string;
  created: number;
  updated: number;
  owner: string;
  due: string;
  done_when: string;
  limits: string[];
  area: string[];
  engine: string;
  mode: string;
  ahead?: number;
  dirty?: number;
  project?: string;
}

/** waiting: no session yet · running · needs_you: stopped at a question · no_session: its session is gone */
export type PadoOrderState = "waiting" | "running" | "needs_you" | "no_session" | string;

export interface PadoOrder {
  state: PadoOrderState;
  project: string;
  task: PadoTask;
  session: string | null;
  screen: string;
}

export interface PadoOrders {
  orders: PadoOrder[];
  /** How many sessions one person directs at once. */
  span: number;
  open: number;
}

/** request: an approval to decide · session: a session stopped at a question · drift: something untidy */
export interface PadoDeskItem {
  kind: "request" | "session" | "drift" | string;
  title: string;
  detail: string;
  project: string;
  id?: string;
  session?: string;
  who?: string;
  time?: number;
}

export interface PadoHome {
  host: string;
  accepted_today: number;
  orders: { running: number; waiting: number };
  disk: { free_gb: number; total_gb: number } | null;
  desk: PadoDeskItem[];
  recent: { project: string; task: string; what: string; commits: number; time: number }[];
  sessions: { cwd: string; engine: string; project: string; [k: string]: unknown }[];
  tasks: PadoTask[];
  projects: { key: string; path: string | null }[];
  holds: { name?: string; by?: string; until?: number; [k: string]: unknown }[];
}

export interface PadoApproval {
  id: string;
  title: string;
  detail: string;
  agent: string;
  host: string;
  place: string;
  state: "pending" | "approved" | "rejected" | string;
  comment: string;
  created: number;
  decided: number;
}

export interface PadoNewOrder {
  project: string;
  title: string;
  intent: string;
  done_when: string;
  area: string[];
  limits: string[];
  engine: string;
  mode: string;
  owner: string;
  due: string;
}

/** A project key is long (`github.com-owner-name`, `local-name-hash`); people know the last part. */
export function projectLabel(key: string): string {
  const local = key.match(/^local-(.+)-[0-9a-f]{6,}$/);
  if (local) return local[1];
  const parts = key.split("-");
  const host = parts.findIndex((p) => p.includes("."));
  return host >= 0 && parts.length > host + 2 ? parts.slice(host + 2).join("-") : key;
}

/** Why an order form cannot be sent yet, or null. The same things pado refuses. */
export function orderProblem(o: PadoNewOrder): "project" | "title" | "intent" | "done_when" | null {
  if (!o.project) return "project";
  if (!o.title.trim()) return "title";
  if (!o.intent.trim()) return "intent";
  if (!o.done_when.trim()) return "done_when";
  return null;
}
