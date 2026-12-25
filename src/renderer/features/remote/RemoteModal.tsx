import { useEffect, useState } from "react";
import { Check, Copy, Image as ImageIcon, Play, Smartphone, Square } from "lucide-react";

import type { RemoteServerStatus, SharedMediaItem } from "../../../shared/types";

interface RemoteModalProps {
  status: RemoteServerStatus;
  media: SharedMediaItem[];
  onStatusChange: (next: RemoteServerStatus) => void;
  onRefreshMedia: () => void;
  onClose: () => void;
}

export function RemoteModal({
  status,
  media,
  onStatusChange,
  onRefreshMedia,
  onClose,
}: RemoteModalProps) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<SharedMediaItem | null>(null);

  useEffect(() => {
    onRefreshMedia();
  }, [onRefreshMedia]);

  const primaryUrl = status.tailscaleUrl || status.localUrl;

  const toggleServer = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = status.running
        ? await window.ide.remoteStop()
        : await window.ide.remoteStart(7800);
      onStatusChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const copyUrl = async () => {
    if (!primaryUrl) return;
    try {
      await window.ide.writeClipboardText(primaryUrl);
    } catch {
      setError("Could not copy the connection URL.");
      return;
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ width: 540, maxWidth: "92vw" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <h3 style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <Smartphone size={16} color="var(--primary-hover)" />
            <span>Manta Remote (Hapi Mobile Mode)</span>
          </h3>
          <button
            className={`preset-btn ${status.running ? "" : "primary"}`}
            disabled={busy}
            onClick={() => void toggleServer()}
          >
            {status.running ? <Square size={11} /> : <Play size={11} />}
            <span>{status.running ? "Stop Server" : "Start Mobile Remote"}</span>
          </button>
        </div>

        <p style={{ margin: 0, fontSize: 12.5, color: "var(--ink-subtle)", lineHeight: 1.5 }}>
          Control all running Manta IDE agents, view inline screenshots (
          <code>manta-ctl display-image</code>), and access remote devices right from your phone
          over Tailscale.
        </p>

        {error && <div className="error-banner">{error}</div>}

        {status.running ? (
          <div className="remote-url-box">
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11.5 }}>
              <span className="status-dot live" />
              <strong style={{ color: "var(--ink)" }}>
                {status.tailscaleUrl ? "Tailscale Mobile URL (open on phone)" : "Local Web URL"}
              </strong>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input className="commit-input" readOnly value={primaryUrl} />
              <button className="preset-btn" onClick={copyUrl}>
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
            <div style={{ fontSize: 11, color: "var(--ink-tertiary)", fontFamily: "var(--font-mono)" }}>
              Listening on 0.0.0.0:{status.port} · Bearer token protected · SSE live stream
            </div>
          </div>
        ) : (
          <div className="modal-hint">
            Server is offline (opt-in). Click &ldquo;Start Mobile Remote&rdquo; to open phone access
            on port 7800.
          </div>
        )}

        <div className="field">
          <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <ImageIcon size={12} />
            <span>Inline Agent Media ({media.length})</span>
          </label>
          {media.length === 0 ? (
            <div className="modal-hint">
              No inline images yet — agents can run: manta-ctl display-image &lt;path&gt;
              &quot;caption&quot;
            </div>
          ) : (
            <div className="media-grid">
              {media
                .slice()
                .reverse()
                .map((m) => (
                  <button
                    key={m.id}
                    className="media-thumb"
                    onClick={() => setLightbox(m)}
                    title={m.caption || m.fileName}
                  >
                    {m.dataUrl && <img src={m.dataUrl} alt={m.fileName} />}
                    <span>{m.caption || m.fileName}</span>
                  </button>
                ))}
            </div>
          )}
        </div>

        <div className="modal-actions">
          <button type="button" className="preset-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {lightbox && lightbox.dataUrl && (
        <div className="modal-backdrop" onClick={() => setLightbox(null)}>
          <div className="modal-card" style={{ width: "min(920px, 92vw)" }} onClick={(e) => e.stopPropagation()}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h3>{lightbox.caption || lightbox.fileName}</h3>
              <button className="preset-btn" onClick={() => setLightbox(null)}>
                Close
              </button>
            </div>
            <img
              src={lightbox.dataUrl}
              alt={lightbox.fileName}
              style={{ width: "100%", maxHeight: "75vh", objectFit: "contain", borderRadius: 8 }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
