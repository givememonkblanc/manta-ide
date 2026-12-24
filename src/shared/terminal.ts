import type { AgentPresetId } from "./presets";

export interface TerminalSessionInfo {
  id: string;
  worktreePath: string;
  title: string;
  preset: AgentPresetId;
  running: boolean;
  exitCode: number | null;
  createdAt: number;
}

export interface TerminalBufferSnapshot {
  buffer: string;
  lastSeq: number;
}

export interface TerminalOutputEvent {
  sessionId: string;
  seq: number;
  data: string;
}

export interface TerminalExitEvent {
  sessionId: string;
  exitCode: number | null;
}
