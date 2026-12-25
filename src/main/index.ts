import path from "node:path";

import { app, type BrowserWindow, Notification } from "electron";

import type { RepoState, SharedMediaItem } from "../shared/types";
import { ChatManager } from "./chat/manager";
import { IdeControlServer } from "./control/server";
import { mergeWorktree } from "./git/merge";
import { createWorktree, listRepoWorktrees, removeWorktree } from "./git/worktrees";
import { HubBridge } from "./hub/client";
import { registerAllIpc } from "./ipc";
import { PtyManager } from "./pty/manager";
import { getConfigDir } from "./platform";
import { MediaStore } from "./remote/media";
import { MantaRemoteServer } from "./remote/server";
import { WorkspaceStore } from "./store";
import { createMainWindow } from "./window";

let mainWindow: BrowserWindow | null = null;
const store = new WorkspaceStore();
let persisted = store.load();
const mediaStore = new MediaStore();
const chatManager = new ChatManager(undefined, path.join(getConfigDir("manta-ide"), "chat.json"));
const hubBridge = new HubBridge({
  url: persisted.hubUrl || "http://127.0.0.1:7700",
  token: persisted.hubToken || "",
});

const notifyStateChanged = () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("ide:state-changed");
  }
  remoteServer.notifyStateChanged();
};

const notifyPreviewOpen = (url: string) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("ide:preview-open", url);
  }
};

const notifyMediaAdded = (item: SharedMediaItem) => {
  const full = mediaStore.get(item.id);
  const dataUrl = full
    ? `data:${item.mimeType};base64,${full.bytes.toString("base64")}`
    : undefined;
  const enriched: SharedMediaItem = dataUrl ? { ...item, dataUrl } : item;
  if (dataUrl) {
    chatManager.attachMediaToActiveThread(item, dataUrl);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("ide:media-added", enriched);
  }
};

chatManager.onEvent((ev) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("chat:event", ev);
  }
});

const ptyManager = new PtyManager(
  (ev) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("pty:data", ev);
    }
  },
  (ev) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("pty:exit", ev);
      if (!mainWindow.isFocused() && Notification.isSupported()) {
        const info = ptyManager.getSession(ev.sessionId);
        new Notification({
          title: "Manta IDE",
          body: `${info?.title ?? "Agent session"} finished (exit ${ev.exitCode ?? "?"})`,
        }).show();
      }
    }
  },
);

async function loadAllRepos(): Promise<RepoState[]> {
  const results: RepoState[] = [];
  const validPaths: string[] = [];

  for (const repoPath of persisted.repoPaths) {
    try {
      const state = await listRepoWorktrees(repoPath);
      if (!validPaths.includes(state.path)) {
        validPaths.push(state.path);
        results.push(state);
      }
    } catch {
      // Skip removed directories gracefully.
    }
  }

  if (validPaths.length !== persisted.repoPaths.length) {
    persisted = { ...persisted, repoPaths: validPaths };
    store.save(persisted);
  }
  return results;
}

const remoteServer = new MantaRemoteServer({
  pty: ptyManager,
  chat: chatManager,
  media: mediaStore,
  hub: hubBridge,
  listRepos: loadAllRepos,
  onStateChanged: () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("ide:state-changed");
    }
  },
});

const controlServer = new IdeControlServer(
  ptyManager,
  {
    listRepos: loadAllRepos,
    createWorktree,
    removeWorktree: async (repoPath, worktreePath, force, branchMode) => {
      await removeWorktree(repoPath, worktreePath, force, branchMode, () =>
        ptyManager.closeAllForWorktree(worktreePath),
      );
    },
    mergeWorktree: (worktreePath, strategy, message, cleanup) =>
      mergeWorktree(worktreePath, strategy, message, cleanup, () =>
        ptyManager.closeAllForWorktree(worktreePath),
      ),
    onStateChanged: notifyStateChanged,
    onPreviewOpen: notifyPreviewOpen,
    onMediaAdded: notifyMediaAdded,
  },
  undefined,
  mediaStore,
);

function cleanup(): void {
  remoteServer.stop();
  controlServer.stop();
  hubBridge.stopLocalHub();
  chatManager.disposeAll();
  ptyManager.disposeAll();
}

app.whenReady().then(async () => {
  try {
    const ep = await controlServer.start();
    const extraEnv = {
      MANTA_IDE_URL: ep.url,
      MANTA_IDE_TOKEN: ep.token,
      RUSTCODE_IDE_URL: ep.url,
      RUSTCODE_IDE_TOKEN: ep.token,
    };
    ptyManager.setExtraEnv(extraEnv);
    chatManager.setExtraEnv(extraEnv);
  } catch (err) {
    console.error("Failed to start IDE Control API:", err);
  }

  registerAllIpc({
    getWindow: () => mainWindow,
    store,
    getState: () => persisted,
    setState: (next) => {
      persisted = next;
    },
    loadAllRepos,
    ptyManager,
    chatManager,
    hubBridge,
    remoteServer,
    mediaStore,
    notifyStateChanged,
  });

  mainWindow = createMainWindow(() => {
    mainWindow = null;
  });

  app.on("activate", () => {
    if (!mainWindow) {
      mainWindow = createMainWindow(() => {
        mainWindow = null;
      });
    }
  });
});

app.on("before-quit", cleanup);
app.on("window-all-closed", () => {
  cleanup();
  if (process.platform !== "darwin") {
    app.quit();
  }
});
