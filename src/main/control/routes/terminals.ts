import crypto from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import os from "node:os";
import path from "node:path";

import type { AgentPresetId, TerminalSessionInfo } from "../../../shared/types";
import { safeWritePrivateFile } from "../../platform";
import type { PtyManager } from "../../pty/manager";
import { readJsonBody, sendJson } from "../http";
import type { ControlServerCallbacks } from "../server";

/** Handles `/v1/terminals*` Control API routes. Returns true if handled. */
export async function handleTerminalRoutes(
  method: string,
  parsed: URL,
  req: IncomingMessage,
  res: ServerResponse,
  pty: PtyManager,
  cb: ControlServerCallbacks,
): Promise<boolean> {
  const pathname = parsed.pathname;

  if (method === "GET" && pathname === "/v1/terminals") {
    const terminals: TerminalSessionInfo[] = pty.list();
    sendJson(res, 200, { terminals });
    return true;
  }

  if (method === "POST" && pathname === "/v1/terminals/spawn") {
    const body = await readJsonBody(req);
    const worktreePath = String(body.worktreePath || "");
    const preset = String(body.preset || "shell") as AgentPresetId;
    const customCmd = Array.isArray(body.command) ? body.command.map(String) : undefined;
    const session = pty.spawn(worktreePath, preset, 110, 32, customCmd);
    cb.onStateChanged();
    sendJson(res, 200, { ok: true, session });
    return true;
  }

  if (method === "POST" && pathname === "/v1/terminals/handoff") {
    const body = await readJsonBody(req);
    const fromSessionId = String(body.fromSessionId || "");
    const worktreePath = String(body.worktreePath || "");
    const preset = String(body.preset || "manta-native") as AgentPresetId;
    const note = String(body.note || body.prompt || "")
      .replace(/[\r\n]+/g, " ")
      .trim();
    const tailLines = Math.max(5, Math.min(200, Number(body.tailLines || 40)));
    const customCmd = Array.isArray(body.command) ? body.command.map(String) : undefined;

    if (preset === "shell" && !customCmd) {
      sendJson(res, 400, {
        error: "Cannot hand off context into raw 'shell'; target an AI agent preset instead.",
      });
      return true;
    }

    const snap = fromSessionId ? pty.getBuffer(fromSessionId) : { buffer: "", lastSeq: 0 };
    const tail = snap.buffer
      .replace(/\x1b\[[0-9;]*[a-zA-Z]/g, "")
      .split(/\r?\n/)
      .slice(-tailLines)
      .join("\n")
      .trim();

    const handoffDir = path.join(os.tmpdir(), "manta-ide-handoffs");
    const contextFile = path.join(
      handoffDir,
      `handoff-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.txt`,
    );
    const contextBody = [
      `From session: ${fromSessionId || "(none)"}`,
      `Task note: ${note || "Continue the handed-off task."}`,
      tail ? `\n--- Recent terminal output ---\n${tail}\n` : "",
    ].join("\n");
    safeWritePrivateFile(contextFile, contextBody);

    const target = pty.spawn(worktreePath, preset, 110, 32, customCmd);
    cb.onStateChanged();

    const singleLinePrompt = customCmd
      ? note || `echo ${contextFile}`
      : `Read handoff context at ${contextFile} and continue: ${note || "proceed with the task"}`;

    let sent = false;
    const sendPrompt = () => {
      if (sent) return;
      sent = true;
      unsub();
      clearTimeout(fallbackTimer);
      pty.write(target.id, `${singleLinePrompt}\n`);
    };
    const unsub = pty.onOutput((ev) => {
      if (ev.sessionId === target.id) {
        setTimeout(sendPrompt, 120);
      }
    });
    const fallbackTimer = setTimeout(sendPrompt, 2500);

    sendJson(res, 200, {
      ok: true,
      session: target,
      contextFile,
      handedOffChars: contextBody.length,
    });
    return true;
  }

  const termMatch = pathname.match(/^\/v1\/terminals\/([^/]+)\/(read|send|close|wait)$/);
  if (!termMatch) return false;

  const sessionId = decodeURIComponent(termMatch[1]);
  const action = termMatch[2];

  if (method === "POST" && action === "wait") {
    await handleWaitRoute(sessionId, req, res, pty);
    return true;
  }

  if (method === "GET" && action === "read") {
    const tail = Math.max(1, Math.min(2000, Number(parsed.searchParams.get("tail") || "120")));
    const snap = pty.getBuffer(sessionId);
    const sliced = snap.buffer.split(/\r?\n/).slice(-tail).join("\n");
    sendJson(res, 200, { sessionId, lastSeq: snap.lastSeq, output: sliced });
    return true;
  }

  if (method === "POST" && action === "send") {
    const body = await readJsonBody(req);
    pty.write(sessionId, String(body.text ?? ""));
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (method === "POST" && action === "close") {
    pty.close(sessionId);
    cb.onStateChanged();
    sendJson(res, 200, { ok: true });
    return true;
  }

  return false;
}

async function handleWaitRoute(
  sessionId: string,
  req: IncomingMessage,
  res: ServerResponse,
  pty: PtyManager,
): Promise<void> {
  const body = await readJsonBody(req);
  const pattern = typeof body.pattern === "string" && body.pattern ? body.pattern : null;
  const timeoutMs = Math.max(500, Math.min(300_000, Number(body.timeoutMs || 30_000)));
  const regex = pattern ? new RegExp(pattern) : null;

  const info = pty.getSession(sessionId);
  if (!info) {
    sendJson(res, 404, { error: `Unknown session: ${sessionId}` });
    return;
  }

  const checkNow = () => {
    const cur = pty.getSession(sessionId);
    const buf = pty.getBuffer(sessionId).buffer;
    return {
      matched: regex ? regex.test(buf) : false,
      exited: !cur || !cur.running,
      exitCode: cur?.exitCode ?? null,
      buf,
    };
  };

  const initial = checkNow();
  if (initial.matched || initial.exited) {
    sendJson(res, 200, {
      ok: true,
      sessionId,
      matched: initial.matched,
      exited: initial.exited,
      exitCode: initial.exitCode,
      timedOut: false,
      output: initial.buf.split(/\r?\n/).slice(-80).join("\n"),
    });
    return;
  }

  const result = await new Promise<{
    matched: boolean;
    exited: boolean;
    exitCode: number | null;
    timedOut: boolean;
    output: string;
  }>((resolve) => {
    let settled = false;
    const finish = (
      matched: boolean,
      exited: boolean,
      exitCode: number | null,
      timedOut: boolean,
    ) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubOut();
      unsubExit();
      const buf = pty.getBuffer(sessionId).buffer;
      resolve({
        matched,
        exited,
        exitCode,
        timedOut,
        output: buf.split(/\r?\n/).slice(-80).join("\n"),
      });
    };

    const unsubOut = pty.onOutput((ev) => {
      if (ev.sessionId !== sessionId || !regex) return;
      if (regex.test(pty.getBuffer(sessionId).buffer)) finish(true, false, null, false);
    });
    const unsubExit = pty.onExit((ev) => {
      if (ev.sessionId !== sessionId) return;
      const buf = pty.getBuffer(sessionId).buffer;
      finish(regex ? regex.test(buf) : false, true, ev.exitCode, false);
    });
    const timer = setTimeout(() => {
      const cur = pty.getSession(sessionId);
      finish(false, !cur || !cur.running, cur?.exitCode ?? null, true);
    }, timeoutMs);
    req.once("close", () => {
      if (!res.writableEnded) {
        const cur = pty.getSession(sessionId);
        finish(false, !cur || !cur.running, cur?.exitCode ?? null, true);
      }
    });
  });

  sendJson(res, 200, { ok: true, sessionId, ...result });
}
