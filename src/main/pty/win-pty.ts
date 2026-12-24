import { spawn, type ChildProcess } from "node:child_process";

/**
 * Zero-dependency Windows interactive terminal bridge (no node-pty / no native C++ addons).
 * Spawns Windows commands directly with UTF-8 stdio, echoes interactive input for xterm.js,
 * normalizes LF -> CRLF, and cleanly terminates process trees on close or Ctrl+C.
 */
export interface WindowsTerminalHandle {
  proc: ChildProcess;
  write: (data: string) => void;
  close: () => void;
}

export function spawnWindowsTerminal(
  cmd: string[],
  cwd: string,
  env: Record<string, string | undefined>,
  onOutput: (text: string) => void,
  onExit: (code: number | null) => void,
): WindowsTerminalHandle {
  const isShell = /powershell|pwsh|cmd/i.test(cmd[0]);
  const spawnCmd =
    isShell && /powershell|pwsh/i.test(cmd[0])
      ? [
          cmd[0],
          "-NoLogo",
          "-NoExit",
          "-Command",
          "[Console]::InputEncoding=[System.Text.Encoding]::UTF8; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
        ]
      : cmd;

  const proc = spawn(spawnCmd[0], spawnCmd.slice(1), {
    cwd,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
    shell: spawnCmd[0].toLowerCase().endsWith(".cmd") || spawnCmd[0].toLowerCase().endsWith(".bat"),
    env,
  });

  const emitNormalized = (chunk: Buffer) => {
    const text = chunk.toString("utf8").replace(/\r?\n/g, "\r\n");
    onOutput(text);
  };

  proc.stdout?.on("data", emitNormalized);
  proc.stderr?.on("data", emitNormalized);
  proc.on("exit", (code) => onExit(code));

  let lineBuf = "";

  const write = (data: string) => {
    if (!proc.stdin?.writable) return;
    if (!isShell) {
      proc.stdin.write(data.replace(/\r/g, "\n"));
      return;
    }

    // Interactive line editing + local echo for piped PowerShell/cmd on Windows.
    for (const ch of data) {
      if (ch === "\x03") {
        // Ctrl+C clears current line or interrupts foreground command.
        lineBuf = "";
        onOutput("^C\r\n");
        proc.stdin.write("\n");
      } else if (ch === "\r" || ch === "\n") {
        onOutput("\r\n");
        proc.stdin.write(`${lineBuf}\n`);
        lineBuf = "";
      } else if (ch === "\x7f" || ch === "\b") {
        if (lineBuf.length > 0) {
          lineBuf = lineBuf.slice(0, -1);
          onOutput("\b \b");
        }
      } else {
        lineBuf += ch;
        onOutput(ch);
      }
    }
  };

  const close = () => {
    if (proc.pid && proc.exitCode === null) {
      try {
        spawn("taskkill", ["/PID", String(proc.pid), "/T", "/F"], {
          stdio: "ignore",
          windowsHide: true,
        });
      } catch {
        proc.kill("SIGTERM");
      }
    }
  };

  return { proc, write, close };
}
