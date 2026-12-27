import { useEffect, useState } from "react";
import { ExternalLink, Globe, RotateCw } from "lucide-react";

import { useStrings } from "../../../i18n";

interface PreviewTabProps {
  url: string;
  onUrlChange: (url: string) => void;
}

const QUICK_PORTS = [3000, 5173, 8080, 8765];

function normalizePreviewUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function PreviewTab({ url, onUrlChange }: PreviewTabProps) {
  const tr = useStrings();
  const [draft, setDraft] = useState(url);
  const [reloadKey, setReloadKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(url);
  }, [url]);

  const navigate = (raw: string) => {
    const safe = normalizePreviewUrl(raw);
    if (!safe) {
      setError(tr.previewUrlError);
      return;
    }
    setError(null);
    onUrlChange(safe);
    setDraft(safe);
    setReloadKey((k) => k + 1);
  };

  const isElectron =
    typeof navigator !== "undefined" && navigator.userAgent.toLowerCase().includes("electron");

  return (
    <div className="preview-pane">
      <form
        className="hub-bar"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(draft);
        }}
      >
        <Globe size={13} color="var(--primary-hover)" style={{ flexShrink: 0 }} />
        <input
          className="commit-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="http://localhost:3000"
        />
        <button
          type="button"
          className="icon-btn"
          title={tr.reloadPreview}
          onClick={() => setReloadKey((k) => k + 1)}
        >
          <RotateCw size={12} />
        </button>
        <a
          className="icon-btn"
          href={url}
          target="_blank"
          rel="noreferrer"
          title={tr.openInBrowser}
          style={{ textDecoration: "none" }}
        >
          <ExternalLink size={12} />
        </a>
      </form>

      <div className="preview-ports">
        {QUICK_PORTS.map((port) => {
          const portUrl = `http://localhost:${port}/`;
          const active = url.startsWith(`http://localhost:${port}`) || url.startsWith(`http://127.0.0.1:${port}`);
          return (
            <button
              key={port}
              type="button"
              className={`port-chip ${active ? "active" : ""}`}
              onClick={() => navigate(portUrl)}
            >
              :{port}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="git-toast err">
          <span>{error}</span>
          <button
            style={{ border: "none", background: "transparent", color: "inherit" }}
            onClick={() => setError(null)}
          >
            ✕
          </button>
        </div>
      )}

      <div className="preview-frame-wrap">
        {isElectron ? (
          <webview key={`${url}-${reloadKey}`} src={url} className="preview-frame" />
        ) : (
          <iframe
            key={`${url}-${reloadKey}`}
            src={url}
            title={tr.previewFrameTitle}
            className="preview-frame"
          />
        )}
      </div>
    </div>
  );
}
