import { expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createEmbeddedProject, embeddedCommand, inspectEmbeddedProject } from "../src/main/extensions/platformio";
import { PtyManager } from "../src/main/pty/manager";

test("each board gets a buildable source layout and existing source is preserved", () => {
  for (const board of ["esp32dev", "nucleo_f401re"] as const) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manta-board-"));
    try {
      createEmbeddedProject(dir, board);
      expect(fs.readFileSync(path.join(dir, "platformio.ini"), "utf8")).toContain(`board = ${board}`);
      expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf8")).toContain("/.pio/");
      fs.writeFileSync(path.join(dir, "src/main.cpp"), "my firmware");
      expect(() => createEmbeddedProject(dir, board)).toThrow("empty folder");
      expect(fs.readFileSync(path.join(dir, "src/main.cpp"), "utf8")).toBe("my firmware");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test.skipIf(process.platform === "win32")("config inspection and board actions use the project cwd and separate argv", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manta pio "));
  const previous = process.env.PATH;
  try {
    createEmbeddedProject(dir, "esp32dev");
    const cli = path.join(dir, "pio");
    fs.writeFileSync(cli, `#!/bin/sh
test -f platformio.ini && test "$*" = "project config --json-output" || exit 21
echo '[["platformio",[]],["env:esp32", [["board","esp32dev"]]],["env:stm", [["board","nucleo_f401re"]]]]'
`, { mode: 0o755 });
    process.env.PATH = dir + path.delimiter + previous;
    const p = await inspectEmbeddedProject(dir);
    expect(p.environments).toEqual([{ name: "esp32", board: "esp32dev" }, { name: "stm", board: "nucleo_f401re" }]);
    expect(embeddedCommand(dir,"build","esp32","")).toEqual([cli,"run","--environment=esp32","-t","buildprog"]);
    expect(embeddedCommand(dir,"upload","stm","COM3")).toEqual([cli,"run","--environment=stm","-t","upload","--upload-port","COM3"]);
    expect(embeddedCommand(dir,"monitor","esp32","")).toEqual([cli,"device","monitor","--environment=esp32"]);
    expect(embeddedCommand(dir,"ports","","")).toEqual([cli,"device","list"]);
  } finally {
    process.env.PATH = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test.skipIf(process.platform === "win32")("failed firmware commands keep their exit status and argv on restart", async () => {
  const manager = new PtyManager(() => {}, () => {});
  try {
    const cmd = ["/bin/sh", "-c", "echo firmware-check; exit 7"];
    let session = manager.spawn(os.tmpdir(), "shell", 80, 24, cmd, "Firmware check");
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt) session = manager.restart(session.id);
      for (let i = 0; i < 150 && manager.getSession(session.id)?.running; i++) await Bun.sleep(10);
      expect(manager.getSession(session.id)?.exitCode).toBe(7);
      expect(manager.getBuffer(session.id).buffer).toContain("firmware-check");
    }
  } finally {
    manager.disposeAll();
  }
});
