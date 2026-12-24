import { ipcMain } from "electron";

import type { HubConfig, HubNodeCommand } from "../../shared/types";
import type { HubBridge } from "../hub/client";
import type { PersistedState, WorkspaceStore } from "../store";

export interface HubIpcDeps {
  hubBridge: HubBridge;
  store: WorkspaceStore;
  getState: () => PersistedState;
  setState: (next: PersistedState) => void;
}

export function registerHubIpc({ hubBridge, store, getState, setState }: HubIpcDeps): void {
  ipcMain.handle("hub:get-config", () => hubBridge.getConfig());
  ipcMain.handle("hub:set-config", (_ev, cfg: HubConfig) => {
    const updated = hubBridge.setConfig(cfg);
    const next = { ...getState(), hubUrl: updated.url, hubToken: updated.token };
    setState(next);
    store.save(next);
    return updated;
  });
  ipcMain.handle("hub:start-local", async (_ev, backend?: "agy" | "codex" | "auto") => {
    await hubBridge.startLocalHub(backend ?? "auto");
    const updated = hubBridge.getConfig();
    const next = { ...getState(), hubUrl: updated.url, hubToken: updated.token };
    setState(next);
    store.save(next);
    return updated;
  });
  ipcMain.handle("hub:stop-local", () => {
    hubBridge.stopLocalHub();
    return hubBridge.getConfig();
  });
  ipcMain.handle("hub:devices", () => hubBridge.listDevices());
  ipcMain.handle("hub:screen", (_ev, nodeId: string) => hubBridge.getScreenDataUrl(nodeId));
  ipcMain.handle("hub:command", (_ev, nodeId: string, cmd: HubNodeCommand) =>
    hubBridge.sendCommand(nodeId, cmd),
  );
  ipcMain.handle("hub:chat-list", () => hubBridge.getChat());
  ipcMain.handle("hub:chat-post", (_ev, device: string | undefined, message: string) =>
    hubBridge.postChat(device, message),
  );
  ipcMain.handle("hub:resolve-help", (_ev, nodeId: string) => hubBridge.resolveHelp(nodeId));
}
