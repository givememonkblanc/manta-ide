import fs from "node:fs";
import path from "node:path";

import type { WorkspaceTask } from "../../shared/types";

/**
 * Discovers runnable project tasks from `manta.json`, `package.json`, `Cargo.toml`, and `Makefile`.
 */
export function discoverWorktreeTasks(worktreePath: string): WorkspaceTask[] {
  const tasks: WorkspaceTask[] = [];
  const seen = new Set<string>();
  const add = (task: WorkspaceTask) => {
    const key = `${task.source}:${task.name}`;
    if (!seen.has(key)) {
      seen.add(key);
      tasks.push(task);
    }
  };

  // 1. manta.json custom tasks
  const mantaPath = path.join(worktreePath, "manta.json");
  if (fs.existsSync(mantaPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(mantaPath, "utf8")) as {
        tasks?: Array<{ name?: unknown; command?: unknown }>;
      };
      if (Array.isArray(parsed.tasks)) {
        for (const t of parsed.tasks) {
          if (typeof t.name === "string" && typeof t.command === "string" && t.name && t.command) {
            add({ name: t.name.trim(), command: t.command.trim(), source: "manta" });
          }
        }
      }
    } catch {
      // Ignore malformed manta.json.
    }
  }

  // 2. package.json scripts
  const pkgPath = path.join(worktreePath, "package.json");
  if (fs.existsSync(pkgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as {
        scripts?: Record<string, unknown>;
      };
      const runner = fs.existsSync(path.join(worktreePath, "bun.lock")) ? "bun run" : "npm run";
      if (parsed.scripts && typeof parsed.scripts === "object") {
        for (const [name, script] of Object.entries(parsed.scripts)) {
          if (typeof script === "string" && script.trim()) {
            add({ name, command: `${runner} ${name}`, source: "package.json" });
          }
        }
      }
    } catch {
      // Ignore malformed package.json.
    }
  }

  // 3. Cargo.toml standard Rust tasks
  if (fs.existsSync(path.join(worktreePath, "Cargo.toml"))) {
    add({ name: "cargo test", command: "cargo test --workspace", source: "cargo" });
    add({ name: "cargo clippy", command: "cargo clippy --workspace --all-targets", source: "cargo" });
    add({ name: "cargo build", command: "cargo build --workspace", source: "cargo" });
  }

  // 4. Makefile top-level phony/named targets
  const makePath = path.join(worktreePath, "Makefile");
  if (fs.existsSync(makePath)) {
    try {
      const content = fs.readFileSync(makePath, "utf8");
      for (const line of content.split("\n")) {
        const m = line.match(/^([a-zA-Z0-9][a-zA-Z0-9._-]*):(?:\s|$)/);
        if (m && m[1] !== "PHONY" && !m[1].startsWith(".")) {
          add({ name: `make ${m[1]}`, command: `make ${m[1]}`, source: "Makefile" });
        }
      }
    } catch {
      // Ignore unreadable Makefile.
    }
  }

  return tasks.slice(0, 30);
}
