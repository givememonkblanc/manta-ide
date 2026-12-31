import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { type BrowserWindow, dialog, ipcMain } from "electron";

import type { ChatBackendId, ChatImageAttachment, ChatMode } from "../../shared/types";
import type { ChatManager } from "../chat/manager";

export interface ChatIpcDeps {
  getWindow: () => BrowserWindow | null;
  chatManager: ChatManager;
}

const MIME_BY_EXT: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export function registerChatIpc({ getWindow, chatManager }: ChatIpcDeps): void {
  ipcMain.handle("chat:list", (_ev, worktreePath?: string) => chatManager.list(worktreePath));
  ipcMain.handle(
    "chat:create",
    (_ev, worktreePath: string, backend?: ChatBackendId, mode?: ChatMode) =>
      chatManager.create(worktreePath, backend, mode),
  );
  ipcMain.handle("chat:set-mode", (_ev, threadId: string, mode: ChatMode) =>
    chatManager.setMode(threadId, mode),
  );
  ipcMain.handle(
    "chat:send",
    (_ev, threadId: string, text: string, images?: ChatImageAttachment[], context?:string) =>
      chatManager.send(threadId, text, images, context),
  );
  ipcMain.handle("chat:cancel", (_ev, threadId: string) => {
    chatManager.cancel(threadId);
  });
  ipcMain.handle("chat:delete", (_ev, threadId: string) => {
    chatManager.delete(threadId);
  });
  ipcMain.handle("chat:pick-image", async (): Promise<ChatImageAttachment | null> => {
    const win = getWindow();
    if (!win) return null;
    const picked = await dialog.showOpenDialog(win, {
      title: "Attach Image",
      properties: ["openFile"],
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;
    const full = picked.filePaths[0];
    const stat = fs.statSync(full);
    if (stat.size > 10 * 1024 * 1024) {
      throw new Error("Image must be 10MB or smaller.");
    }
    const ext = path.extname(full).toLowerCase();
    const mime = MIME_BY_EXT[ext] || "image/png";
    const dataUrl = `data:${mime};base64,${fs.readFileSync(full).toString("base64")}`;
    return {
      id: `att_${crypto.randomBytes(4).toString("hex")}`,
      fileName: path.basename(full),
      dataUrl,
    };
  });
}
