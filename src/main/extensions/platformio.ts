import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { EMBEDDED_BOARDS, type EmbeddedAction, type EmbeddedBoard, type EmbeddedProject } from "../../shared/embedded";
import { buildUserPath, isWindows } from "../platform";

const execute = promisify(execFile);

function platformio(): string | undefined {
  const core = process.env.PLATFORMIO_CORE_DIR || path.join(os.homedir(), ".platformio");
  const directories = [...buildUserPath().split(path.delimiter), path.join(core, "penv", isWindows ? "Scripts" : "bin")];
  for (const dir of directories.filter(path.isAbsolute)) {
    for (const name of isWindows ? ["pio.exe", "platformio.exe"] : ["pio", "platformio"]) {
      const file = path.join(dir, name);
      try {
        fs.accessSync(file, isWindows ? fs.constants.F_OK : fs.constants.X_OK);
        if (fs.statSync(file).isFile()) return file;
      } catch { /* Try the next installation. */ }
    }
  }
}

function isEmptyProject(dir: string): boolean {
  return fs.readdirSync(dir).every((name) => name === ".git");
}

export function createEmbeddedProject(dir: string, board: EmbeddedBoard): void {
  if (!Object.hasOwn(EMBEDDED_BOARDS, board)) throw new Error("Unknown starter board.");
  if (!isEmptyProject(dir)) throw new Error("Open an empty folder to create a firmware project.");
  const src = path.join(dir, "src");
  const main = path.join(src, "main.cpp");
  fs.mkdirSync(src);
  const ignore = path.join(dir, ".gitignore");
  let wroteMain = false;
  let wroteIgnore = false;
  try {
    fs.writeFileSync(main, '#include <Arduino.h>\n\nvoid setup() {\n  Serial.begin(115200);\n}\n\nvoid loop() {\n  Serial.println("Hello from Manta");\n  delay(1000);\n}\n', { flag: "wx" });
    wroteMain = true;
    fs.writeFileSync(ignore, "/.pio/\n", { flag: "wx" });
    wroteIgnore = true;
    fs.writeFileSync(path.join(dir, "platformio.ini"), [
      `[env:${board}]`, `platform = ${EMBEDDED_BOARDS[board].platform}`, `board = ${board}`,
      "framework = arduino", "monitor_speed = 115200", "",
    ].join("\n"), { flag: "wx" });
  } catch (err) {
    if (wroteIgnore) fs.unlinkSync(ignore);
    if (wroteMain) fs.unlinkSync(main);
    try { fs.rmdirSync(src); } catch { /* Another file was added concurrently. */ }
    throw err;
  }
}

export async function inspectEmbeddedProject(dir: string): Promise<EmbeddedProject> {
  const cli = platformio();
  const configured = fs.existsSync(path.join(dir, "platformio.ini"));
  const project: EmbeddedProject = { configured, empty: !configured && isEmptyProject(dir), cliAvailable: !!cli, environments: [] };
  if (!configured || !cli) return project;
  const { stdout } = await execute(cli, ["project", "config", "--json-output"], {
    cwd: dir, timeout: 15000, maxBuffer: 4 * 1024 * 1024, windowsHide: true,
    env: { ...process.env, PLATFORMIO_SETTING_ENABLE_TELEMETRY: "no", PLATFORMIO_NO_ANSI: "true" },
  });
  const sections: [string, [string, unknown][]][] = JSON.parse(stdout);
  for (const [section, settings] of sections) {
    if (section.startsWith("env:")) {
      const board = settings.find(([key]) => key === "board")?.[1];
      project.environments.push({ name: section.slice(4), board: typeof board === "string" ? board : "" });
    }
  }
  return project;
}

export function embeddedCommand(dir: string, action: EmbeddedAction, environment: string, port: string): string[] {
  const cli = platformio();
  if (!cli) throw new Error("Install PlatformIO Core, then refresh Embedded.");
  if (action === "ports") return [cli, "device", "list"];
  if (!fs.existsSync(path.join(dir, "platformio.ini"))) throw new Error("Open a PlatformIO project first.");
  if (typeof environment !== "string" || !environment || /[\0\r\n]/.test(environment)) throw new Error("Select a valid project environment.");
  if (typeof port !== "string" || /[\0\r\n]/.test(port) || port.startsWith("-")) throw new Error("Invalid serial port.");
  const targetEnv = `--environment=${environment}`;
  switch (action) {
    case "build": return [cli, "run", targetEnv, "-t", "buildprog"];
    case "upload": return [cli, "run", targetEnv, "-t", "upload", ...(port ? ["--upload-port", port] : [])];
    case "monitor": return [cli, "device", "monitor", targetEnv, ...(port ? ["--port", port] : [])];
    default: throw new Error("Unknown embedded action.");
  }
}
