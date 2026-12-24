// Electron's native unzip helper can stop with SIGILL on older Linux CPUs.
const { spawnSync, execFileSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.dirname(require.resolve("electron/package.json"));
const install = spawnSync(process.execPath, [path.join(root, "install.js")], { stdio: "inherit" });
if (install.error) throw install.error;
if (process.platform !== "linux" || install.signal !== "SIGILL") {
  process.exit(install.status ?? 1);
}

// Accept only the exact archive pinned by the installed Electron package.
const { version } = require("electron/package.json");
const file = `electron-v${version}-linux-${process.arch}.zip`;
const expected = require("electron/checksums.json")[file];
const cache = process.env.electron_config_cache ||
  path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "electron");
for (const dir of fs.readdirSync(cache, { withFileTypes: true })) {
  if (!dir.isDirectory()) continue;
  const zip = path.join(cache, dir.name, file);
  if (!fs.existsSync(zip)) continue;
  if (createHash("sha256").update(fs.readFileSync(zip)).digest("hex") !== expected) continue;
  console.warn("Native extraction failed. Using unzip on the verified Electron archive.");
  execFileSync("unzip", ["-oq", zip, "-d", path.join(root, "dist")]);
  fs.accessSync(path.join(root, "dist", "electron"), fs.constants.X_OK);
  fs.writeFileSync(path.join(root, "path.txt"), "electron");
  process.exit(0);
}
throw new Error("No verified Electron archive found in the Linux cache.");
