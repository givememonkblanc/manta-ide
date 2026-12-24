import { AgyTurn } from "./reef";
import type { ChildProcess } from "node:child_process";
import { spawn } from "cross-spawn";

import type { ChatMode, ChatToolCall } from "../../shared/types";
import { formatSpawnError } from "../platform";
import { buildUserPath } from "../pty/presets";

export interface AcpStreamCallbacks {
  onTextDelta: (delta: string) => void;
  onToolCall: (tc: ChatToolCall) => void;
}

interface PendingReq {
  resolve: (result: unknown) => void;
  reject: (err: Error) => void;
}

/**
 * Lightweight stdio JSON-RPC 2.0 ACP client for `agy acp` and `manta acp`.
 * Streams structured assistant text chunks and tool call cards with native cancellation.
 */
export class AcpChatClient {
  private readonly proc: ChildProcess;
  private readonly pending = new Map<number, PendingReq>();
  private nextId = 1;
  private buf = "";
  private sessionId: string | null = null;
  private activeCb: AcpStreamCallbacks | null = null;
  private mode: ChatMode;
  private closed = false;
  private reef?: AgyTurn;

  constructor(
    cmd: string,
    args: string[],
    cwd: string,
    mode: ChatMode,
    extraEnv: Record<string, string> = {},
    private readonly directAgy = false,
  ) {
    this.mode = mode;
    this.proc = spawn(cmd, args, {
      cwd,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      env: { ...process.env, ...extraEnv, PATH: buildUserPath() },
    });

    this.proc.stdout?.on("data", (chunk: Buffer) => {
      this.buf += chunk.toString("utf8");
      while (this.buf.includes("\n")) {
        const idx = this.buf.indexOf("\n");
        const line = this.buf.slice(0, idx).trim();
        this.buf = this.buf.slice(idx + 1);
        if (line) this.handleLine(line);
      }
    });

    let stderrTail = "";
    this.proc.stderr?.on("data", (chunk: Buffer) => {
      stderrTail = (stderrTail + chunk.toString("utf8")).slice(-1000);
    });

    const fail = (error: Error) => {
      this.closed = true;
      for (const p of this.pending.values()) {
        p.reject(error);
      }
      this.pending.clear();
    };
    this.proc.once("error", (err) => fail(formatSpawnError(cmd, err)));
    this.proc.stdin?.on("error", (err) => fail(formatSpawnError(cmd, err)));
    this.proc.once("exit", (code) => {
      const detail = stderrTail.trim();
      fail(new Error(detail || `ACP agent process exited${code !== null ? ` (code ${code})` : ""}`));
    });
  }

  isAlive(): boolean {
    return !this.closed && this.proc.exitCode === null;
  }

  setMode(mode: ChatMode): void {
    this.mode = mode;
  }

  private writeMsg(msg: unknown): void {
    if (!this.proc.stdin?.writable) return;
    this.proc.stdin.write(`${JSON.stringify(msg)}\n`);
  }

  private request(method: string, params: unknown): Promise<unknown> {
    if (this.closed) return Promise.reject(new Error("ACP agent is unavailable"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.writeMsg({ jsonrpc: "2.0", id, method, params });
    });
  }

  private handleLine(line: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }

    // Response to our request
    if (typeof msg.id === "number" && !msg.method) {
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.error) {
        const errObj = msg.error as { message?: string };
        p.reject(new Error(errObj.message || JSON.stringify(msg.error)));
      } else {
        p.resolve(msg.result);
      }
      return;
    }

    // Permission request from agent -> auto-approve in build mode, deny destructive ops in plan mode
    if (msg.method === "session/request_permission" && msg.id !== undefined) {
      const params = (msg.params ?? {}) as {
        options?: Array<{ optionId?: string; kind?: string }>;
        toolCall?: { kind?: string };
      };
      const kind = String(params.toolCall?.kind || "");
      const isRead = kind === "read" || kind === "search";
      const allow = this.mode === "build" || isRead;
      const options = params.options || [];
      const picked = allow
        ? options.find((o) => o.kind === "allow_once") ?? options.find((o) => o.kind === "allow_always")
        : options.find((o) => o.kind === "reject_once") ?? options.find((o) => o.kind === "reject_always");
      this.writeMsg({
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          outcome: picked?.optionId
            ? { outcome: "selected", optionId: picked.optionId }
            : { outcome: "cancelled" },
        },
      });
      return;
    }

    // Streaming updates
    if (msg.method === "session/update" && this.activeCb) {
      const params = (msg.params ?? {}) as { update?: Record<string, unknown> };
      const u = params.update;
      if (!u) return;
      const kind = String(u.sessionUpdate || "");

      if (kind === "agent_message_chunk") {
        const content = u.content as { type?: string; text?: string } | undefined;
        if (content?.type === "text" && typeof content.text === "string") {
          this.activeCb.onTextDelta(content.text);
        }
      } else if (kind === "tool_call" || kind === "tool_call_update") {
        const id = String(u.toolCallId || `tc_${Date.now()}`);
        const name = String(u.title || u.kind || "tool");
        const rawSt = String(u.status || "in_progress");
        const status: ChatToolCall["status"] =
          rawSt === "completed" ? "completed" : rawSt === "failed" ? "failed" : "running";
        const args =
          u.rawInput !== undefined
            ? typeof u.rawInput === "string"
              ? u.rawInput
              : JSON.stringify(u.rawInput)
            : undefined;
        let output: string | undefined;
        if (u.rawOutput !== undefined) {
          output = typeof u.rawOutput === "string" ? u.rawOutput : JSON.stringify(u.rawOutput);
        } else if (Array.isArray(u.content)) {
          const texts = (u.content as Array<{ content?: { text?: string }; text?: string }>)
            .map((c) => c.content?.text || c.text || "")
            .filter(Boolean);
          if (texts.length > 0) output = texts.join("\n");
        }
        this.reef?.tool(id, u.kind, status);
        this.activeCb.onToolCall({ id, name, status, args, output });
      }
    }
  }

  async ensureSession(cwd: string): Promise<string> {
    if (this.sessionId) return this.sessionId;
    await this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: { name: "manta-ide", version: "0.1.0" },
    });
    const res = (await this.request("session/new", { cwd, mcpServers: [] })) as {
      sessionId?: string;
    };
    if (!res?.sessionId) throw new Error("ACP session/new returned no sessionId");
    this.sessionId = res.sessionId;
    return this.sessionId;
  }

  async prompt(cwd: string, text: string, cb: AcpStreamCallbacks): Promise<void> {
    this.reef = this.directAgy ? new AgyTurn() : undefined;
    let response: unknown;
    try {
      const sid = await this.ensureSession(cwd);
      this.activeCb = cb;
      response = await this.request("session/prompt", {
        sessionId: sid,
        prompt: [{ type: "text", text }],
      });
    } finally {
      this.activeCb = null;
      await this.reef?.finish(response);
      this.reef = undefined;
    }
  }

  cancel(): void {
    if (this.reef) this.reef.cancelled = true;
    if (this.sessionId) {
      this.writeMsg({
        jsonrpc: "2.0",
        method: "session/cancel",
        params: { sessionId: this.sessionId },
      });
    }
  }

  dispose(): void {
    this.closed = true;
    try {
      this.proc.kill("SIGTERM");
    } catch {
      // Ignore already exited.
    }
  }
}
