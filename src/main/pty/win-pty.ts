import type { IPty } from "node-pty";

export function spawnWindowsTerminal(
  cmd: string[],
  cwd: string,
  env: NodeJS.ProcessEnv,
  cols: number,
  rows: number,
  onOutput: (text: string) => void,
  onExit: (code: number) => void,
): IPty {
  // Load the Windows N-API prebuild only on Windows. POSIX uses the Python bridge.
  const pty: typeof import("node-pty") = require("node-pty");
  let [file, ...args] = cmd;
  let commandLine: string[] | string = args;
  if (/\.(cmd|bat)$/i.test(file)) {
    // Presets may point at an npm launcher. Keep arbitrary shell text out of cmd.exe.
    if (/["%\r\n]/.test(file) || args.some((s) => !/^[\w./:-]+$/.test(s))) {
      throw new Error("Use an executable or an interactive shell for this batch command.");
    }
    commandLine = `/d /v:off /s /c ""${file}" ${args.join(" ")}"`;
    file = process.env.ComSpec || "cmd.exe";
  }

  // The bundled DLL closes the console directly, avoiding a late AttachConsole after exit.
  const terminal = pty.spawn(file, commandLine, { cwd, env, cols, rows, useConpty: true, useConptyDll: true });
  terminal.onData(onOutput);
  terminal.onExit(({ exitCode }) => onExit(exitCode));
  return terminal;
}
