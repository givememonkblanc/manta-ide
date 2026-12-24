import { spawn, type ChildProcess } from "node:child_process";

import type { HubChatEntry, HubConfig, HubDeviceView, HubNodeCommand } from "../../shared/types";
import { buildUserPath, resolveBinary } from "../platform";

export class HubBridge {
  private localProc: ChildProcess | null = null;
  private config: HubConfig;

  constructor(initial: HubConfig) {
    this.config = {
      url: (initial.url || "http://127.0.0.1:7700").replace(/\/+$/, ""),
      token: initial.token?.trim() || "",
    };
  }

  getConfig(): HubConfig & { localRunning: boolean } {
    return {
      ...this.config,
      localRunning: this.localProc !== null && this.localProc.exitCode === null,
    };
  }

  setConfig(next: HubConfig): HubConfig & { localRunning: boolean } {
    this.config = {
      url: (next.url || "http://127.0.0.1:7700").trim().replace(/\/+$/, ""),
      token: (next.token || "").trim(),
    };
    return this.getConfig();
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    const out: Record<string, string> = { ...extra };
    if (this.config.token) {
      out.Authorization = `Bearer ${this.config.token}`;
    }
    return out;
  }

  private async fetchJson<T>(endpoint: string, init?: RequestInit): Promise<T> {
    const res = await fetch(`${this.config.url}${endpoint}`, {
      ...init,
      headers: this.headers(init?.headers as Record<string, string> | undefined),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      throw new Error(`Hub HTTP ${res.status}: ${txt.slice(0, 180) || res.statusText}`);
    }
    return (await res.json()) as T;
  }

  async listDevices(): Promise<HubDeviceView[]> {
    return this.fetchJson<HubDeviceView[]>("/api/devices");
  }

  async getScreenDataUrl(nodeId: string): Promise<string | null> {
    const res = await fetch(
      `${this.config.url}/api/devices/${encodeURIComponent(nodeId)}/screen`,
      {
        headers: this.headers(),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`Screen fetch failed: HTTP ${res.status}`);
    }
    const mime = res.headers.get("content-type")?.split(";")[0] || "image/png";
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${mime};base64,${buf.toString("base64")}`;
  }

  async sendCommand(
    nodeId: string,
    command: HubNodeCommand,
  ): Promise<{ ok: boolean; output: string }> {
    return this.fetchJson<{ ok: boolean; output: string }>(
      `/api/devices/${encodeURIComponent(nodeId)}/command`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
      },
    );
  }

  async getChat(): Promise<HubChatEntry[]> {
    return this.fetchJson<HubChatEntry[]>("/api/chat");
  }

  async postChat(device: string | undefined, message: string): Promise<HubChatEntry> {
    return this.fetchJson<HubChatEntry>("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ device: device || null, message }),
    });
  }

  async resolveHelp(nodeId: string): Promise<void> {
    await this.fetchJson(`/api/devices/${encodeURIComponent(nodeId)}/help/resolve`, {
      method: "POST",
    });
  }

  async startLocalHub(backend: "agy" | "codex" | "auto" = "auto"): Promise<void> {
    if (this.localProc && this.localProc.exitCode === null) return;

    this.config.url = "http://127.0.0.1:7700";

    // If a Hub is already healthy on :7700, connect to it directly instead of spawning a duplicate.
    try {
      await this.listDevices();
      return;
    } catch {
      // Not running yet — spawn local manta-hub below.
    }

    const bin = resolveBinary(["manta-hub", "rustcode-hub"]);
    const args = ["--bind", "127.0.0.1:7700", "--backend", backend];
    if (this.config.token) {
      args.push("--token", this.config.token);
    }

    this.localProc = spawn(bin, args, {
      stdio: "ignore",
      windowsHide: true,
      env: {
        ...process.env,
        PATH: buildUserPath(),
      },
    });
    this.localProc.on("exit", () => {
      this.localProc = null;
    });

    this.config.url = "http://127.0.0.1:7700";

    // Wait up to 4 seconds for /api/devices to respond.
    for (let i = 0; i < 20; i++) {
      try {
        await this.listDevices();
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 200));
      }
    }
    throw new Error("Local manta-hub started but did not respond on http://127.0.0.1:7700");
  }

  stopLocalHub(): void {
    if (this.localProc && this.localProc.exitCode === null) {
      this.localProc.kill("SIGTERM");
    }
    this.localProc = null;
  }
}
