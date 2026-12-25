import { clipboard, ipcMain } from "electron";
import { runCheck } from "../check";
import { checkEnvironment } from "../environment";
import { registerChatIpc, type ChatIpcDeps } from "./chat";
import { registerGitAndFileIpc } from "./git";
import { registerPtyIpc } from "./pty";
import { registerRepoIpc, type RepoIpcDeps } from "./repos";

export function registerAllIpc(deps: RepoIpcDeps & ChatIpcDeps): void {
  ipcMain.handle("clipboard:read", () => clipboard.readText());
  ipcMain.handle("clipboard:write", (_ev, text: string) => clipboard.writeText(text));
  ipcMain.handle("check:run", (_ev, worktreePath: string, command: string, timeoutMs?: number) =>
    runCheck(worktreePath, command, timeoutMs),
  );
  ipcMain.handle("env:check", () => checkEnvironment());
  registerRepoIpc(deps);
  registerGitAndFileIpc(deps.ptyManager);
  registerPtyIpc(deps.ptyManager);
  registerChatIpc(deps);
}
