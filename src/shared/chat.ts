/**
 * `manta-*` run through the Manta CLI. The others are the agents' own CLIs, driven directly by
 * the native shell (see `IdeCapabilities.directAgents`).
 */
export type ChatBackendId =
  | "manta-agy"
  | "manta-codex"
  | "manta-native"
  | "claude"
  | "codex"
  | "agy"
  | "opencode";
export type ChatMode = "build" | "plan";

export interface ChatToolCall {
  id: string;
  name: string;
  status: "running" | "completed" | "failed";
  args?: string;
  output?: string;
}

export interface ChatImageAttachment {
  id: string;
  fileName: string;
  caption?: string;
  dataUrl: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
  streaming?: boolean;
  toolCalls?: ChatToolCall[];
  images?: ChatImageAttachment[];
  error?: string;
}

export interface ChatThread {
  id: string;
  worktreePath: string;
  title: string;
  backend: ChatBackendId;
  mode: ChatMode;
  busy: boolean;
  createdAt: number;
  messages: ChatMessage[];
  /** Loaded from disk after a restart: the history is shown, but the agent does not remember it. */
  restored?: boolean;
}

export interface ChatStreamEvent {
  type: "thread-updated" | "message-delta" | "tool-call" | "turn-done" | "thread-deleted";
  threadId: string;
  thread?: ChatThread;
  messageId?: string;
  delta?: string;
  toolCall?: ChatToolCall;
}
