import { spawn } from "node:child_process";
import fs from "node:fs";

import type { CheckResult } from "../shared/check";
import { isWindows } from "./platform";

const MAX_OUTPUT = 16 * 1024;

/** Keeps the end of the output, where failures usually are. */
export function tailOutput(text: string, max = MAX_OUTPUT): string {
  return text.length <= max ? text : `… (earlier output cut)\n${text.slice(text.length - max)}`;
}

/**
 * Runs a shell command in a worktree and reports exit code, duration and the tail of its output.
 * On timeout the whole process tree is killed, not just the shell.
 */
export function runCheck(
  worktreePath: string,
  command: string,
  timeoutMs = 600_000,
): Promise<CheckResult> {
  if (!command.trim()) return Promise.reject(new Error("Empty check command"));
  if (!fs.existsSync(worktreePath)) return Promise.reject(new Error(`Worktree does not exist: ${worktreePath}`));
  const timeout = Math.min(Math.max(timeoutMs, 1000), 3_600_000);

  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = isWindows
      ? spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", command], {
          cwd: worktreePath,
          env: { ...process.env, CI: "1", NO_COLOR: "1" },
          windowsHide: true,
        })
      : spawn("/bin/sh", ["-c", command], {
          cwd: worktreePath,
          env: { ...process.env, CI: "1", NO_COLOR: "1" },
          detached: true, // own process group so the timeout can kill children too
        });
    child.stdin?.end();

    let out = "";
    const take = (chunk: Buffer) => {
      out += chunk.toString("utf8");
      if (out.length > MAX_OUTPUT * 4) out = out.slice(out.length - MAX_OUTPUT * 2);
    };
    child.stdout?.on("data", take);
    child.stderr?.on("data", take);

    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (isWindows) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
        else process.kill(-child.pid!, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, timeout);

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new Error(`Could not start the command: ${err.message}`));
    });
    // "close" (not "exit") so all output has been read.
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({
        exitCode: timedOut ? null : code,
        timedOut,
        durationMs: Date.now() - started,
        output: tailOutput(out),
      });
    });
  });
}
