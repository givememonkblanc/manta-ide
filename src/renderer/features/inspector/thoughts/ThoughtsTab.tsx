import { useMemo } from "react";

import type { ProjectStatus, RuleProposal } from "../../../../shared/api";
import { supersededBy, type ThoughtRecord } from "../../../../shared/thoughts";
import { useStrings } from "../../../i18n";

interface ThoughtsTabProps {
  records: ThoughtRecord[];
  /** Why records cannot be used here; null when they can. */
  unavailable?: string | null;
  /** Rules, proposals waiting for the person, and other sessions on the project. */
  status?: ProjectStatus | null;
  onDecide?: (scope: "project" | "global", file: string, approve: boolean) => void;
}

/** The project's intent history: what was wanted and decided, session by session, newest first. */
export function ThoughtsTab({ records, unavailable = null, status = null, onDecide }: ThoughtsTabProps) {
  const s = useStrings();
  const reversedLater = useMemo(() => supersededBy(records), [records]);
  const newestFirst = useMemo(() => [...records].reverse(), [records]);

  if (unavailable) {
    return (
      <div className="thoughts-empty">
        <p>{s.thoughtsUnavailable(unavailable)}</p>
      </div>
    );
  }

  const pending: RuleProposal[] = [...(status?.project?.pending ?? []), ...(status?.global.pending ?? [])];
  const others = status?.sessions?.others ?? [];
  const own = status?.sessions?.own ?? null;
  const rules = [
    ...(status?.global.rules ?? []).map((r) => ({ ...r, scope: s.scopeGlobal })),
    ...(status?.project?.rules ?? []).map((r) => ({ ...r, scope: s.scopeProject })),
  ];

  const section = (label: string, items: string[], className = "") =>
    items.length > 0 && (
      <div className={`thought-section ${className}`}>
        <div className="thought-label">{label}</div>
        <ul>
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      </div>
    );

  return (
    <div className="thoughts-tab">
      {/* The one thing that needs the person: rule changes agents proposed. */}
      {pending.length > 0 && (
        <section className="status-section status-pending">
          <h4>{s.pendingTitle(pending.length)}</h4>
          {pending.map((p) => (
            <div key={`${p.scope}:${p.file}`} className="proposal-card">
              <div className="proposal-text">
                <span className="pill pill-main">{p.scope === "global" ? s.scopeGlobal : s.scopeProject}</span>{" "}
                {p.remove ? s.proposalRemove(p.remove) : (p.rule?.text ?? p.summary)}
              </div>
              {p.rule?.why && <div className="proposal-why">{s.ruleWhy}: {p.rule.why}</div>}
              <div className="proposal-why">{s.proposalReason}: {p.reason}</div>
              <div className="proposal-actions">
                <button className="preset-btn primary" onClick={() => onDecide?.(p.scope, p.file, true)}>
                  {s.approve}
                </button>
                <button className="preset-btn" onClick={() => onDecide?.(p.scope, p.file, false)}>
                  {s.reject}
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {(others.length > 0 || own) && (
        <section className="status-section">
          <h4>{s.sessionsTitle}</h4>
          {own && (
            <div className="session-row session-own">
              <strong>{s.sessionThis}</strong> — {own.intent}
              <div className="session-meta">{own.paths.join(", ") || s.sessionFiles(own.files.length)}</div>
            </div>
          )}
          {others.map((c) => (
            <div key={c.workdir} className={`session-row ${c.stale ? "session-stale" : ""}`}>
              <strong>{c.registered ? c.agent : s.sessionUnregistered}</strong>
              {c.branch && <span className="pill pill-main"> {c.branch}</span>} — {c.registered ? c.intent : s.sessionUnregisteredHint}
              <div className="session-meta" title={c.workdir}>
                {c.paths.length > 0 ? c.paths.join(", ") : c.files.slice(0, 4).join(", ")}
                {c.paths.length === 0 && c.files.length > 4 ? ` … +${c.files.length - 4}` : ""}
                {" · "}
                {c.stale ? s.sessionStale : s.sessionIdle(c.idleMinutes)}
              </div>
            </div>
          ))}
        </section>
      )}

      {rules.length > 0 && (
        <details className="status-section">
          <summary>{s.rulesTitle(rules.length)}</summary>
          <ul className="rule-list">
            {rules.map((r) => (
              <li key={`${r.scope}:${r.id}`}>
                <span className="rule-id">{r.id}</span> {r.text}
                <span className="rule-kind"> · {r.scope} · {r.kind === "guideline" ? s.ruleGuideline : s.ruleChecked}</span>
                {r.why && <div className="proposal-why">{s.ruleWhy}: {r.why}</div>}
              </li>
            ))}
          </ul>
        </details>
      )}

      <h4 className="status-heading">{s.recordsTitle}</h4>
      {records.length === 0 && (
        <div className="thoughts-empty">
          <strong>{s.thoughtsEmptyTitle}</strong>
          <p>{s.thoughtsEmptyBody}</p>
        </div>
      )}
      <p className="thoughts-intro">{s.thoughtsIntro}</p>
      <ol className="thought-timeline">
        {newestFirst.map((r) => {
          const later = reversedLater.get(r.id) ?? [];
          return (
            <li key={r.id} className="thought-card" id={`thought-${r.id}`}>
              <div className="thought-head">
                <strong>{r.title}</strong>
                <span className="thought-meta">
                  {[r.createdAt.slice(0, 16).replace("T", " "), r.engine, r.mode.toUpperCase(), r.branch]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
              {later.length > 0 && (
                <div className="thought-superseded" role="note">
                  {s.thoughtPartlyReversed}{" "}
                  {later.map((l, i) => (
                    <a key={l.id} href={`#thought-${l.id}`}>
                      {i > 0 ? ", " : ""}
                      {l.title}
                    </a>
                  ))}
                </div>
              )}
              {section(s.thoughtIntent, r.intent)}
              {section(s.thoughtDecisions, r.decisions)}
              {section(
                s.thoughtReversed,
                r.reversed.map((v) => {
                  const target = v.supersedes ? records.find((x) => x.id === v.supersedes) : undefined;
                  return target ? `${v.what} (← ${target.title})` : v.what;
                }),
                "thought-reversed",
              )}
              {section(s.thoughtResult, r.result)}
              {section(s.thoughtOpen, r.open)}
              {r.commits.length > 0 && (
                <div className="thought-commits">
                  {s.thoughtCommits}: {r.commits.map((c) => <code key={c}>{c}</code>)}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
