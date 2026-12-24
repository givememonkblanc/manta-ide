import type { ChildProcess } from "node:child_process";
import { spawn } from "cross-spawn";

import type { ChatToolCall } from "../../shared/types";
import { formatSpawnError } from "../platform";
import { buildUserPath } from "../pty/presets";

export interface CliTurnCallbacks {
  onTextDelta: (delta: string) => void;
  onToolCall: (tc: ChatToolCall) => void;
}

const ANSI_RE = /\x1b\[[0-9;?]*[a-zA-Z]/g;

/**
 * Runs a single structured turn via a CLI command (e.g. `manta --backend codex -p <prompt> --auto`)
 * and parses tool markers (`⚙`, `✓`, `✗`) + streamed text lines cleanly.
 */
export function runCliTurn(
  cmd: string,
  args: string[],
  cwd: string,
  extraEnv: Record<string, string>,
  cb: CliTurnCallbacks,
): { promise: Promise<void>; cancel: () => void } {
  let proc: ChildProcess | null = null;
  let cancelled = false;
  let toolSeq = 0;

  const promise = new Promise<void>((resolve, reject) => {
    proc = spawn(cmd, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      env: { ...process.env, ...extraEnv, PATH: buildUserPath(), NO_COLOR: "1" },
    });

    let lineBuf = "";
    let stderrBuf = "";

    const processLine = (rawLine: string) => {
      const clean = rawLine.replace(ANSI_RE, "");
      const trimmed = clean.trim();
      if (trimmed.startsWith("⚙ ")) {
        const rest = trimmed.slice(2).trim();
        const sp = rest.indexOf(" ");
        const name = sp > 0 ? rest.slice(0, sp) : rest;
        const toolArgs = sp > 0 ? rest.slice(sp + 1) : undefined;
        toolSeq += 1;
        cb.onToolCall({ id: `cli_tc_${toolSeq}`, name, status: "running", args: toolArgs });
        return;
      }
      if (trimmed.startsWith("✓ ") || trimmed.startsWith("✗ ")) {
        const ok = trimmed.startsWith("✓ ");
        const body = trimmed.slice(2).trim();
        const name = body.split(" ")[0] || "tool";
        cb.onToolCall({
          id: `cli_tc_${Math.max(1, toolSeq)}`,
          name,
          status: ok ? "completed" : "failed",
          output: body,
        });
        return;
      }
      if (trimmed.startsWith("▸ ")) {
        cb.onTextDelta(`${clean.replace(/^(\s*)▸ /, "$1")}\n`);
        return;
      }
      cb.onTextDelta(`${clean}\n`);
    };

    proc.stdout?.on("data", (chunk: Buffer) => {
      lineBuf += chunk.toString("utf8");
      while (lineBuf.includes("\n")) {
        const idx = lineBuf.indexOf("\n");
        const line = lineBuf.slice(0, idx);
        lineBuf = lineBuf.slice(idx + 1);
        processLine(line);
      }
    });

    proc.stderr?.on("data", (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
    });

    proc.on("error", (err) => reject(formatSpawnError(cmd, err)));
    proc.on("exit", (code) => {
      if (lineBuf.trim()) processLine(lineBuf);
      if (cancelled) {
        resolve();
      } else if (code === 0 || code === null) {
        resolve();
      } else {
        reject(new Error(stderrBuf.trim().slice(0, 300) || `Agent exited with code ${code}`));
      }
    });
  });

  return {
    promise,
    cancel: () => {
      cancelled = true;
      try {
        proc?.kill("SIGTERM");
      } catch {
        // Already exited.
      }
    },
  };
}
