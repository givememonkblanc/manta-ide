import { ipcMain } from "electron";

import type { AgentPresetId } from "../../shared/types";
import type { PtyManager } from "../pty/manager";

export function registerPtyIpc(ptyManager: PtyManager): void {
  ipcMain.handle("pty:list", () => ptyManager.list());
  ipcMain.handle(
    "pty:spawn",
    (_ev, worktreePath: string, preset: AgentPresetId, cols?: number, rows?: number) =>
      ptyManager.spawn(worktreePath, preset, cols, rows),
  );
  ipcMain.handle("pty:buffer", (_ev, sessionId: string) => ptyManager.getBuffer(sessionId));
  ipcMain.on("pty:write", (_ev, sessionId: string, data: string) => {
    ptyManager.write(sessionId, data);
  });
  ipcMain.on("pty:resize", (_ev, sessionId: string, cols: number, rows: number) => {
    ptyManager.resize(sessionId, cols, rows);
  });
  ipcMain.handle("pty:rename", (_ev, sessionId: string, title: string) =>
    ptyManager.rename(sessionId, title),
  );
  ipcMain.handle("pty:restart", (_ev, sessionId: string) => ptyManager.restart(sessionId));
  ipcMain.handle("pty:close", (_ev, sessionId: string) => {
    ptyManager.close(sessionId);
  });
}
