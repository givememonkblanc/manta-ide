import { clipboard, ipcMain } from "electron";
import { createEmbeddedProject, inspectEmbeddedProject, embeddedCommand } from "../extensions/platformio";
import type { EmbeddedAction, EmbeddedBoard } from "../../shared/embedded";
import { runCheck } from "../check";
import { checkEnvironment } from "../environment";
import { registerChatIpc, type ChatIpcDeps } from "./chat";
import { registerGitAndFileIpc } from "./git";
import { registerHubIpc, type HubIpcDeps } from "./hub";
import { registerPtyIpc } from "./pty";
import { registerRemoteIpc, type RemoteIpcDeps } from "./remote";
import { registerRepoIpc, type RepoIpcDeps } from "./repos";

export function registerAllIpc(deps: RepoIpcDeps & HubIpcDeps & RemoteIpcDeps & ChatIpcDeps): void {
  ipcMain.handle("clipboard:read", () => clipboard.readText());
  ipcMain.handle("clipboard:write", (_ev, text: string) => clipboard.writeText(text));
  ipcMain.handle("embedded:inspect", (_ev, dir: string) => inspectEmbeddedProject(dir));
  ipcMain.handle("embedded:create", (_ev, dir: string, board: EmbeddedBoard) => createEmbeddedProject(dir, board));
  ipcMain.handle("embedded:run", (_ev, dir: string, action: EmbeddedAction, environment: string, port: string) =>
    deps.ptyManager.spawn(dir, "shell", 110, 32, embeddedCommand(dir, action, environment, port), `PlatformIO ${action}${action === "ports" ? "" : " · " + environment}`),
  );
  ipcMain.handle("check:run", (_ev, worktreePath: string, command: string, timeoutMs?: number) =>
    runCheck(worktreePath, command, timeoutMs),
  );
  ipcMain.handle("env:check", () => checkEnvironment());
  registerRepoIpc(deps);
  registerGitAndFileIpc(deps.ptyManager);
  registerPtyIpc(deps.ptyManager);
  registerHubIpc(deps);
  registerRemoteIpc(deps);
  registerChatIpc(deps);
}
