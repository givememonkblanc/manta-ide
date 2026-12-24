import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type {
  AgentPresetId,
  TerminalBufferSnapshot,
  TerminalExitEvent,
  TerminalOutputEvent,
  TerminalSessionInfo,
} from "../../shared/types";
import { isWindows } from "../platform";
import { PTY_BRIDGE_SCRIPT } from "./bridge-script";
import { buildUserPath, resolvePresetCommand } from "./presets";
import { spawnWindowsTerminal } from "./win-pty";

export { resolvePresetCommand } from "./presets";

const MAX_BUFFER_CHARS = 120_000;

interface LiveSession {
  info: TerminalSessionInfo;
  proc?: ChildProcess;
  winHandle?: ReturnType<typeof spawnWindowsTerminal>;
  customCmd?: string[];
  buffer: string;
  lastSeq: number;
}

export class PtyManager {
  private readonly sessions = new Map<string, LiveSession>();
  private readonly onDataCb: (ev: TerminalOutputEvent) => void;
  private readonly onExitCb: (ev: TerminalExitEvent) => void;
  private readonly outputListeners = new Set<(ev: TerminalOutputEvent) => void>();
  private readonly exitListeners = new Set<(ev: TerminalExitEvent) => void>();
  private extraEnv: Record<string, string> = {};

  constructor(
    onData: (ev: TerminalOutputEvent) => void,
    onExit: (ev: TerminalExitEvent) => void,
  ) {
    this.onDataCb = onData;
    this.onExitCb = onExit;
  }

  setExtraEnv(env: Record<string, string>): void {
    this.extraEnv = { ...env };
  }

  list(): TerminalSessionInfo[] {
    return Array.from(this.sessions.values()).map((s) => ({ ...s.info }));
  }

  getSession(sessionId: string): TerminalSessionInfo | null {
    const s = this.sessions.get(sessionId);
    return s ? { ...s.info } : null;
  }

  onOutput(cb: (ev: TerminalOutputEvent) => void): () => void {
    this.outputListeners.add(cb);
    return () => this.outputListeners.delete(cb);
  }

  onExit(cb: (ev: TerminalExitEvent) => void): () => void {
    this.exitListeners.add(cb);
    return () => this.exitListeners.delete(cb);
  }

  getBuffer(sessionId: string): TerminalBufferSnapshot {
    const s = this.sessions.get(sessionId);
    return {
      buffer: s?.buffer ?? "",
      lastSeq: s?.lastSeq ?? 0,
    };
  }

  spawn(
    worktreePath: string,
    preset: AgentPresetId,
    cols = 110,
    rows = 32,
    customCmd?: string[],
    customTitle?: string,
  ): TerminalSessionInfo {
    const resolvedCwd = path.resolve(worktreePath);
    if (!fs.existsSync(resolvedCwd)) {
      throw new Error(`Worktree directory does not exist: ${resolvedCwd}`);
    }

    const resolved = customCmd
      ? { title: customTitle || customCmd[0], cmd: customCmd }
      : resolvePresetCommand(preset);
    const title = customTitle?.trim() || resolved.title;
    const cmd = resolved.cmd;

    const id = `term_${crypto.randomBytes(5).toString("hex")}`;
    const safeCols = Math.max(20, Math.min(400, Math.floor(cols)));
    const safeRows = Math.max(8, Math.min(200, Math.floor(rows)));

    const env = {
      ...process.env,
      ...this.extraEnv,
      ...(preset === "manta-native" && !customCmd ? { MANTA_REMORA_CLIENT: "ide" } : {}),
      PATH: buildUserPath(),
      TERM: "xterm-256color",
      COLORTERM: "truecolor",
    };

    const info: TerminalSessionInfo = {
      id,
      worktreePath: resolvedCwd,
      title,
      preset,
      running: true,
      exitCode: null,
      createdAt: Date.now(),
    };

    const emitText = (text: string) => {
      const s = this.sessions.get(id);
      if (!s) return;
      s.lastSeq += 1;
      s.buffer += text;
      if (s.buffer.length > MAX_BUFFER_CHARS) {
        s.buffer = s.buffer.slice(-MAX_BUFFER_CHARS);
      }
      const ev: TerminalOutputEvent = { sessionId: id, seq: s.lastSeq, data: text };
      this.onDataCb(ev);
      for (const l of this.outputListeners) l(ev);
    };

    const handleExit = (code: number | null) => {
      const s = this.sessions.get(id);
      if (!s) return;
      s.info.running = false;
      s.info.exitCode = code;
      const ev: TerminalExitEvent = { sessionId: id, exitCode: code };
      this.onExitCb(ev);
      for (const l of this.exitListeners) l(ev);
    };

    if (isWindows) {
      const winHandle = spawnWindowsTerminal(cmd, resolvedCwd, env, safeCols, safeRows, emitText, handleExit);
      this.sessions.set(id, { info, winHandle, customCmd, buffer: "", lastSeq: 0 });
      return { ...info };
    }

    const proc = spawn(
      "python3",
      ["-u", "-c", PTY_BRIDGE_SCRIPT, String(safeCols), String(safeRows), ...cmd],
      {
        cwd: resolvedCwd,
        stdio: ["pipe", "pipe", "pipe"],
        env,
      },
    );

    this.sessions.set(id, { info, proc, customCmd, buffer: "", lastSeq: 0 });
    proc.stdout?.on("data", (chunk: Buffer) => emitText(chunk.toString("utf8")));
    proc.stderr?.on("data", (chunk: Buffer) => emitText(chunk.toString("utf8")));
    proc.on("exit", handleExit);

    return { ...info };
  }

  write(sessionId: string, data: string): void {
    const s = this.sessions.get(sessionId);
    if (!s || !s.info.running) return;
    if (s.winHandle) {
      s.winHandle.write(data.replace(/\r?\n/g, "\r"));
      return;
    }
    if (!s.proc?.stdin?.writable) return;
    const payload = JSON.stringify({
      t: "i",
      d: Buffer.from(data, "utf8").toString("base64"),
    });
    s.proc.stdin.write(`${payload}\n`);
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const s = this.sessions.get(sessionId);
    if (!s?.info.running) return;
    if (s.winHandle) {
      s.winHandle.resize(Math.max(20, Math.min(400, Math.floor(cols))), Math.max(8, Math.min(200, Math.floor(rows))));
      return;
    }
    if (!s.proc?.stdin?.writable) return;
    const payload = JSON.stringify({
      t: "r",
      c: Math.max(20, Math.min(400, Math.floor(cols))),
      r: Math.max(8, Math.min(200, Math.floor(rows))),
    });
    s.proc.stdin.write(`${payload}\n`);
  }

  rename(sessionId: string, nextTitle: string): TerminalSessionInfo | null {
    const s = this.sessions.get(sessionId);
    const clean = nextTitle.trim();
    if (!s || !clean) return s ? { ...s.info } : null;
    s.info.title = clean.slice(0, 48);
    return { ...s.info };
  }

  restart(sessionId: string): TerminalSessionInfo {
    const prev = this.sessions.get(sessionId);
    if (!prev) {
      throw new Error(`Unknown terminal session: ${sessionId}`);
    }
    const { worktreePath, preset, title } = prev.info;
    this.close(sessionId);
    return this.spawn(worktreePath, preset, 110, 32, prev.customCmd, title);
  }

  close(sessionId: string): void {
    const s = this.sessions.get(sessionId);
    if (!s) return;
    if (s.winHandle) {
      if (s.info.running) s.winHandle.kill();
    } else if (s.info.running) {
      s.proc?.kill("SIGTERM");
    }
    this.sessions.delete(sessionId);
  }

  closeAllForWorktree(worktreePath: string): void {
    const target = path.resolve(worktreePath);
    for (const [id, s] of this.sessions.entries()) {
      if (path.resolve(s.info.worktreePath) === target) {
        this.close(id);
      }
    }
  }

  disposeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.close(id);
    }
  }
}
