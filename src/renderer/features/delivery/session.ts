import type { ChatBackendId } from "../../../shared/chat";
import type { Action, Options, Plan, Result, Status, Step } from "../../../shared/delivery";

export type Entry = Result & { step: Step; attempt: number; duration: number };
type State = {
  path: string;
  plan?: Plan;
  task: string;
  criteria: string;
  repair: Options["repair"];
  engine: ChatBackendId;
  agentReview: boolean;
  phase: Status;
  active?: Step;
  action?: Action;
  verified?: string;
  error?: string;
  cloudOpen?: boolean;
  cloudBusy?: boolean;
  loading: boolean;
  entries: Entry[];
};

function initial(path: string): State {
  return {path, task: "", criteria: "", repair: "off", agentReview: false, engine: "codex",
    phase: "draft", loading: false, entries: []};
}

// One active sequence per project, even when the user leaves the dashboard.
// Prompts, commands and raw output stay in memory. Only receipts go to the workspace ledger.
class Session {
  state: State;
  controller?: AbortController;
  private listeners = new Set<() => void>();
  constructor(root: string) { this.state = initial(root); }
  subscribe = (cb: () => void) => {
    this.listeners.add(cb);
    return () => { this.listeners.delete(cb); };
  };
  read = () => this.state;
  set(patch: Partial<State>) {
    this.state = {...this.state, ...patch};
    this.listeners.forEach(cb => cb());
  }
  edit(patch: Partial<State>) {
    if (!this.controller && !this.state.loading && !this.state.cloudBusy)
      this.set({verified: undefined, phase: "draft", error: "", entries: [], ...patch});
  }
  async load(path: string, keepSpec = false) {
    if (this.controller || this.state.loading || this.state.cloudBusy) return;
    const previous = this.state;
    this.set({...initial(path), cloudOpen: undefined, plan: undefined, loading: true, verified: undefined,
      error: "", engine: previous.engine, task: keepSpec ? previous.task : "",
      criteria: keepSpec ? previous.criteria : ""});
    try {
      const plan = await window.ide.deliveryPlan!(path);
      this.set({plan, task: this.state.task || plan.spec, loading: false});
    } catch (err) { this.set({error: String(err), loading: false}); }
  }
}
const sessions = new Map<string, Session>();
export function session(root: string) {
  if (!sessions.has(root)) sessions.set(root, new Session(root));
  return sessions.get(root)!;
}
