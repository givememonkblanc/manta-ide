import { fanoutBranch, type FanoutAgent } from "../../../shared/fanout";
import type { IdeApi } from "../../../shared/api";
import type { ChatBackendId } from "../../../shared/chat";
import type { AgentPresetId } from "../../../shared/presets";

export type FanoutApi = Pick<
  IdeApi,
  "createWorktree" | "spawnTerminal" | "writeTerminal" | "chatCreate" | "chatSend"
>;

export interface FanoutRequest {
  repoPath: string;
  baseRef: string;
  group: string;
  prompt: string;
  agents: FanoutAgent[];
}

export interface FanoutOutcome {
  agent: FanoutAgent;
  /** Set once the worktree exists, even if starting the agent failed afterwards. */
  worktreePath?: string;
  error?: string;
}

export interface FanoutOptions {
  /** Terminal TUIs need a moment to start before they can take input. */
  terminalDelayMs?: number;
  schedule?: (fn: () => void, ms: number) => void;
  onProgress?: (done: number, total: number) => void;
}

const PASTE_START = "\x1b[200~";
const PASTE_END = "\x1b[201~";

/** Text to type into a terminal agent. Multi-line prompts use bracketed paste so a newline does not submit early. */
export function terminalPromptInput(prompt: string): string {
  const text = prompt.trim();
  return text.includes("\n") ? `${PASTE_START}${text}${PASTE_END}\r` : `${text}\r`;
}

/**
 * Creates one worktree per agent from the same base and starts every agent on the same prompt.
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

      if (agent.kind === "chat") {
        const thread = await api.chatCreate(createdPath, agent.target as ChatBackendId, "build");
        // Not awaited to completion: the turn streams while the next agent is being set up.
        void api.chatSend(thread.id, req.prompt).catch(() => {});
      } else {
        const session = await api.spawnTerminal(createdPath, agent.target as AgentPresetId, 110, 32);
        schedule(() => api.writeTerminal(session.id, terminalPromptInput(req.prompt)), delay);
      }
    } catch (err) {
      outcome.error = err instanceof Error ? err.message : String(err);
    }
    opts.onProgress?.(outcomes.length, req.agents.length);
  }
  return outcomes;
}
