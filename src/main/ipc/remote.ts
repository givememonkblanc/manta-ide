import { ipcMain } from "electron";

import type { MediaStore } from "../remote/media";
import type { MantaRemoteServer } from "../remote/server";

export interface RemoteIpcDeps {
  remoteServer: MantaRemoteServer;
  mediaStore: MediaStore;
}

export function registerRemoteIpc({ remoteServer, mediaStore }: RemoteIpcDeps): void {
  ipcMain.handle("remote:status", () => remoteServer.status());
  ipcMain.handle("remote:start", (_ev, port?: number) => remoteServer.start(port));
  ipcMain.handle("remote:stop", () => remoteServer.stop());
  ipcMain.handle("media:list", () => mediaStore.list(true));
}
