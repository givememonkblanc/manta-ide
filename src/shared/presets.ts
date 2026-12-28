export type AgentPresetId =
  | "manta-agy"
  | "manta-codex"
  | "manta-native"
  | "agy"
  | "codex"
  | "claude"
  | "opencode"
  | "shell";

export interface AgentPreset {
  id: AgentPresetId;
  label: string;
  shortLabel: string;
  description: string;
}

export const AGENT_PRESETS: AgentPreset[] = [
  {
    id: "manta-native",
    label: "manta (native)",
    shortLabel: "manta·native",
    description: "Manta Core · configured model gateway or local API",
  },
  {
    id: "manta-agy",
    label: "manta (agy)",
    shortLabel: "manta·agy",
    description: "Manta TUI powered by official agy acp",
  },
  {
    id: "manta-codex",
    label: "manta (codex)",
    shortLabel: "manta·codex",
    description: "Manta TUI powered by official codex app-server",
  },
  {
    id: "agy",
    label: "agy",
    shortLabel: "agy",
    description: "Google Antigravity CLI",
  },
  {
    id: "codex",
    label: "codex",
    shortLabel: "codex",
    description: "OpenAI Codex CLI",
  },
  {
    id: "claude",
    label: "claude",
    shortLabel: "claude",
    description: "Anthropic Claude Code CLI",
  },
  {
    id: "opencode",
    label: "opencode",
    shortLabel: "opencode",
    description: "OpenCode CLI",
  },
  {
    id: "shell",
    label: "Terminal",
    shortLabel: "shell",
    description: "Interactive login shell",
  },
];
