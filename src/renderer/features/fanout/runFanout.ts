import { fanoutBranch, type FanoutAgent } from "../../../shared/fanout";
import type { IdeApi } from "../../../shared/api";
import type { ChatBackendId } from "../../../shared/chat";
import type { AgentPresetId } from "../../../shared/presets";

export type FanoutApi = Pick<
  IdeApi,
  "createWorktree" | "spawnTerminal" | "writeTerminal" | "chatCreate" | "chatSend"
> &
  Partial<Pick<IdeApi, "onTerminalData" | "getTerminalBuffer">>;

export interface FanoutRequest {
  repoPath: string;
  baseRef: string;
  group: string;
  prompt: string;
  assignments?: Record<string,string>;
  brief?:string;
  padoSource?:string;
  agents: FanoutAgent[];
}

export interface FanoutOutcome {
  agent: FanoutAgent;
  /** Set once the worktree exists, even if starting the agent failed afterwards. */
  worktreePath?: string;
  error?: string;
}

export interface FanoutOptions {
  /** Fallback when the host cannot report terminal output: wait this long before typing the prompt. */
  terminalDelayMs?: number;
  /** Output must stay quiet this long (after the agent has drawn something) before the prompt is typed. */
  quietMs?: number;
  /** Give up waiting for the agent to settle and type the prompt anyway. */
  maxWaitMs?: number;
  schedule?: (fn: () => void, ms: number) => void;
  /** Timer pair, injectable for tests. Defaults to setTimeout/clearTimeout. */
  timers?: { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };
  onSendError?: (agent:FanoutAgent,error:unknown)=>void;
  onProgress?: (done: number, total: number) => void;
}

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

/** Text to type into a terminal agent. Multi-line prompts use bracketed paste so a newline does not submit early. */
export function terminalPromptInput(prompt: string): string {
  const text = prompt.replace(/\r\n?/g,"\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g,"").trim();
  return text.includes("\n") ? `${PASTE_START}${text}${PASTE_END}\r` : `${text}\r`;
}

/**
 * Types `text` into a terminal once the agent looks ready: it has printed something and then gone quiet.
 * A TUI that is still starting (or still loading a model) keeps producing output, so this adapts to slow
 * machines where a fixed delay would type into a half-started program. Falls back to `maxWaitMs`.
 */
export function sendWhenReady(
  api: FanoutApi,
  sessionId: string,
  text: string,
  opts: Pick<FanoutOptions, "quietMs" | "maxWaitMs" | "timers">,
): () => void {
  const quietMs = opts.quietMs ?? 800;
  const maxWaitMs = opts.maxWaitMs ?? 20000;
  const timers = opts.timers ?? {
    set: (fn: () => void, ms: number) => setTimeout(fn, ms),
    clear: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  let done = false;
  let quiet: unknown;
  let unsubscribe: (() => void) | undefined;
  let maxTimer: unknown;

  const fire = () => {
    if (done) return;
    done = true;
    timers.clear(quiet);
    timers.clear(maxTimer);
    unsubscribe?.();
    api.writeTerminal(sessionId, text);
  };
  const armQuiet = () => {
    timers.clear(quiet);
    quiet = timers.set(fire, quietMs);
  };

  unsubscribe = api.onTerminalData?.((ev) => {
    if (ev.sessionId === sessionId) armQuiet();
  });
  maxTimer = timers.set(fire, maxWaitMs);
  // Output printed before we subscribed still counts as "has drawn something".
  void api
    .getTerminalBuffer?.(sessionId)
    .then((snap) => {
      if (!done && snap.buffer.length > 0) armQuiet();
    })
    .catch(() => {});
  return () => {
    done = true;
    timers.clear(quiet);
    timers.clear(maxTimer);
    unsubscribe?.();
  };
}

/**
 * Creates one worktree per agent from the same base and includes the shared task and any individual assignment.
 * Worktrees are created one at a time (parallel `git worktree add` on one repo contends on locks).
 * A failure only affects its own agent; the others still run.
 */
export async function runFanout(
  api: FanoutApi,
  req: FanoutRequest,
  opts: FanoutOptions = {},
): Promise<FanoutOutcome[]> {
  const delay = opts.terminalDelayMs ?? 2500;
  const schedule = opts.schedule ?? ((fn, ms) => void setTimeout(fn, ms));
  const outcomes: FanoutOutcome[] = [];

  for (const agent of req.agents) {
    const outcome: FanoutOutcome = { agent };
    outcomes.push(outcome);
    try {
      const { createdPath } = await api.createWorktree({
        repoPath: req.repoPath,
        branchName: fanoutBranch(req.group, agent.id),
        baseRef: req.baseRef,
      });
      outcome.worktreePath = createdPath;

      const assignment = req.assignments?.[agent.id]?.trim();
      const prompt = [assignment,req.prompt].filter(Boolean).join("\n\n");
      if (agent.kind === "chat") {
        const thread = await api.chatCreate(createdPath, agent.target as ChatBackendId, "build",
          agent.target === "team" ? req.padoSource : undefined);
        // Not awaited to completion: the turn streams while the next agent is being set up.
        void api.chatSend(thread.id,prompt,[],req.brief).catch(e=>opts.onSendError?.(agent,e));
      } else {
        const session = await api.spawnTerminal(createdPath, agent.target as AgentPresetId, 110, 32);
        const input = terminalPromptInput([req.brief,prompt].filter(Boolean).join("\n\n"));
        if (api.onTerminalData) sendWhenReady(api, session.id, input, opts);
        else schedule(() => api.writeTerminal(session.id, input), delay);
      }
    } catch (err) {
      outcome.error = err instanceof Error ? err.message : String(err);
    }
    opts.onProgress?.(outcomes.length, req.agents.length);
  }
  return outcomes;
}
