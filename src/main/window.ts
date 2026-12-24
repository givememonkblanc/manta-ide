import path from "node:path";

import { app, BrowserWindow, shell } from "electron";

export function createMainWindow(onClosed: () => void): BrowserWindow {
  const win = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 980,
    minHeight: 620,
    backgroundColor: "#08090a",
    title: "Manta IDE",
    icon: path.join(
      app.getAppPath(),
      "assets",
      process.platform === "win32" ? "manta-icon.ico" : "manta-icon.png",
    ),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(app.getAppPath(), "dist", "main", "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });

  // Security guard required whenever webviewTag is enabled: strip preload, force sandbox, allow http(s) only.
  win.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    delete webPreferences.preload;
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
    let allowed = false;
    try {
      const parsed = new URL(params.src);
      allowed = parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      allowed = false;
    }
    if (!allowed) {
      event.preventDefault();
    }
  });

  // Keep the privileged preload on the IDE document.
  win.webContents.on("will-navigate", (event) => event.preventDefault());

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://") || url.startsWith("http://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  const devUrl = process.env.MANTA_IDE_DEV_URL || process.env.RUSTCODE_IDE_DEV_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.join(app.getAppPath(), "dist", "renderer", "index.html"));
  }

  win.on("closed", onClosed);
  return win;
}
