import { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  Check,
  ChevronRight,
  CircleHelp,
  Clock3,
  FileText,
  History,
  Monitor,
  RefreshCw,
  ShieldCheck,
  Undo2,
  X,
} from "lucide-react";
import { icons, names, type Actions } from "./Board";
import {
  question,
  summary,
  locked,
  display,
  editsAllowed,
  goalOf,
  historyText,
  verdict,
  type Lane,
  type Stage,
} from "./flow";
export type Tab = Stage | "app";
export const logo = <img src="/manta-icon.png" alt="Manta" />;
type TaskProps = {
  lane: Lane;
  actions: Actions;
  menu: (s: string) => void;
  show: (tab: Tab) => void;
  review: () => void;
};
export function Goal({ value, ko }: { value: string; ko: boolean }) {
  const [expanded, change] = useState(false);
  return (
    <div className="goal">
      {expanded ? value : display(value, 145)}
      {value.length > 145 && (
        <button className="link" aria-expanded={expanded} onClick={() => change((v) => !v)}>
          {expanded ? (ko ? "접기" : "Less") : ko ? "전체 목표" : "Show full goal"}
        </button>
      )}
    </div>
  );
}
export function Task({ lane: l, actions, menu, show, review }: TaskProps) {
  const { ko, label, swap } = actions,
    n = names(ko),
    a = l.activity ?? {},
    c = l.copy;
  const t = (k: string, e: string) => (ko ? k : e);
  const history = a.history ?? [],
    last = history.at(-1);
  const passed = c && editsAllowed(c, a) && !a.problem;
  const asking = c?.flow.paused && question(last) !== undefined;
  const stopped = c?.flow.paused && !asking;
  const stage = a.stage ?? c?.flow.stage;
  const current = l.roles.find((r) => r.stage === stage);
  const changes = history.filter(
    (r, i) =>
      !r.review &&
      history.slice(0, i).some((v) => !v.review) &&
      history
        .slice(0, i)
        .filter((v) => !v.review)
        .at(-1)?.engine !== r.engine,
  );
  return (
    <>
      <div className="bubble">
        <Goal key={l.key} value={l.goal} ko={ko} />
      </div>
      {changes.length > 0 && (
        <button className="historybar" onClick={() => menu("log")}>
          <ArrowLeftRight />
          {t("담당 교체", "Handoffs")} {changes.length} · {label(changes.at(-1)!.engine)}
          <ChevronRight />
        </button>
      )}
      {history
        .slice(1)
        .filter((r) => r.request.startsWith("[Follow-up]"))
        .map((r) => (
          <div className="bubble" key={r.number}>
            {r.request
              .slice(11)
              .replace(/\nKeep the original goal\. Do not commit or push\.$/, "")
              .trim()}
          </div>
        ))}
      <div className="turn">
        {logo}
        <div className="answer">
          <h3>
            {c?.restored
              ? t("반영 전으로 복원했어요.", "Restored.")
              : c?.applied
                ? t("원본에 반영했어요.", "Applied.")
                : a.running
                  ? a.status || n.run
                  : passed
                    ? t("검증을 마쳤어요.", "Verification passed.")
                    : a.problem
                      ? t("확인이 필요해요.", "Check this task.")
                      : t("작업 기록", "Activity")}
          </h3>
          {l.roles.map((r) => {
            const I = icons[r.stage];
            return (
              <div className="row actorline" key={r.stage}>
                <button className="actor" onClick={() => show(r.stage)}>
                  <span className={"sign " + { need: "warn", run: "work", fin: "ok", wait: "" }[r.state]}>
                    <I />
                  </span>
                  <div className="sp">
                    <b>{n[r.stage]}</b>
                    <small>{display(summary(r.detail), 65)}</small>
                  </div>
                </button>
                {locked(l, r) ? (
                  <small className="locked">{label(r.engine)}</small>
                ) : (
                  <button className="owner" onClick={() => swap(l, r)}>
                    {label(r.engine)}
                    <ArrowLeftRight />
                  </button>
                )}
              </div>
            );
          })}
          {a.problem && (
            <div className="problem">
              <CircleHelp />
              {a.problem}
            </div>
          )}
          {!asking && last && !a.running && !last.review && last.reply && (
            <p className="report">{last.reply}</p>
          )}
          {last?.review && (
            <button className="hint" onClick={() => menu("log")}>
              <ShieldCheck />
              {t("검증 근거", "Evidence")} · {verdict(last)?.decision}
            </button>
          )}
          {!asking && !a.running && c && !c.applied && !c.restored && (
            <div className="buttons actionrow">
              {passed ? (
                <>
                  <button className="outline" onClick={() => menu("preview")}>
                    <Monitor />
                    {t("직접 써보기", "Try it")}
                  </button>
                  <button className="solid" onClick={() => menu("apply")}>
                    <Check />
                    {t("반영", "Apply")}
                  </button>
                </>
              ) : (
                <>
                  {stopped && current && (
                    <button className="solid" onClick={() => swap(l, current)}>
                      <ArrowLeftRight />
                      {t("AI 교체", "Change AI")}
                    </button>
                  )}
                  {stage !== "plan" && last && (
                    <button className={stopped ? "outline" : "solid"} onClick={review}>
                      <ShieldCheck />
                      {t("독립 검증", "Review")}
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {c?.applied && !c.restored && (
            <button className="outline" onClick={() => menu("restore")}>
              <Undo2 />
              {t("복원", "Restore")}
            </button>
          )}
          {a.running && (
            <div className="next">
              <ArrowRight />
              {a.files?.length
                ? display(a.files.join(" · "), 80)
                : t("변경 파일을 기다리고 있습니다.", "Waiting for file changes")}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
export function Log({ l, actions }: { l: Lane; actions: Actions }) {
  const { ko, label } = actions;
  return (
    <>
      {l.activity?.history?.map((v, i, history) => {
        const prev = history
          .slice(0, i)
          .filter((h) => !h.review)
          .at(-1);
        return (
          <details key={v.number} className="event" open={i === history.length - 1}>
            <summary>
              {v.succeeded ? <Check /> : <Clock3 />}
              <span>
                {prev && !v.review && prev.engine !== v.engine ? label(prev.engine) + " → " : ""}
                {label(v.engine)} {v.review && "· " + names(ko).verify}
              </span>
              <small>#{v.number}</small>
            </summary>
            {!v.review && <p>{goalOf(v.request)}</p>}
            <div className="report">{historyText(v)}</div>
            {verdict(v)?.check && (
              <small>
                node --test · {verdict(v)!.check.pass} pass · {verdict(v)!.check.fail} fail
              </small>
            )}
          </details>
        );
      })}
    </>
  );
}

function Preview({ lane: l, ko, interactive = false }: { lane: Lane; ko: boolean; interactive?: boolean }) {
  const [playing, play] = useState<string>();
  const [file, select] = useState(""),
    [prior, before] = useState(false);
  const [content, write] = useState(""),
    [problem, warn] = useState("");
  const [paths, found] = useState<string[]>([]),
    [refresh, reload] = useState(0);
  const [source, code] = useState(false);
  const t = (k: string, e: string) => (ko ? k : e);
  const event = l.activity?.history?.length;
  useEffect(() => {
    let gone = false;
    void window.ide
      .gitStatus(l.path)
      .then((list) => {
        if (!gone) found(list.map((f) => f.path));
      })
      .catch((e) => {
        if (!gone) warn(String(e));
      });
    return () => {
      gone = true;
    };
  }, [l.path, event, l.activity?.running, refresh]);
  const entries = l.activity?.files?.length ? l.activity.files : paths;
  const active = entries.includes(file)
    ? file
    : entries.find((p) => p.endsWith("index.html")) || entries[0];
  useEffect(() => {
    let gone = false,
      timer = 0;
    write("");
    warn("");
    if (!active) return;
    async function load() {
      try {
        const data = prior
          ? l.copy?.branch.startsWith("fanout/folder-")
            ? (await window.ide.reviewFolderFile!(l.root, l.path, active)).before
            : await window.ide.gitMergeBaseFile(l.path, l.root, active)
          : (await window.ide.readFile(l.path, active)).content;
        if (!gone) {
          write(data ?? "");
          warn(data === null ? t("새 파일입니다", "New file") : "");
        }
      } catch {
        if (!gone) warn(t("파일을 읽을 수 없거나 삭제되었습니다.", "File unavailable or deleted."));
      }
      if (!gone && l.activity?.running) timer = window.setTimeout(load, 2400);
    }
    void load();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, [l.path, l.root, active, event, prior, refresh, l.activity?.running]);
  const html = /\.html?$/i.test(active ?? "");
  const previewKey = JSON.stringify([active, prior, refresh]);
  const run = interactive || playing === previewKey;
  return (
    <div className="panel">
      <div className="top">
        <b className="sp">{l.space}</b>
        <small>{t("작업 사본", "Work copy")}</small>
        <button className="icon" aria-label={t("새로고침", "Refresh")} onClick={() => reload((r) => r + 1)}>
          <RefreshCw />
        </button>
      </div>
      {active ? (
        <>
          <div className="row filebar">
            <FileText />
            <select
              className="sp"
              aria-label={t("변경 파일", "Changed files")}
              value={active}
              onChange={(e) => select(e.target.value)}
            >
              {entries.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
            {html && !source && !problem && !run && (
              <button className="link" onClick={() => play(previewKey)}>
                {t("클릭 활성화", "Enable clicks")}
              </button>
            )}
            {html && (
              <button onClick={() => code(!source)}>
                {source ? t("화면", "View") : t("코드", "Code")}
              </button>
            )}
          </div>
          <div className="row version">
            <div className="tabs">
              {[true, false].map((b) => (
                <button key={String(b)} className={prior === b ? "on" : ""} onClick={() => before(b)}>
                  {b ? t("변경 전", "Before") : t("변경 후", "After")}
                </button>
              ))}
            </div>
          </div>
          {problem ? (
            <p className="empty">{problem}</p>
          ) : html && !source && run && content ? (
            <iframe
              key={previewKey}
              title={active}
              sandbox="allow-scripts"
              src="/manta-preview.html"
              referrerPolicy="no-referrer"
              onLoad={(e) => {
                // Only post once to our static shell. Project markup lives in a nested sandbox.
                const frame = e.currentTarget;
                if (!frame.dataset.sent) {
                  frame.dataset.sent = "1";
                  frame.contentWindow?.postMessage({ html: content }, "*");
                }
              }}
            />
          ) : html && !source ? (
            <iframe
              title={active}
              inert
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={
                "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; style-src 'unsafe-inline'; script-src 'none'; img-src data: blob:; form-action 'none'; base-uri 'none'\">" +
                content
              }
            />
          ) : (
            <pre>{content}</pre>
          )}
        </>
      ) : (
        <div className="empty">
          <small>
            {problem || t("파일이 변경되면 여기에 표시됩니다.", "File changes will appear here.")}
          </small>
        </div>
      )}
    </div>
  );
}
export function Live({
  lane: l,
  actions,
  menu,
  tab,
  setTab,
  close,
  wide = false,
}: Omit<TaskProps, "review" | "show"> & {
  tab: Tab;
  setTab: (t: Tab) => void;
  close: () => void;
  wide?: boolean;
}) {
  const { ko, label } = actions,
    n = names(ko);
  const r = l.roles.find((v) => v.stage === tab);
  if (wide) return <Preview lane={l} ko={ko} interactive />;
  return (
    <section className="livestream">
      <div className="livehead">
        <span className="dot work" />
        <b>{ko ? "라이브" : "Live"}</b>
        <small className="sp">{l.activity?.running ? n.run : l.space}</small>
        <button className="icon" aria-label={ko ? "라이브 닫기" : "Close live"} onClick={close}>
          <X />
        </button>
      </div>
      <div className="tabs liveTabs">
        {(["app", "plan", "build", "verify"] as const).map((v) => (
          <button key={v} className={tab === v ? "on" : ""} onClick={() => setTab(v)}>
            {v === "app" ? (ko ? "실행 화면" : "Output") : n[v]}
          </button>
        ))}
      </div>
      {r ? (
        <div className="agentlog">
          <h3>
            {n[r.stage]} · {label(r.engine)}
          </h3>
          <small>{n[r.state]}</small>
          <p className="report">{r.detail}</p>
          <button className="hint" onClick={() => menu("log")}>
            <History />
            {ko ? "진행 기록" : "History"}
          </button>
        </div>
      ) : (
        <Preview lane={l} ko={ko} />
      )}
    </section>
  );
}
