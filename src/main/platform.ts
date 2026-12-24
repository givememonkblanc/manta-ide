import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const isWindows = process.platform === "win32";

/** Returns per-user config directory (`%APPDATA%\<app>` on Windows, `~/.config/<app>` on POSIX). */
export function getConfigDir(appName: string): string {
  if (isWindows) {
    const appData = process.env.APPDATA?.trim() || path.join(os.homedir(), "AppData", "Roaming");
    return path.join(appData, appName);
  }
  const xdg = process.env.XDG_CONFIG_HOME?.trim();
  const base = xdg && xdg.length > 0 ? xdg : path.join(os.homedir(), ".config");
  return path.join(base, appName);
}

/** Merges standard user CLI directories into PATH for both POSIX and Windows. */
export function buildUserPath(): string {
  const home = os.homedir();
  const extra = isWindows
    ? [
        ...(process.resourcesPath ? [path.join(process.resourcesPath, "bin")] : []),
        path.join(home, ".local", "bin"),
        path.join(home, ".cargo", "bin"),
        path.join(home, ".bun", "bin"),
        path.join(process.env.APPDATA || path.join(home, "AppData", "Roaming"), "npm"),
      ]
    : [
        ...(process.resourcesPath ? [path.join(process.resourcesPath, "bin")] : []),
        path.join(home, ".local", "bin"),
        path.join(home, ".cargo", "bin"),
        path.join(home, ".bun", "bin"),
        path.join(home, ".npm-global", "bin"),
      ];
  const existing = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  return [...new Set([...extra, ...existing])].join(path.delimiter);
}

/** Resolves a CLI binary across user bin folders (checking `.exe`/`.cmd` on Windows) before falling back to PATH. */
export function resolveBinary(names: string[]): string {
  const dirs = buildUserPath().split(path.delimiter).filter((dir) => path.isAbsolute(dir));
  const exts = isWindows ? [".exe", ".cmd", ".bat"] : [""];
  for (const name of names) {
    for (const dir of dirs) {
      for (const ext of exts) {
        const candidate = path.join(dir, `${name}${ext}`);
        if (!fs.existsSync(candidate)) continue;
        try {
          if (!fs.statSync(candidate).isFile()) continue;
          if (!isWindows) fs.accessSync(candidate, fs.constants.X_OK);
          return candidate;
        } catch {
          continue;
        }
      }
    }
  }
  return names[0];
}

export function formatSpawnError(cmd: string, err: Error): Error {
  if ((err as NodeJS.ErrnoException).code === "ENOENT") {
    const name = path.basename(cmd);
    return new Error(
      `CLI "${name}" was not found on PATH. Install Manta CLI (https://github.com/givememonkblanc/manta) or switch to Terminal / another installed agent.`,
    );
  }
  return err;
}

export function safeMkdirPrivate(dirPath: string): void {
  if (isWindows) {
    fs.mkdirSync(dirPath, { recursive: true });
  } else {
    fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  }
}

export function safeWritePrivateFile(filePath: string, content: string): void {
  safeMkdirPrivate(path.dirname(filePath));
  if (isWindows) {
    fs.writeFileSync(filePath, content, "utf8");
  } else {
    fs.writeFileSync(filePath, content, { encoding: "utf8", mode: 0o600 });
    fs.chmodSync(filePath, 0o600);
  }
}
