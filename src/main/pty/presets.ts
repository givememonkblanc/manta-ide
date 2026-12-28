import path from "node:path";

import type { AgentPresetId } from "../../shared/types";
import { buildUserPath, isWindows, resolveBinary } from "../platform";

export { buildUserPath };

export function resolvePresetCommand(preset: AgentPresetId): {
  title: string;
  cmd: string[];
} {
  const mantaBin = resolveBinary(["manta", "rustcode"]);
  const shellBin = isWindows
    ? resolveBinary(["powershell"])
    : process.env.SHELL || "/bin/bash";

  switch (preset) {
    case "manta-agy":
      return { title: "manta (agy)", cmd: [mantaBin, "--backend", "agy"] };
    case "manta-codex":
      return { title: "manta (codex)", cmd: [mantaBin, "--backend", "codex"] };
    case "manta-native":
      return { title: "manta (native)", cmd: [mantaBin, "--backend", "native"] };
    case "agy":
      return { title: "agy", cmd: [resolveBinary(["agy"])] };
    case "codex":
      return { title: "codex", cmd: [resolveBinary(["codex"])] };
    case "claude":
      return { title: "claude", cmd: [resolveBinary(["claude"])] };
    case "opencode":
      return { title: "opencode", cmd: [resolveBinary(["opencode"])] };
    case "shell":
      return {
        title: isWindows ? "PowerShell" : path.basename(shellBin),
        cmd: isWindows ? [shellBin, "-NoLogo"] : [shellBin, "-l"],
      };
  }
}
