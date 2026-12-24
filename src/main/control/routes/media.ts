import type { IncomingMessage, ServerResponse } from "node:http";

import type { PtyManager } from "../../pty/manager";
import type { MediaStore } from "../../remote/media";
import { readJsonBody, sendJson } from "../http";
import type { ControlServerCallbacks } from "../server";

/**
 * Handles Hapi-parity Control API routes:
 *   POST /v1/media/display     -> publish an inline image to Desktop IDE + Mobile Web UI
 *   GET  /v1/media             -> list shared inline media items
 *   GET  /v1/peers             -> list peer agent sessions with worktree/status
 *   POST /v1/peers/:id/ping    -> send a peer message into another live agent session
 */
export async function handleMediaAndPeerRoutes(
  method: string,
  pathname: string,
  req: IncomingMessage,
  res: ServerResponse,
  pty: PtyManager,
  media: MediaStore | undefined,
  cb: ControlServerCallbacks,
): Promise<boolean> {
  if (method === "GET" && pathname === "/v1/media") {
    sendJson(res, 200, { media: media ? media.list(false) : [] });
    return true;
  }

  if (method === "POST" && pathname === "/v1/media/display") {
    if (!media) {
      sendJson(res, 503, { error: "Media store not enabled" });
      return true;
    }
    const body = await readJsonBody(req);
    const filePath = String(body.filePath || body.path || "").trim();
    const caption = String(body.caption || "");
    const sessionId = typeof body.sessionId === "string" ? body.sessionId : null;
    if (!filePath) {
      sendJson(res, 400, { error: "Missing filePath" });
      return true;
    }
    const item = media.addFile(filePath, caption, sessionId);
    cb.onMediaAdded?.(item);
    sendJson(res, 200, { ok: true, item });
    return true;
  }

  if (method === "GET" && pathname === "/v1/peers") {
    const peers = pty.list().map((s) => ({
      id: s.id,
      title: s.title,
      preset: s.preset,
      worktreePath: s.worktreePath,
      running: s.running,
      exitCode: s.exitCode,
    }));
    sendJson(res, 200, { peers });
    return true;
  }

  const pingMatch = pathname.match(/^\/v1\/peers\/([^/]+)\/ping$/);
  if (method === "POST" && pingMatch) {
    const targetId = decodeURIComponent(pingMatch[1]);
    const target = pty.getSession(targetId);
    if (!target || !target.running) {
      sendJson(res, 404, { error: `Peer session not running: ${targetId}` });
      return true;
    }
    const body = await readJsonBody(req);
    const from = String(body.from || "peer").replace(/[\r\n]+/g, " ").trim();
    const message = String(body.message || "").replace(/[\r\n]+/g, " ").trim();
    if (!message) {
      sendJson(res, 400, { error: "Missing peer message" });
      return true;
    }
    pty.write(targetId, `[Peer Message from ${from}] ${message}\n`);
    sendJson(res, 200, { ok: true, targetId });
    return true;
  }

  return false;
}
