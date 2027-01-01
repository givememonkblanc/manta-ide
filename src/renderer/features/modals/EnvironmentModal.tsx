import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw, X } from "lucide-react";

import { environmentVerdict, type EnvironmentReport } from "../../../shared/environment";
import { useStrings } from "../../i18n";

interface EnvironmentModalProps {
  onClose: () => void;
}

const isUrl = (s: string) => /^https?:\/\//.test(s);

/** Shows which tools Manta IDE found, with a copyable install hint for each one that is missing. */
export function EnvironmentModal({ onClose }: EnvironmentModalProps) {
  const tr = useStrings();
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
      <div className="modal-card env-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={tr.envCheck}>
        <div className="env-head">
          <h3>{tr.envCheck}</h3>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={tr.close}>
            <X size={14} />
          </button>
        </div>
        {error && <div className="error-banner">{error}</div>}
        {report?.cliError && (
          <div className="error-banner">{tr.envRepair}<br />{report.cliError}</div>
        )}
        {verdict?.gitMissing && (
          <div className="error-banner">{tr.envGitMissing}</div>
        )}
        {verdict && !verdict.gitMissing && verdict.noAgent && (
          <div className="error-banner">{tr.envNoAgent}</div>
        )}
        {verdict && !verdict.needsAttention && (
          <p className="modal-hint wrap">{tr.envAllGood}</p>
        )}
        <ul className="env-list">
          {report?.tools.map((t) => (
            <li key={t.id} className={t.found && !(t.id === "manta" && report.cliError) ? "env-row ok" : "env-row missing"}>
              <span className="env-mark" aria-hidden>
                {t.found && !(t.id === "manta" && report.cliError) ? <Check size={13} /> : <X size={13} />}
              </span>
              <div className="env-main">
                <strong>{t.label}{t.id === "manta" && report.cliVersion ? " + Pado " + report.cliVersion : ""}</strong>
                <span className="env-detail" title={t.path ?? undefined}>
                  {t.found ? t.path : tr.notFound}
                </span>
              </div>
              {!t.found &&
                (isUrl(t.install) ? (
                  <a className="env-action" href={t.install} target="_blank" rel="noreferrer">
                    {tr.getIt}
                  </a>
                ) : (
                  <button type="button" className="env-action" onClick={() => copy(t.id, t.install)} title={t.install}>
                    <Copy size={12} /> {copied === t.id ? tr.copied : tr.copyCommand}
                  </button>
                ))}
            </li>
          ))}
        </ul>
        <div className="modal-actions">
          <button type="button" className="preset-btn" onClick={load}>
            <RefreshCw size={12} /> {tr.checkAgain}
          </button>
          <button type="button" className="preset-btn" onClick={onClose}>
            {tr.done}
          </button>
        </div>
      </div>
    </div>
  );
}
