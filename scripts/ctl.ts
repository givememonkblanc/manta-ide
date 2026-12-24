#!/usr/bin/env bun
// Local control CLI for Manta IDE. Run without arguments to list commands.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function resolveEndpoint(): { url: string; token: string } {
  const envUrl = process.env.MANTA_IDE_URL?.trim() || process.env.RUSTCODE_IDE_URL?.trim();
  const envTok = process.env.MANTA_IDE_TOKEN?.trim() || process.env.RUSTCODE_IDE_TOKEN?.trim();
  if (envUrl && envTok) {
    return { url: envUrl, token: envTok };
  }
  const cfgBase =
    process.platform === "win32"
      ? process.env.APPDATA?.trim() || path.join(os.homedir(), "AppData", "Roaming")
      : process.env.XDG_CONFIG_HOME?.trim() || path.join(os.homedir(), ".config");
  const primary = path.join(cfgBase, "manta-ide", "control.json");
  const legacy = path.join(cfgBase, "rustcode-ide", "control.json");
  const controlFile = fs.existsSync(primary) ? primary : legacy;
  if (!fs.existsSync(controlFile)) {
    console.error("Manta IDE is not running (no MANTA_IDE_URL or control.json found).");
    process.exit(1);
  }
  const parsed = JSON.parse(fs.readFileSync(controlFile, "utf8")) as {
    url?: string;
    token?: string;
  };
  if (!parsed.url || !parsed.token) {
    console.error("Invalid Manta IDE control file:", controlFile);
    process.exit(1);
  }
  return { url: parsed.url, token: parsed.token };
}

async function api(method: string, route: string, body?: unknown): Promise<unknown> {
  const { url, token } = resolveEndpoint();
  const res = await fetch(`${url}${route}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`Error HTTP ${res.status}:`, JSON.stringify(data));
    process.exit(1);
  }
  return data;
}

const [, , cmd, ...args] = process.argv;

switch (cmd) {
  case "worktrees": {
    console.log(JSON.stringify(await api("GET", "/v1/worktrees"), null, 2));
    break;
  }
  case "new-worktree": {
    const [repoPath, branchName, baseRef] = args;
    if (!repoPath || !branchName) {
      console.error("Usage: manta-ctl new-worktree <repoPath> <branchName> [baseRef]");
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        await api("POST", "/v1/worktrees", { repoPath, branchName, baseRef }),
        null,
        2,
      ),
    );
    break;
  }
  case "terminals": {
    console.log(JSON.stringify(await api("GET", "/v1/terminals"), null, 2));
    break;
  }
  case "spawn": {
    const [worktreePath, preset = "manta-agy"] = args;
    if (!worktreePath) {
      console.error("Usage: manta-ctl spawn <worktreePath> [preset]");
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        await api("POST", "/v1/terminals/spawn", { worktreePath, preset }),
        null,
        2,
      ),
    );
    break;
  }
  case "read": {
    const [sessionId, tail = "120"] = args;
    if (!sessionId) {
      console.error("Usage: manta-ctl read <sessionId> [tailLines]");
      process.exit(1);
    }
    const res = (await api(
      "GET",
      `/v1/terminals/${encodeURIComponent(sessionId)}/read?tail=${encodeURIComponent(tail)}`,
    )) as { output: string };
    console.log(res.output);
    break;
  }
  case "send": {
    const [sessionId, ...rest] = args;
    if (!sessionId || rest.length === 0) {
      console.error("Usage: manta-ctl send <sessionId> <text>");
      process.exit(1);
    }
    const text = `${rest.join(" ")}\n`;
    console.log(
      JSON.stringify(
        await api("POST", `/v1/terminals/${encodeURIComponent(sessionId)}/send`, { text }),
        null,
        2,
      ),
    );
    break;
  }
  case "close": {
    const [sessionId] = args;
    if (!sessionId) {
      console.error("Usage: manta-ctl close <sessionId>");
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        await api("POST", `/v1/terminals/${encodeURIComponent(sessionId)}/close`),
        null,
        2,
      ),
    );
    break;
  }
  case "wait": {
    const [sessionId, ...rest] = args;
    if (!sessionId) {
      console.error("Usage: manta-ctl wait <sessionId> [--match <regex>] [--timeout <secs>]");
      process.exit(1);
    }
    let pattern: string | undefined;
    let timeoutMs = 30_000;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--match" && rest[i + 1]) {
        pattern = rest[++i];
      } else if (rest[i] === "--timeout" && rest[i + 1]) {
        timeoutMs = Number(rest[++i]) * 1000;
      }
    }
    console.log(
      JSON.stringify(
        await api("POST", `/v1/terminals/${encodeURIComponent(sessionId)}/wait`, {
          pattern,
          timeoutMs,
        }),
        null,
        2,
      ),
    );
    break;
  }
  case "handoff": {
    const [fromSessionId, worktreePath, preset = "manta-agy", ...noteParts] = args;
    if (!fromSessionId || !worktreePath) {
      console.error("Usage: manta-ctl handoff <fromSessionId> <worktreePath> [preset] [note...]");
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        await api("POST", "/v1/terminals/handoff", {
          fromSessionId,
          worktreePath,
          preset,
          note: noteParts.join(" "),
        }),
        null,
        2,
      ),
    );
    break;
  }
  case "preview": {
    const [url] = args;
    if (!url) {
      console.error("Usage: manta-ctl preview <http://localhost:PORT>");
      process.exit(1);
    }
    console.log(JSON.stringify(await api("POST", "/v1/preview/open", { url }), null, 2));
    break;
  }
  case "tasks": {
    const [worktreePath] = args;
    if (!worktreePath) {
      console.error("Usage: manta-ctl tasks <worktreePath>");
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        await api("GET", `/v1/tasks?worktreePath=${encodeURIComponent(worktreePath)}`),
        null,
        2,
      ),
    );
    break;
  }
  case "search": {
    const [worktreePath, ...qParts] = args;
    const q = qParts.join(" ").trim();
    if (!worktreePath || !q) {
      console.error("Usage: manta-ctl search <worktreePath> <query>");
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        await api(
          "GET",
          `/v1/search?worktreePath=${encodeURIComponent(worktreePath)}&q=${encodeURIComponent(q)}`,
        ),
        null,
        2,
      ),
    );
    break;
  }
  case "display-image": {
    const [filePath, ...captionParts] = args;
    if (!filePath) {
      console.error("Usage: manta-ctl display-image <imagePath> [caption...]");
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        await api("POST", "/v1/media/display", {
          filePath: path.resolve(filePath),
          caption: captionParts.join(" "),
        }),
        null,
        2,
      ),
    );
    break;
  }
  case "peers": {
    console.log(JSON.stringify(await api("GET", "/v1/peers"), null, 2));
    break;
  }
  case "ping-peer": {
    const [targetId, ...msgParts] = args;
    if (!targetId || msgParts.length === 0) {
      console.error("Usage: manta-ctl ping-peer <sessionId> <message...>");
      process.exit(1);
    }
    console.log(
      JSON.stringify(
        await api("POST", `/v1/peers/${encodeURIComponent(targetId)}/ping`, {
          from: process.env.MANTA_AGENT_NAME || "agent",
          message: msgParts.join(" "),
        }),
        null,
        2,
      ),
    );
    break;
  }
  default: {
    console.log(`manta-ctl — agent control CLI for Manta IDE

Commands:
  worktrees                                List all repos & git worktrees
  new-worktree <repo> <branch> [baseRef]   Create a new child worktree
  terminals                                List all open agent & shell tabs
  spawn <worktree> [preset]                Launch agent/shell tab in worktree
  read <sessionId> [tailLines]             Read recent terminal output
  send <sessionId> <text>                  Send command/input to a terminal
  wait <sessionId> [--match re] [--timeout s]  Wait for output pattern or process exit
  handoff <fromId> <worktree> [preset] [note]  Hand off session context to a new agent
  preview <http://url>                     Open URL in Manta IDE's embedded Preview tab
  tasks <worktree>                         Discover runnable tasks (package.json/Cargo/Make)
  search <worktree> <query>                Search literal text across worktree files
  display-image <path> [caption...]        Display an image inline in Manta IDE & Mobile Remote
  peers                                    List all peer agent sessions
  ping-peer <sessionId> <message...>       Send a message to another live agent session
  close <sessionId>                        Close a terminal tab`);
  }
}
