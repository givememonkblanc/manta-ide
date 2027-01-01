import { CheckCircle2, CircleDashed, HelpCircle, Loader2, Plus, Unplug } from "lucide-react";
import { useEffect, useMemo, useState, type ReactElement } from "react";

import {
  orderProblem,
  projectLabel,
  type PadoApproval,
  type PadoHome,
  type PadoNewOrder,
  type PadoOrder,
  type PadoOrders,
} from "../../../shared/pado";
import type { UiLang } from "../../i18n";
import { SessionTerminal } from "./SessionTerminal";
import { ago, portalStrings, type PortalStrings } from "./strings";

export type PortalPage = "home" | "orders" | "approvals" | "seats";

const pado = <T,>(path: string, query?: Record<string, string>, body?: unknown) =>
  window.ide.pado!<T>(path, query, body);

/** Asks again every `ms` while mounted; keeps the last answer when a round fails. */
function usePado<T>(path: string, ms: number) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    const ask = () =>
      pado<T>(path)
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch((e: unknown) => {
          if (alive) setError(e instanceof Error ? e.message : String(e));
        });
    void ask();
    const timer = window.setInterval(() => void ask(), ms);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [path, ms, tick]);
  return { data, error, refresh: () => setTick((n) => n + 1) };
}

/** How many things wait for the person: requests to decide and sessions stopped at a question. */
export function usePadoBadge(enabled: boolean, canDispatch: boolean): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const ask = () =>
      pado<PadoHome>("/api/home")
        .then((h) => {
          if (alive) setN(h.desk.filter((d) => d.kind !== "drift").length);
        })
        .catch(() => {});
    void ask();
    // The IDE is also the dispatcher: waiting orders get a session when a seat is free.
    const dispatch = () => void pado("/api/dispatch", undefined, {}).catch(() => {});
    const a = window.setInterval(() => void ask(), 15000);
    const b = canDispatch ? window.setInterval(dispatch, 20000) : undefined;
    return () => {
      alive = false;
      window.clearInterval(a);
      window.clearInterval(b);
    };
  }, [enabled, canDispatch]);
  return n;
}

const STATE_ICON = {
  running: <Loader2 size={13} className="portal-spin" />,
  needs_you: <HelpCircle size={13} />,
  waiting: <CircleDashed size={13} />,
  no_session: <Unplug size={13} />,
  done: <CheckCircle2 size={13} />,
} as Record<string, ReactElement>;

function stateLabel(s: PortalStrings, state: string): string {
  return (
    { running: s.running, needs_you: s.needsYou, waiting: s.waiting, no_session: s.noSession, done: s.done } as Record<string, string>
  )[state] ?? state;
}

export interface PadoHello {
  version: string;
  host: string;
  /** Whether this computer can hold sessions; without it an order would wait forever. */
  sessions: boolean;
  span: number;
}

/** null until pado answers; `false` when there is no pado (or one too old) on this computer. */
export function usePadoHello(): PadoHello | false | null {
  const [hello, setHello] = useState<PadoHello | false | null>(null);
  useEffect(() => {
    if (typeof window.ide.pado !== "function") {
      setHello(false);
      return;
    }
    let alive = true;
    void pado<PadoHello>("/api/hello")
      .then((h) => alive && setHello(h))
      .catch(() => alive && setHello(false));
    return () => {
      alive = false;
    };
  }, []);
  return hello;
}

interface PortalProps {
  page: PortalPage;
  lang: UiLang;
  /** Orders can be given here (this computer holds sessions). */
  canOrder: boolean;
  /** Changes when something outside asks for the order form. */
  orderSignal: number;
  onPage: (page: PortalPage) => void;
}

export function Portal({ page, lang, canOrder, orderSignal, onPage }: PortalProps) {
  const s = portalStrings(lang);
  const [formOpen, setFormOpen] = useState(false);
  useEffect(() => {
    if (orderSignal > 0 && canOrder) setFormOpen(true);
  }, [orderSignal]);
  const [picked, setPicked] = useState<string | null>(null);
  const home = usePado<PadoHome>("/api/home", 8000);

  const openForm = () => setFormOpen(true);

  return (
    <main className="portal">
      <header className="portal-head">
        <h1>{{ home: s.home, orders: s.orders, approvals: s.approvals, seats: s.seats }[page]}</h1>
        {home.data && <span className="portal-host">{home.data.host}</span>}
        <span className="portal-grow" />
        {canOrder ? (
          <button className="preset-btn primary" onClick={openForm}>
            <Plus size={14} /> {s.newOrder}
          </button>
        ) : (
          <span className="order-first">{s.noSeats}</span>
        )}
      </header>

      {home.error && !home.data && (
        <div className="portal-body">
          <div className="error-banner">
            {s.noPado} {home.error}
          </div>
          <button className="preset-btn" onClick={home.refresh}>
            {s.retry}
          </button>
        </div>
      )}

      {page === "home" && home.data && (
        <HomePage s={s} lang={lang} home={home.data} onPage={onPage} onPick={(id) => { setPicked(id); onPage("orders"); }} />
      )}
      {page === "orders" && <OrdersPage s={s} lang={lang} picked={picked} onPick={setPicked} onNew={canOrder ? openForm : null} />}
      {page === "approvals" && <ApprovalsPage s={s} lang={lang} />}
      {page === "seats" && home.data && <SeatsPage s={s} home={home.data} />}

      {formOpen && home.data && (
        <OrderForm
          s={s}
          projects={home.data.projects}
          onClose={() => setFormOpen(false)}
          onSent={(id) => {
            setFormOpen(false);
            setPicked(id);
            onPage("orders");
            home.refresh();
          }}
        />
      )}
    </main>
  );
}

export function HomePage({
  s,
  lang,
  home,
  onPage,
  onPick,
}: {
  s: PortalStrings;
  lang: UiLang;
  home: PadoHome;
  onPage: (p: PortalPage) => void;
  onPick: (taskId: string) => void;
}) {
  const requests = home.desk.filter((d) => d.kind === "request").length;
  // What needs an answer comes first and alone; untidiness is real but can wait, and the same
  // remark about many projects is said once.
  const mine = home.desk.filter((d) => d.kind !== "drift");
  const untidy = useMemo(() => {
    const m = new Map<string, { title: string; detail: string; projects: string[] }>();
    for (const d of home.desk.filter((x) => x.kind === "drift")) {
      const e = m.get(d.title) ?? { title: d.title, detail: d.detail, projects: [] };
      const name = projectLabel(d.project);
      if (!e.projects.includes(name)) e.projects.push(name);
      m.set(d.title, e);
    }
    return [...m.values()];
  }, [home.desk]);
  const used = home.disk && home.disk.total_gb > 0 ? 1 - home.disk.free_gb / home.disk.total_gb : 0;
  return (
    <div className="portal-body">
      <div className="portal-tiles">
        <button className="portal-tile" onClick={() => onPage("orders")}>
          <span className="portal-tile-n">{home.orders.running}</span>
          <span className="portal-tile-l">{s.running}</span>
        </button>
        <button className="portal-tile" onClick={() => onPage("orders")}>
          <span className="portal-tile-n">{home.orders.waiting}</span>
          <span className="portal-tile-l">{s.waiting}</span>
        </button>
        <button className={`portal-tile ${requests > 0 ? "attn" : ""}`} onClick={() => onPage("approvals")}>
          <span className="portal-tile-n">{requests}</span>
          <span className="portal-tile-l">{s.toDecide}</span>
        </button>
        <div className="portal-tile">
          <span className="portal-tile-n">{home.accepted_today}</span>
          <span className="portal-tile-l">{s.acceptedToday}</span>
        </div>
        {home.disk && <div className={`portal-tile ${used > 0.85 ? "attn" : ""}`}>
          <span className="portal-tile-n">
            {home.disk.free_gb}
            <small> GB</small>
          </span>
          <span className="portal-tile-l">{s.diskFree}</span>
        </div>}
      </div>

      <div className="portal-cols">
        <section className="portal-card">
          <h2>{s.desk}</h2>
          {mine.length === 0 && <p className="portal-empty">{s.deskEmpty}</p>}
          {mine.map((d) => (
            <button
              key={`${d.kind}:${d.id ?? d.session ?? d.project}:${d.title}`}
              className="portal-row"
              onClick={() => {
                if (d.kind === "request") onPage("approvals");
                else if (d.kind === "session" && d.session) onPick(d.session);
              }}
            >
              <span className={`portal-kind kind-${d.kind}`}>
                {{ request: s.toDecide, session: s.needsYou, rule: s.ruleProposal, hold: s.onHold }[d.kind] ?? d.kind}
              </span>
              <span className="portal-row-main">
                <span className="portal-row-title">{d.title}</span>
                <span className="portal-row-sub">
                  {[projectLabel(d.project), d.who, d.time ? ago(d.time, lang) : ""]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </button>
          ))}
        </section>

        <section className="portal-card">
          <h2>{s.recent}</h2>
          {home.recent.length === 0 && <p className="portal-empty">{s.recentEmpty}</p>}
          {home.recent.map((r) => (
            <div key={`${r.task}:${r.time}`} className="portal-row static">
              <CheckCircle2 size={14} color="var(--success)" />
              <span className="portal-row-main">
                <span className="portal-row-title">{r.what}</span>
                <span className="portal-row-sub">
                  {projectLabel(r.project)} · {s.commits(r.commits)} · {ago(r.time, lang)}
                </span>
              </span>
            </div>
          ))}
        </section>
      </div>

      {untidy.length > 0 && (
        <section className="portal-card">
          <h2>
            {s.untidy} <small>{untidy.length}</small>
          </h2>
          {untidy.map((u) => (
            <div key={u.title} className="portal-row static">
              <span className="portal-kind kind-drift">{u.projects.length > 1 ? u.projects.length : u.projects[0]}</span>
              <span className="portal-row-main">
                <span className="portal-row-title">{u.title}</span>
                <span className="portal-row-sub">
                  {u.projects.length > 1 ? u.projects.join(", ") : u.detail}
                </span>
              </span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function OrdersPage({
  s,
  lang,
  picked,
  onPick,
  onNew,
}: {
  s: PortalStrings;
  lang: UiLang;
  picked: string | null;
  onPick: (id: string | null) => void;
  onNew: (() => void) | null;
}) {
  const { data, error, refresh } = usePado<PadoOrders>("/api/orders", 3000);
  const orders = data?.orders ?? [];
  const current = orders.find((o) => o.task.id === picked || (o.session !== null && o.session === picked)) ?? null;
  useEffect(() => {
    if (!current && orders.length > 0) onPick(orders[0].task.id);
  }, [current, orders.length]);

  if (error && !data) return <div className="portal-body"><div className="error-banner">{error}</div></div>;
  if (!data) return <div className="portal-body" />;

  const full = data.open >= data.span;
  return (
    <div className="portal-split">
      <aside className="portal-list">
        <div className={`portal-span ${full ? "full" : ""}`} title={full ? s.spanFull : undefined}>
          <span>{s.spanLine(data.open, data.span)}</span>
          <span className="portal-span-bar">
            {Array.from({ length: data.span }, (_, i) => (
              <i key={i} className={i < data.open ? "on" : ""} />
            ))}
          </span>
        </div>
        {orders.length === 0 && (
          <div className="portal-empty pad">
            <p>{s.ordersEmpty}</p>
            {onNew && (
              <button className="preset-btn primary" onClick={onNew}>
                <Plus size={14} /> {s.newOrder}
              </button>
            )}
          </div>
        )}
        {orders.map((o) => (
          <button
            key={o.task.id}
            className={`portal-order ${o === current ? "active" : ""}`}
            onClick={() => onPick(o.task.id)}
          >
            <span className={`portal-state state-${o.state}`}>
              {STATE_ICON[o.state]} {stateLabel(s, o.state)}
            </span>
            <span className="portal-row-title">{o.task.title}</span>
            <span className="portal-row-sub">
              {projectLabel(o.project)}
              {o.task.engine && ` · ${o.task.engine}`} · {ago(o.task.updated, lang)}
            </span>
          </button>
        ))}
      </aside>
      <section className="portal-detail">
        {current ? <OrderDetail s={s} order={current} onChanged={refresh} /> : <p className="portal-empty pad">{s.pickOrder}</p>}
      </section>
    </div>
  );
}

function OrderDetail({ s, order, onChanged }: { s: PortalStrings; order: PadoOrder; onChanged: () => void }) {
  const t = order.task;
  const [busy, setBusy] = useState(false);
  const stop = () => {
    if (!order.session || !window.confirm(s.stopConfirm)) return;
    setBusy(true);
    void pado("/api/session/stop", undefined, { name: order.session })
      .catch(() => {})
      .finally(() => {
        setBusy(false);
        onChanged();
      });
  };
  return (
    <div className="portal-order-detail">
      <div className="portal-order-head">
        <div>
          <h2>{t.title}</h2>
          <span className="portal-row-sub">
            {projectLabel(order.project)} · {t.id}
            {t.engine && ` · ${t.engine}`}
            {t.mode && ` · ${{ plan: s.modePlan, build: s.modeBuild, yolo: s.modeYolo }[t.mode] ?? t.mode}`}
          </span>
        </div>
        <span className={`portal-state state-${order.state}`}>
          {STATE_ICON[order.state]} {stateLabel(s, order.state)}
        </span>
        {order.session && (
          <button className="preset-btn" disabled={busy} onClick={stop}>
            {s.stop}
          </button>
        )}
      </div>
      <dl className="portal-facts">
        <dt>{s.intent}</dt>
        <dd>{t.intent || "—"}</dd>
        <dt>{s.doneWhen}</dt>
        <dd>{t.done_when || "—"}</dd>
        {t.area.length > 0 && (
          <>
            <dt>{s.area}</dt>
            <dd className="mono">{t.area.join(", ")}</dd>
          </>
        )}
        {t.limits.length > 0 && (
          <>
            <dt>{s.limits}</dt>
            <dd>{t.limits.join(" · ")}</dd>
          </>
        )}
        {(t.owner || t.due) && (
          <>
            <dt>{s.owner}</dt>
            <dd>
              {t.owner || "—"}
              {t.due && ` · ${s.due} ${t.due}`}
            </dd>
          </>
        )}
      </dl>
      {order.session ? (
        <>
          <h3>{s.liveScreen}</h3>
          <SessionTerminal key={order.session} name={order.session} cwd={t.workdir} />
        </>
      ) : order.screen ? (
        <>
          <h3>{s.lastScreen}</h3>
          <pre className="portal-screen">{order.screen}</pre>
        </>
      ) : (
        <p className="portal-empty pad">{order.state === "waiting" ? s.waitingSeat : s.noSession}</p>
      )}
    </div>
  );
}

function OrderForm({
  s,
  projects,
  onClose,
  onSent,
}: {
  s: PortalStrings;
  projects: PadoHome["projects"];
  onClose: () => void;
  onSent: (taskId: string) => void;
}) {
  const sorted = useMemo(
    () => [...projects].sort((a, b) => projectLabel(a.key).localeCompare(projectLabel(b.key))),
    [projects],
  );
  const [o, setO] = useState<PadoNewOrder>({
    project: "",
    title: "",
    intent: "",
    done_when: "",
    area: [],
    limits: [],
    engine: "claude",
    mode: "build",
    owner: "",
    due: "",
  });
  const [area, setArea] = useState("");
  const [limits, setLimits] = useState("");
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof PadoNewOrder>(k: K, v: PadoNewOrder[K]) => setO((p) => ({ ...p, [k]: v }));
  const problem = orderProblem(o);

  const send = () => {
    setTried(true);
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    const split = (v: string) => v.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
    void pado<{ id: string }>("/api/order", undefined, { ...o, area: split(area), limits: split(limits) })
      .then((t) => onSent(t.id))
      .catch((e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
        setBusy(false);
      });
  };

  const bad = (k: "project" | "title" | "intent" | "done_when") => (tried && problem === k ? "bad" : "");

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="portal-form" role="dialog" aria-label={s.newOrder}>
        <h2>{s.newOrder}</h2>
        <p className="portal-form-help">{s.orderHelp}</p>

        <label className={bad("project")}>
          <span>{s.project}</span>
          <select value={o.project} onChange={(e) => set("project", e.target.value)}>
            <option value="" />
            {sorted.map((p) => (
              <option key={p.key} value={p.key} title={p.path ?? undefined}>
                {projectLabel(p.key)}{p.path && " — "+p.path}
              </option>
            ))}
          </select>
        </label>
        <label className={bad("title")}>
          <span>{s.title}</span>
          <input value={o.title} onChange={(e) => set("title", e.target.value)} autoFocus />
        </label>
        <label className={bad("intent")}>
          <span>{s.intent}</span>
          <textarea rows={2} value={o.intent} onChange={(e) => set("intent", e.target.value)} />
        </label>
        <label className={bad("done_when")}>
          <span>{s.doneWhen}</span>
          <textarea rows={2} value={o.done_when} onChange={(e) => set("done_when", e.target.value)} />
        </label>
        <label>
          <span>{s.area}</span>
          <input value={area} placeholder={s.areaHint} onChange={(e) => setArea(e.target.value)} />
        </label>
        <label>
          <span>{s.limits}</span>
          <input value={limits} onChange={(e) => setLimits(e.target.value)} />
        </label>
        <div className="portal-form-row">
          <label>
            <span>{s.engine}</span>
            <select value={o.engine} onChange={(e) => set("engine", e.target.value)}>
              <option value="claude">Claude Code</option>
              <option value="codex">Codex</option>
              <option value="agy">Antigravity</option>
              <option value="opencode">OpenCode</option>
            </select>
          </label>
          <label>
            <span>{s.mode}</span>
            <select value={o.mode} onChange={(e) => set("mode", e.target.value)}>
              <option value="plan">{s.modePlan}</option>
              <option value="build">{s.modeBuild}</option>
              <option value="yolo">{s.modeYolo}</option>
            </select>
          </label>
          <label>
            <span>{s.due}</span>
            <input type="date" value={o.due} onChange={(e) => set("due", e.target.value)} />
          </label>
        </div>
        {o.mode === "yolo" && <div className="notice-banner">{s.yoloWarn}</div>}
        {tried && problem && <div className="error-banner">{s.missing[problem]}</div>}
        {error && <div className="error-banner">{error}</div>}
        <div className="portal-form-actions">
          <button className="preset-btn" onClick={onClose}>
            {s.cancel}
          </button>
          <button className="preset-btn primary" disabled={busy} onClick={send}>
            {busy ? s.sending : s.send}
          </button>
        </div>
      </div>
    </div>
  );
}

function ApprovalsPage({ s, lang }: { s: PortalStrings; lang: UiLang }) {
  const { data, error, refresh } = usePado<PadoApproval[]>("/api/approvals", 6000);
  const [comment, setComment] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  if (error && !data) return <div className="portal-body"><div className="error-banner">{error}</div></div>;
  if (!data) return <div className="portal-body" />;
  const pending = data.filter((a) => a.state === "pending");
  const done = data.filter((a) => a.state !== "pending").sort((a, b) => b.decided - a.decided);

  const decide = (a: PadoApproval, approve: boolean) => {
    setBusy(a.id);
    setFailed(null);
    void pado("/api/approval", undefined, { id: a.id, approve, comment: comment[a.id] ?? "" })
      .catch((e: unknown) => setFailed(e instanceof Error ? e.message : String(e)))
      .finally(() => {
        setBusy(null);
        refresh();
      });
  };

  return (
    <div className="portal-body narrow">
      {failed && <div className="error-banner">{failed}</div>}
      {pending.length === 0 && <p className="portal-empty">{s.approvalsEmpty}</p>}
      {pending.map((a) => (
        <section key={a.id} className="portal-card approval">
          <h2>{a.title}</h2>
          <span className="portal-row-sub">
            {s.requestedBy(a.agent)} · {a.host} · {ago(a.created, lang)}
            {a.place && ` · ${a.place}`}
          </span>
          <p className="portal-approval-detail">{a.detail}</p>
          <input
            placeholder={s.comment}
            value={comment[a.id] ?? ""}
            onChange={(e) => setComment((c) => ({ ...c, [a.id]: e.target.value }))}
          />
          <div className="portal-form-actions">
            <button className="preset-btn" disabled={busy === a.id} onClick={() => decide(a, false)}>
              {s.reject}
            </button>
            <button className="preset-btn primary" disabled={busy === a.id} onClick={() => decide(a, true)}>
              {s.approve}
            </button>
          </div>
        </section>
      ))}
      {done.length > 0 && (
        <section className="portal-card">
          <h2>{s.decided}</h2>
          {done.slice(0, 20).map((a) => (
            <div key={a.id} className="portal-row static">
              <span className={`portal-kind kind-${a.state}`}>{a.state === "approved" ? s.approved : s.rejected}</span>
              <span className="portal-row-main">
                <span className="portal-row-title">{a.title}</span>
                <span className="portal-row-sub">
                  {a.decided > 0 && ago(a.decided, lang)}
                  {a.comment && ` · ${a.comment}`}
                </span>
              </span>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function SeatsPage({ s, home }: { s: PortalStrings; home: PadoHome }) {
  const byProject = useMemo(() => {
    const m = new Map<string, PadoHome["sessions"]>();
    for (const x of home.sessions) m.set(x.project, [...(m.get(x.project) ?? []), x]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [home.sessions]);
  return (
    <div className="portal-body">
      <div className="portal-cols">
        <section className="portal-card">
          <h2>
            {s.seatsHead} <small>{home.sessions.length}</small>
          </h2>
          {home.sessions.length === 0 && <p className="portal-empty">{s.seatsEmpty}</p>}
          {byProject.map(([project, list]) => (
            <div key={project} className="portal-seat-group">
              <div className="portal-seat-project">
                {projectLabel(project || "—")} <small>{list.length}</small>
              </div>
              {list.map((x, i) => (
                <div key={i} className="portal-row static">
                  <span className="portal-kind kind-engine">{x.engine || "?"}</span>
                  <span className="portal-row-main">
                    <span className="portal-row-sub mono">{x.cwd}</span>
                  </span>
                </div>
              ))}
            </div>
          ))}
        </section>
        <section className="portal-card">
          <h2>
            {s.tasksHead} <small>{home.tasks.length}</small>
          </h2>
          {home.tasks.map((t) => (
            <div key={`${t.project}:${t.id}`} className="portal-row static">
              <span className="portal-kind kind-engine">{t.agent || t.engine || "?"}</span>
              <span className="portal-row-main">
                <span className="portal-row-title">{t.title}</span>
                <span className="portal-row-sub">
                  {t.project ? `${projectLabel(t.project)} · ` : ""}
                  {t.id}
                  {(t.ahead ?? 0) > 0 && ` · ${s.unsubmitted(t.ahead ?? 0)}`}
                  {(t.dirty ?? 0) > 0 && ` · ${s.dirty(t.dirty ?? 0)}`}
                </span>
              </span>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}
