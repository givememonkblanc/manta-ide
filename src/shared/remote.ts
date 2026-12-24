export interface RemoteServerStatus {
  running: boolean;
  port: number;
  localUrl: string;
  tailscaleUrl: string | null;
  token: string;
  mediaCount: number;
}

export interface SharedMediaItem {
  id: string;
  sessionId: string | null;
  fileName: string;
  mimeType: string;
  caption: string;
  sizeBytes: number;
  createdAt: number;
  dataUrl?: string;
}
