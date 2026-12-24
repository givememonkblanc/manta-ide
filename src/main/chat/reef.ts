import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

// AGY is launched directly by the IDE. Other backends already report from the Manta CLI.
export class AgyTurn {
  private readonly start = Date.now();
  private readonly tools = new Map<string, { start: number; kind: string }>();
  private readonly spans: Record<string, unknown>[] = [];
  cancelled = false;

  tool(id: string, kind: unknown, status: string) {
    const now = Date.now();
    const safeKind =
      typeof kind === "string" &&
      [
        "read",
        "edit",
        "delete",
        "move",
        "search",
        "execute",
        "fetch",
        "think",
      ].includes(kind)
        ? kind
        : "other";
    const tool = this.tools.get(id) ?? { start: now, kind: safeKind };
    if (status === "running") {
      this.tools.set(id, tool);
      return;
    }
    this.tools.delete(id);
    this.spans.push({
      phase: "tool",
      tool: tool.kind,
      result: status === "completed" ? "ok" : "failed",
      at: now,
      ms: Math.max(0, now - tool.start),
    });
  }

  async finish(response: unknown) {
    const data =
      process.env.XDG_DATA_HOME ||
      (process.platform === "win32" ? process.env.LOCALAPPDATA : undefined) ||
      path.join(homedir(), ".local", "share");
    const dir = path.join(data, "rustcode", "reef-outbox");
    if (!path.isAbsolute(dir) || !existsSync(dir)) return;
    const trace = randomUUID();
    const reply = response as
      | { stopReason?: string; usage?: Record<string, number> }
      | undefined;
    const at = Date.now();
    const result =
      this.cancelled || reply?.stopReason === "cancelled"
        ? "cancelled"
        : reply
          ? "ok"
          : "failed";
    const usage = reply?.usage;
    const number = (value: unknown) =>
      typeof value === "number" && Number.isSafeInteger(value) && value >= 0
        ? value
        : undefined;
    this.spans.push({
      phase: "turn",
      at,
      ms: Math.max(0, at - this.start),
      result,
      input: number(usage?.inputTokens ?? usage?.input_tokens),
      output: number(usage?.outputTokens ?? usage?.output_tokens),
    });
    const tmp = path.join(dir, trace + ".tmp");
    try {
      await writeFile(
        tmp,
        JSON.stringify({ trace, backend: "ide-agy", spans: this.spans }),
        { mode: 0o600, flag: "wx" },
      );
      await rename(tmp, path.join(dir, trace + ".json"));
    } catch {
      console.warn("Reef outbox write failed");
    }
  }
}
