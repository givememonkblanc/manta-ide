import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw, X } from "lucide-react";

import { environmentVerdict, type EnvironmentReport } from "../../../shared/environment";

interface EnvironmentModalProps {
  onClose: () => void;
}

const isUrl = (s: string) => /^https?:\/\//.test(s);

/** Shows which tools Manta IDE found, with a copyable install hint for each one that is missing. */
export function EnvironmentModal({ onClose }: EnvironmentModalProps) {
  const [report, setReport] = useState<EnvironmentReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const load = () => {
    setError(null);
    window.ide
      .checkEnvironment()
      .then(setReport)
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };
  useEffect(load, []);

  const verdict = report ? environmentVerdict(report) : null;

  const copy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card env-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Environment check">
        <div className="env-head">
          <h3>Environment check</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={14} />
          </button>
        </div>
        {error && <div className="error-banner">{error}</div>}
        {verdict?.gitMissing && (
          <div className="error-banner">Git was not found. Manta IDE needs it to create worktrees.</div>
        )}
        {verdict && !verdict.gitMissing && verdict.noAgent && (
          <div className="error-banner">
            No agent CLI found. Install at least one below, or use the plain Terminal to run anything you like.
          </div>
        )}
        {verdict && !verdict.needsAttention && (
          <p className="modal-hint wrap">Everything you need is installed. Create a worktree and launch an agent.</p>
        )}
        <ul className="env-list">
          {report?.tools.map((t) => (
            <li key={t.id} className={t.found ? "env-row ok" : "env-row missing"}>
              <span className="env-mark" aria-hidden>
                {t.found ? <Check size={13} /> : <X size={13} />}
              </span>
              <div className="env-main">
                <strong>{t.label}</strong>
                <span className="env-detail" title={t.path ?? undefined}>
                  {t.found ? t.path : "not found"}
                </span>
              </div>
              {!t.found &&
                (isUrl(t.install) ? (
                  <a className="env-action" href={t.install} target="_blank" rel="noreferrer">
                    Get it
                  </a>
                ) : (
                  <button type="button" className="env-action" onClick={() => copy(t.id, t.install)} title={t.install}>
                    <Copy size={12} /> {copied === t.id ? "Copied" : "Copy command"}
                  </button>
                ))}
            </li>
          ))}
        </ul>
        <div className="modal-actions">
          <button type="button" className="preset-btn" onClick={load}>
            <RefreshCw size={12} /> Check again
          </button>
          <button type="button" className="preset-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
