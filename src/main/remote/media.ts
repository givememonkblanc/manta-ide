import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import type { SharedMediaItem } from "../../shared/types";

const MAX_MEDIA_ITEMS = 50;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

const EXT_TO_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

interface StoredMedia {
  meta: SharedMediaItem;
  bytes: Buffer;
}

/**
 * Bounded in-memory media store backing Hapi-style `display-image` across Desktop IDE & Mobile Web UI.
 */
export class MediaStore {
  private readonly items: StoredMedia[] = [];
  private readonly listeners = new Set<(item: SharedMediaItem) => void>();

  onAdded(cb: (item: SharedMediaItem) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  addFile(filePath: string, caption = "", sessionId: string | null = null): SharedMediaItem {
    const resolved = path.resolve(filePath);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Image file does not exist: ${resolved}`);
    }
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) {
      throw new Error(`Not a regular file: ${resolved}`);
    }
    if (stat.size <= 0 || stat.size > MAX_IMAGE_BYTES) {
      throw new Error(`Image size out of bounds (1B..10MB): ${stat.size} bytes`);
    }
    const ext = path.extname(resolved).toLowerCase();
    const mimeType = EXT_TO_MIME[ext];
    if (!mimeType) {
      throw new Error(`Unsupported image extension '${ext}'. Allowed: png, jpg, jpeg, webp, gif, svg`);
    }

    const bytes = fs.readFileSync(resolved);
    const meta: SharedMediaItem = {
      id: `img_${crypto.randomBytes(5).toString("hex")}`,
      sessionId,
      fileName: path.basename(resolved),
      mimeType,
      caption: caption.trim().slice(0, 280),
      sizeBytes: bytes.length,
      createdAt: Date.now(),
    };

    this.items.push({ meta, bytes });
    while (this.items.length > MAX_MEDIA_ITEMS) {
      this.items.shift();
    }

    for (const l of this.listeners) l(meta);
    return { ...meta };
  }

  list(includeDataUrl = false): SharedMediaItem[] {
    return this.items.map(({ meta, bytes }) =>
      includeDataUrl
        ? { ...meta, dataUrl: `data:${meta.mimeType};base64,${bytes.toString("base64")}` }
        : { ...meta },
    );
  }

  get(id: string): { meta: SharedMediaItem; bytes: Buffer } | null {
    const found = this.items.find((x) => x.meta.id === id);
    return found ? { meta: { ...found.meta }, bytes: found.bytes } : null;
  }

  count(): number {
    return this.items.length;
  }
}
