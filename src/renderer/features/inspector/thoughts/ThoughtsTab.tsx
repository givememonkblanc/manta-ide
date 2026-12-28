import { useMemo } from "react";

import { supersededBy, type ThoughtRecord } from "../../../../shared/thoughts";
import { useStrings } from "../../../i18n";

interface ThoughtsTabProps {
  records: ThoughtRecord[];
  /** Why records cannot be used here; null when they can. */
  unavailable?: string | null;
}

/** The project's intent history: what was wanted and decided, session by session, newest first. */
export function ThoughtsTab({ records, unavailable = null }: ThoughtsTabProps) {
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

  if (records.length === 0) {
    return (
      <div className="thoughts-empty">
        <strong>{s.thoughtsEmptyTitle}</strong>
        <p>{s.thoughtsEmptyBody}</p>
      </div>
    );
  }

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
