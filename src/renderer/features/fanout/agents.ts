import type { FanoutAgent } from "../../../shared/fanout";

/** Agents that can take part in a fan-out. Chat agents receive the prompt reliably; terminal agents get it typed in. */
export const FANOUT_AGENTS: FanoutAgent[] = [
  { id: "chat-manta-native", label: "Chat · manta (native)", kind: "chat", target: "manta-native" },
  { id: "chat-manta-agy", label: "Chat · manta (agy)", kind: "chat", target: "manta-agy" },
  { id: "chat-manta-codex", label: "Chat · manta (codex)", kind: "chat", target: "manta-codex" },
  { id: "codex", label: "Terminal · codex", kind: "terminal", target: "codex" },
  { id: "agy", label: "Terminal · agy", kind: "terminal", target: "agy" },
  { id: "claude", label: "Terminal · claude", kind: "terminal", target: "claude" },
  { id: "opencode", label: "Terminal · opencode", kind: "terminal", target: "opencode" },
  { id: "manta-native", label: "Terminal · manta (native TUI)", kind: "terminal", target: "manta-native" },
];

export const DEFAULT_FANOUT_SELECTION = ["chat-manta-native", "codex"];
