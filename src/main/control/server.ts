import crypto from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";

import type {
  BranchCleanup,
  CreateWorktreeParams,
  MergeResult,
  MergeStrategy,
  RepoState,
  SharedMediaItem,
} from "../../shared/types";
import { safeWritePrivateFile } from "../platform";
import type { PtyManager } from "../pty/manager";
import type { MediaStore } from "../remote/media";
import { constantTimeTokenEq, defaultControlFile, sendJson } from "./http";
import { handleMediaAndPeerRoutes } from "./routes/media";
import { handleTerminalRoutes } from "./routes/terminals";
import { handleWorktreeAndPreviewRoutes } from "./routes/worktrees";

export interface ControlServerCallbacks {
  listRepos: () => Promise<RepoState[]>;
  createWorktree: (params: CreateWorktreeParams) => Promise<string>;
  removeWorktree: (
    repoPath: string,
    worktreePath: string,
    force: boolean,
    branchMode?: BranchCleanup,
  ) => Promise<void>;
  mergeWorktree: (
    worktreePath: string,
    strategy: MergeStrategy,
    message: string | undefined,
    cleanup: boolean,
  ) => Promise<MergeResult>;
  onStateChanged: () => void;
  onPreviewOpen?: (url: string) => void;
  onMediaAdded?: (item: SharedMediaItem) => void;
}

export interface ControlEndpointInfo {
  url: string;
  token: string;
}

/**
 * Localhost-only authenticated HTTP Control API (`manta-ctl` bridge) allowing agents
 * inside Manta IDE to manage worktrees, parallel terminals, handoffs, and web previews.
 */
export class IdeControlServer {
  private readonly token: string;
  private readonly pty: PtyManager;
  private readonly cb: ControlServerCallbacks;
  private readonly controlFile: string | null;
  private readonly media?: MediaStore;
  private server: http.Server | null = null;
  private url = "";

  constructor(
    pty: PtyManager,
    callbacks: ControlServerCallbacks,
    controlFile: string | null = defaultControlFile(),
    media?: MediaStore,
  ) {
    this.token = crypto.randomBytes(24).toString("hex");
    this.pty = pty;
    this.cb = callbacks;
    this.controlFile = controlFile;
    this.media = media;
  }

  async start(): Promise<ControlEndpointInfo> {
    const server = http.createServer((req, res) => {
      void this.handleRequest(req, res);
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      throw new Error("Failed to bind IdeControlServer on localhost");
    }
    this.server = server;
    this.url = `http://127.0.0.1:${addr.port}`;

    if (this.controlFile) {
      safeWritePrivateFile(
        this.controlFile,
        JSON.stringify({ url: this.url, token: this.token, pid: process.pid }, null, 2),
      );
    }
    return { url: this.url, token: this.token };
  }

  endpoint(): ControlEndpointInfo | null {
    return this.url ? { url: this.url, token: this.token } : null;
  }

  stop(): void {
    if (this.server) {
      this.server.close();
      this.server = null;
    }
    if (this.controlFile) {
      try {
        if (fs.existsSync(this.controlFile)) {
          const parsed = JSON.parse(fs.readFileSync(this.controlFile, "utf8")) as { pid?: number };
          if (parsed.pid === process.pid) {
            fs.unlinkSync(this.controlFile);
          }
        }
      } catch {
        // Best-effort cleanup.
      }
    }
  }

  private isAuthorized(req: IncomingMessage): boolean {
    const auth = req.headers.authorization || "";
    if (!auth.startsWith("Bearer ")) return false;
    return constantTimeTokenEq(auth.slice(7).trim(), this.token);
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!this.isAuthorized(req)) {
      sendJson(res, 401, { error: "Unauthorized" });
      return;
    }

    const method = req.method || "GET";
    const parsed = new URL(req.url || "/", this.url);

    try {
      if (await handleWorktreeAndPreviewRoutes(method, parsed, req, res, this.cb)) return;
      if (await handleMediaAndPeerRoutes(method, parsed.pathname, req, res, this.pty, this.media, this.cb)) return;
      if (await handleTerminalRoutes(method, parsed, req, res, this.pty, this.cb)) return;
      sendJson(res, 404, { error: `Unknown route: ${method} ${parsed.pathname}` });
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
    }
  }
}
