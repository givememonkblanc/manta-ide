import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import http, { type IncomingMessage, type ServerResponse } from "node:http";

import type {
  AgentPresetId,
  ChatBackendId,
  ChatMode,
  HubNodeCommand,
  RemoteServerStatus,
  RepoState,
} from "../../shared/types";
import type { ChatManager } from "../chat/manager";
import { constantTimeTokenEq, readJsonBody, sendJson } from "../control/http";
import type { HubBridge } from "../hub/client";
import type { PtyManager } from "../pty/manager";
import type { MediaStore } from "./media";
import { renderMobileAppHtml } from "./mobile-ui";

export interface RemoteServerDeps {
  pty: PtyManager;
  chat?: ChatManager;
  media: MediaStore;
  hub: HubBridge;
  listRepos: () => Promise<RepoState[]>;
  onStateChanged: () => void;
}

function detectTailscaleIp(): string | null {
  try {
    const out = execFileSync("tailscale", ["ip", "-4"], {
      encoding: "utf8",
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    const ip = out.split(/\r?\n/)[0]?.trim();
    return ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip) ? ip : null;
  } catch {
    return null;
  }
}

/**
 * Opt-in Hapi-style Mobile/Web Remote Server built directly into Manta IDE.
 * Streams live agent PTYs over SSE, serves inline `display-image` media, and proxies `manta-hub` devices.
 */
export class MantaRemoteServer {
  private readonly deps: RemoteServerDeps;
  private readonly token: string;
  private server: http.Server | null = null;
  private boundPort = 0;
  private tailscaleIp: string | null = null;
  private readonly sseClients = new Set<ServerResponse>();
  private unsubPtyOut: (() => void) | null = null;
  private unsubPtyExit: (() => void) | null = null;
  private unsubMedia: (() => void) | null = null;
  private unsubChat: (() => void) | null = null;

  constructor(deps: RemoteServerDeps) {
    this.deps = deps;
    this.token = crypto.randomBytes(20).toString("hex");
  }

  status(): RemoteServerStatus {
    const running = this.server !== null;
    const localUrl = running ? `http://127.0.0.1:${this.boundPort}/?token=${this.token}` : "";
    const tailscaleUrl =
      running && this.tailscaleIp
        ? `http://${this.tailscaleIp}:${this.boundPort}/?token=${this.token}`
        : null;
    return {
      running,
      port: this.boundPort,
      localUrl,
      tailscaleUrl,
      token: this.token,
      mediaCount: this.deps.media.count(),
    };
  }

  async start(preferredPort = 7800): Promise<RemoteServerStatus> {
    if (this.server) return this.status();

    this.tailscaleIp = detectTailscaleIp();
    const server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });

    const listenOn = (port: number) =>
      new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "0.0.0.0", () => resolve());
      });

    try {
      await listenOn(preferredPort);
    } catch {
      await listenOn(0);
    }

    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Failed to bind MantaRemoteServer");
    }
    this.server = server;
    this.boundPort = addr.port;

    this.unsubPtyOut = this.deps.pty.onOutput((ev) => this.broadcast("pty", ev));
    this.unsubPtyExit = this.deps.pty.onExit(() => this.broadcast("state", { reason: "exit" }));
    this.unsubMedia = this.deps.media.onAdded((item) => this.broadcast("media", item));
    this.unsubChat = this.deps.chat?.onEvent((ev) => this.broadcast("chat", ev)) ?? null;

    return this.status();
  }

  stop(): RemoteServerStatus {
    this.unsubPtyOut?.();
    this.unsubPtyExit?.();
    this.unsubMedia?.();
    this.unsubChat?.();
    this.unsubPtyOut = null;
    this.unsubPtyExit = null;
    this.unsubMedia = null;
    this.unsubChat = null;

    for (const client of this.sseClients) {
      try {
        client.end();
      } catch {
        // Ignore already-closed client sockets.
      }
    }
    this.sseClients.clear();

    if (this.server) {
      this.server.close();
      this.server = null;
      this.boundPort = 0;
    }
    return this.status();
  }

  notifyStateChanged(): void {
    this.broadcast("state", { reason: "changed" });
  }

  private broadcast(event: string, payload: unknown): void {
    if (this.sseClients.size === 0) return;
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of Array.from(this.sseClients)) {
      if (res.writableEnded) {
        this.sseClients.delete(res);
        continue;
      }
      res.write(frame);
    }
  }

  private isAuthorized(req: IncomingMessage, parsed: URL): boolean {
    const auth = req.headers.authorization || "";
    const candidate = auth.startsWith("Bearer ")
      ? auth.slice(7).trim()
      : (parsed.searchParams.get("token") || "").trim();
    if (!candidate) return false;
    return constantTimeTokenEq(candidate, this.token);
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method || "GET";
    const parsed = new URL(req.url || "/", `http://127.0.0.1:${this.boundPort}`);
    const pathname = parsed.pathname;

    // Serve the unauthenticated mobile PWA shell (all /api/* routes require valid token).
    if (method === "GET" && (pathname === "/" || pathname === "/index.html")) {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(renderMobileAppHtml());
      return;
    }

    if (!this.isAuthorized(req, parsed)) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    try {
      if (method === "GET" && pathname === "/api/stream") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
        });
        res.write(`event: state\ndata: ${JSON.stringify({ ok: true })}\n\n`);
        this.sseClients.add(res);
        req.once("close", () => {
          this.sseClients.delete(res);
        });
        return;
      }

      if (method === "GET" && pathname === "/api/state") {
        const [repos, devices] = await Promise.all([
          this.deps.listRepos(),
          this.deps.hub.listDevices().catch(() => []),
        ]);
        sendJson(res, 200, {
          repos,
          chats: this.deps.chat ? this.deps.chat.list() : [],
          terminals: this.deps.pty.list(),
          media: this.deps.media.list(false),
          devices,
        });
        return;
      }

      if (method === "GET" && pathname === "/api/chat/threads") {
        sendJson(res, 200, { threads: this.deps.chat ? this.deps.chat.list() : [] });
        return;
      }

      if (method === "POST" && pathname === "/api/chat/threads") {
        if (!this.deps.chat) {
          sendJson(res, 503, { error: "Chat manager unavailable" });
          return;
        }
        const body = await readJsonBody(req);
        const repos = await this.deps.listRepos();
        const wt = String(body.worktreePath || repos[0]?.worktrees[0]?.path || "");
        const backend = String(body.backend || "manta-native") as ChatBackendId;
        const mode = String(body.mode || "build") as ChatMode;
        const thread = this.deps.chat.create(wt, backend, mode);
        sendJson(res, 200, { ok: true, thread });
        return;
      }

      const chatActionMatch = pathname.match(/^\/api\/chat\/threads\/([^/]+)\/(send|cancel)$/);
      if (chatActionMatch && this.deps.chat) {
        const threadId = decodeURIComponent(chatActionMatch[1]);
        const action = chatActionMatch[2];
        if (method === "POST" && action === "cancel") {
          this.deps.chat.cancel(threadId);
          sendJson(res, 200, { ok: true });
          return;
        }
        if (method === "POST" && action === "send") {
          const body = await readJsonBody(req);
          const text = String(body.text || "").trim();
          if (!text) {
            sendJson(res, 400, { error: "Empty message" });
            return;
          }
          // Fire turn asynchronously so mobile UI streams tokens immediately over SSE!
          void this.deps.chat.send(threadId, text).catch(() => {});
          sendJson(res, 200, { ok: true, threadId });
          return;
        }
      }

      if (method === "POST" && pathname === "/api/terminals/spawn") {
        const body = await readJsonBody(req);
        const worktreePath = String(body.worktreePath || "");
        const preset = String(body.preset || "manta-native") as AgentPresetId;
        const customCmd = Array.isArray(body.command) ? body.command.map(String) : undefined;
        const session = this.deps.pty.spawn(worktreePath, preset, 110, 32, customCmd);
        this.deps.onStateChanged();
        this.broadcast("state", { reason: "spawn" });
        sendJson(res, 200, { ok: true, session });
        return;
      }

      const termMatch = pathname.match(/^\/api\/terminals\/([^/]+)\/(buffer|send|close)$/);
      if (termMatch) {
        const sessionId = decodeURIComponent(termMatch[1]);
        const action = termMatch[2];
        if (method === "GET" && action === "buffer") {
          sendJson(res, 200, this.deps.pty.getBuffer(sessionId));
          return;
        }
        if (method === "POST" && action === "send") {
          const body = await readJsonBody(req);
          this.deps.pty.write(sessionId, String(body.text ?? ""));
          sendJson(res, 200, { ok: true });
          return;
        }
        if (method === "POST" && action === "close") {
          this.deps.pty.close(sessionId);
          this.deps.onStateChanged();
          this.broadcast("state", { reason: "close" });
          sendJson(res, 200, { ok: true });
          return;
        }
      }

      if (method === "GET" && pathname === "/api/media") {
        sendJson(res, 200, { media: this.deps.media.list(false) });
        return;
      }

      const mediaMatch = pathname.match(/^\/api\/media\/([^/]+)$/);
      if (method === "GET" && mediaMatch) {
        const item = this.deps.media.get(decodeURIComponent(mediaMatch[1]));
        if (!item) {
          sendJson(res, 404, { error: "Media not found" });
          return;
        }
        res.writeHead(200, {
          "Content-Type": item.meta.mimeType,
          "Content-Length": String(item.bytes.length),
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "private, max-age=300",
        });
        res.end(item.bytes);
        return;
      }

      // Proxy manta-hub devices & screens so the phone controls home PCs/Pis too!
      if (method === "GET" && pathname === "/api/devices") {
        sendJson(res, 200, await this.deps.hub.listDevices());
        return;
      }

      const devScreenMatch = pathname.match(/^\/api\/devices\/([^/]+)\/screen$/);
      if (method === "GET" && devScreenMatch) {
        const dataUrl = await this.deps.hub.getScreenDataUrl(decodeURIComponent(devScreenMatch[1]));
        if (!dataUrl) {
          sendJson(res, 404, { error: "No screenshot available" });
          return;
        }
        const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
        if (!m) {
          sendJson(res, 502, { error: "Malformed screen image" });
          return;
        }
        const bytes = Buffer.from(m[2], "base64");
        res.writeHead(200, {
          "Content-Type": m[1],
          "Content-Length": String(bytes.length),
          "X-Content-Type-Options": "nosniff",
        });
        res.end(bytes);
        return;
      }

      const devCmdMatch = pathname.match(/^\/api\/devices\/([^/]+)\/command$/);
      if (method === "POST" && devCmdMatch) {
        const cmd = (await readJsonBody(req)) as unknown as HubNodeCommand;
        sendJson(res, 200, await this.deps.hub.sendCommand(decodeURIComponent(devCmdMatch[1]), cmd));
        return;
      }

      sendJson(res, 404, { error: `Unknown route: ${method} ${pathname}` });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
  }
}
