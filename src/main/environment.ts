import path from "node:path";

import type { EnvironmentReport, EnvironmentTool } from "../shared/environment";
import { resolveBinary } from "./platform";

const TOOLS: Array<Pick<EnvironmentTool, "id" | "label" | "install"> & { names: string[] }> = [
  { id: "git", label: "Git", install: "https://git-scm.com/downloads", names: ["git"] },
  { id: "manta", label: "Manta CLI", install: "https://github.com/givememonkblanc/manta", names: ["manta", "rustcode"] },
  { id: "codex", label: "Codex CLI", install: "npm i -g @openai/codex", names: ["codex"] },
  { id: "agy", label: "Antigravity (agy)", install: "https://antigravity.google", names: ["agy"] },
  { id: "claude", label: "Claude Code", install: "npm i -g @anthropic-ai/claude-code", names: ["claude"] },
  { id: "opencode", label: "OpenCode", install: "npm i -g opencode-ai", names: ["opencode"] },
];

/** `resolveBinary` returns the bare name when nothing is found, so only an absolute result counts as found. */
export function checkEnvironment(resolve: (names: string[]) => string = resolveBinary): EnvironmentReport {
  return {
    tools: TOOLS.map(({ names, ...tool }) => {
      const resolved = resolve(names);
      const found = path.isAbsolute(resolved);
      return { ...tool, found, path: found ? resolved : null };
    }),
  };
}
