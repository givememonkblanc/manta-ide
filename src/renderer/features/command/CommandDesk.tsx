import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeftRight,
  ArrowUp,
  ArrowRight,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleHelp,
  Ellipsis,
  FolderOpen,
  History,
  Layers,
  LockKeyhole,
  Monitor,
  PanelLeft,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Smartphone,
  Square,
  SquarePen,
  X,
} from "lucide-react";
import type { Agent } from "../agents/model";
import type { useAgents } from "../agents/useAgents";
import { FolderReview } from "../agents/FolderReview";
import { Board, names, type Actions } from "./Board";
import { useFlow, type Workspace } from "./useFlow";
import {
  locked,
  allowed,
  assignments,
  display,
  outcome,
  rolesFor,
  stages,
  suggest,
  type Choice,
  type Lane,
  type Role,
  type Stage,
} from "./flow";
import { Goal, Live, Log, Task, logo, type Tab } from "./Task";
import spec from "./spec.css?raw";
import styles from "./workspace.css?raw";

type Props = {
  ws: Workspace;
  ko: boolean;
  data: ReturnType<typeof useAgents>;
  visible: boolean;
  classic: (path?: string, agent?: Agent, view?: "live" | "settings" | "editor") => void;
  spaces: string[];
  space: string;
  switchSpace: (name: string) => void;
  blocked: boolean;
};
function Dialog({
  title,
  close,
  children,
  wide,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  wide: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      className={wide ? "wide" : ""}
      aria-label={title}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <header>
        <h2 className="sp">{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      <div className="pane">{children}</div>
    </dialog>
  );
}
export function CommandDesk(props: Props) {
  const { ko, ws, data, visible, classic } = props;
  const [host, attach] = useState<ShadowRoot>();
  const f = useFlow(ws, ko);
  const t = (k: string, e: string) => (ko ? k : e);
  const n = names(ko);
  const [page, go] = useState("dashboard"),
    [root, setRoot] = useState(""),
    [filterRoot, filter] = useState("");
  const [box, menu] = useState(""),
    [query, search] = useState(""),
    [mobile, list] = useState(false),
    [phone, device] = useState(false);
  const [subject, select] = useState(""),
    [stage, setStage] = useState<Stage>("build"),
    [target, choose] = useState("");
  const [chosen, assign] = useState<Choice>(),
    [tab, setTab] = useState<Tab>("app"),
    [live, split] = useState(true),
    [inLive, focus] = useState(false);
  const [drafts, write] = useState<Record<string, string>>({}),
    [hold, defer] = useState<Record<string, string>>({});
  const [pending, lock] = useState(false);
  const transaction = useRef(false),
    searchBox = useRef<HTMLInputElement>(null);
  const available = f.tools.filter((w) => w.installed);
  const selection = chosen ?? assignments(available);
  const label = (id: string) =>
    f.tools.find((w) => w.engine === id)?.label || id || t("미지정", "Unassigned");
  const projects = ws.repos;
  const repo =
    projects.find((r) => r.path === root) ??
    projects.find((r) => r.worktrees.some((w) => w.path === ws.activeWorktreePath)) ??
    projects[0];
  const project = (path: string) => projects.find((r) => r.path === path);
  const lanes: Lane[] = f.copies
    .filter((c) => project(c.root))
    .map((c) => {
      const a = f.activity[c.path] ?? {},
        goal = a.goal || c.flow.id;
      return {
        key: c.path,
        path: c.path,
        root: c.root,
        space: project(c.root)!.name,
        title: display(goal.split(/\n|\. /)[0], 42),
        time: c.time,
        goal,
        copy: c,
        activity: a,
        roles: rolesFor(c, a, ko),
      };
    });
  for (const agent of data.agents) {
    const r = projects.find((v) => v.worktrees.some((w) => w.path === agent.path));
    if (!r || (agent.engine === "shell" && !["running", "approval", "question"].includes(agent.state)))
      continue;
    lanes.push({
      key: agent.key,
      root: r.path,
      path: agent.path,
      agent,
      space: r.name,
      title: agent.title,
      goal: agent.title,
      time: agent.time,
      roles: [
        {
          stage: "build",
          engine: agent.engine,
          state:
            agent.state === "running"
              ? "run"
              : agent.state === "idle"
                ? "wait"
                : agent.state === "closed" || agent.state === "review"
                  ? "fin"
                  : "need",
          detail: agent.detail,
        },
      ],
    });
  }
  lanes.sort((a, b) => b.time - a.time);
  const task = lanes.find((l) => l.key === page),
    selected = lanes.find((l) => l.key === subject) ?? task;
  const c = selected?.copy;
  const role = selected?.roles.find((r) => r.stage === stage);
  const fresh = page === "new",
    dash = !fresh && !task;
  const draftKey = fresh ? (repo?.path ?? "new") : page;
  const draft = drafts[draftKey] ?? "";
  const text = (s: string) => write((old) => ({ ...old, [draftKey]: s }));
  const filtered = lanes.filter(
    (l) =>
      l.root === repo?.path &&
      [l.goal, ...l.roles.map((r) => label(r.engine))]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const reset = () => {
    list(false);
    menu("");
    focus(false);
    f.setError("");
  };
  const close = () => {
    if (!pending) {
      menu("");
      f.setError("");
    }
  };
  const dashboard = () => {
    reset();
    go("dashboard");
  };
  const newTask = () => {
    reset();
    go("new");
    assign(undefined);
    void f.scanTools();
  };
  const open = (l: Lane, s?: Stage) => {
    reset();
    setRoot(l.root);
    select(l.key);
    if (l.agent) {
      classic(l.path, l.agent);
      return;
    }
    setTab(s || "app");
    go(l.key);
    split(true);
    if (l.copy) void f.sync(l.copy);
  };
  const swap = (l: Lane, r: Role) => {
    select(l.key);
    setStage(r.stage);
    choose("");
    menu("swap");
    void f.scanTools();
  };
  const actions: Actions = {
    ko,
    label,
    open,
    swap,
    answer: (l) => {
      open(l);
      requestAnimationFrame(() => host?.querySelector<HTMLTextAreaElement>(".dock textarea")?.focus());
    },
    quick: (l, r, id) => {
      select(l.key);
      setStage(r.stage);
      choose(id);
      menu("confirm");
    },
    alternate: (l, r) =>
      suggest(
        available.filter((w) => r.stage !== "verify" || w.engine !== l.copy?.flow.build),
        r.stage,
        r.engine,
      ),
    pick: (l) => {
      open(l);
      if (l.copy) menu("preview");
    },
  };
  const inspect = (s: string) => {
    if (task) select(task.key);
    menu(s);
  };
  const show = (v: Tab) => {
    setTab(v);
    split(true);
    focus(true);
  };
  useEffect(() => {
    if (!visible) return;
    function key(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey) {
        if (["k", "p", "t", "w", "b", "i", "f", "\\"].includes(e.key.toLowerCase())) {
          e.stopImmediatePropagation();
          if (e.key.toLowerCase() === "k" && !box) {
            e.preventDefault();
            list(true);
            requestAnimationFrame(() => searchBox.current?.focus());
          }
        }
      }
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [visible, box]);
  useEffect(() => {
    if (!visible) menu("");
  }, [visible]);
  const run = async (fn: () => Promise<void>) => {
    if (transaction.current) return;
    transaction.current = true;
    lock(true);
    f.setError("");
    try {
      await fn();
    } catch (e) {
      f.setError(String(e));
    } finally {
      transaction.current = false;
      lock(false);
    }
  };
  async function add() {
    const added = await ws.addRepo();
    if (added) {
      setRoot(added.path);
      newTask();
    }
  }
  function review() {
    if (!task?.copy) return;
    const r = task.roles[2];
    select(task.key);
    setStage("verify");
    if (!r.engine || r.engine === task.copy.flow.build) {
      swap(task, r);
      return;
    }
    choose(r.engine);
    menu("confirm");
  }
  function submit() {
    if (!draft.trim() || pending || props.blocked || task?.activity?.running) return;
    if (fresh) {
      if (!repo) {
        void add();
        return;
      }
      if (!selection.build) {
        menu("team");
        return;
      }
      menu("start");
    } else if (task?.copy) {
      select(task.key);
      menu("scope");
    }
  }
  function launch() {
    if (!repo) return;
    void run(async () => {
      menu("");
      await f.start(repo, selection, draft.trim(), (key) => {
        text("");
        select(key);
        go(key);
        split(true);
        setTab("app");
        data.refresh();
      });
    });
  }
  const composer = (
    <div className="compose">
      <textarea
        aria-label={fresh ? t("새 업무 요청", "New request") : t("추가 요청", "Follow-up")}
        rows={fresh ? 3 : 1}
        value={draft}
        maxLength={8000}
        placeholder={
          fresh
            ? t("원하는 결과를 적어 주세요", "Describe the outcome")
            : t("이어서 요청하세요", "Request a change")
        }
        onChange={(e) => text(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.preventDefault();
            if (!e.repeat) submit();
          }
        }}
      />
      <div className="composebar">
        {fresh ? (
          <>
            <button onClick={() => menu("spaces")}>
              <FolderOpen />
              {display(repo?.name || t("폴더 선택", "Folder"), 16)}
            </button>
            <button onClick={() => menu("team")}>
              <Layers />
              {selection.auto ? t("자동 협업", "Auto team") : label(selection.build)}
            </button>
          </>
        ) : (
          <>
            <button onClick={() => inspect("log")}>
              <History />
              {t("진행 기록", "History")}
            </button>
            {task?.activity?.running && (
              <button onClick={() => inspect("stop")}>
                <Square />
                {t("중단", "Stop")}
              </button>
            )}
          </>
        )}
        <div className="sp" />
        <button
          aria-label={fresh ? t("맡기기", "Delegate") : t("보내기", "Send")}
          className="solid"
          disabled={!draft.trim() || pending || props.blocked || f.creating || task?.activity?.running}
          onClick={submit}
        >
          <ArrowUp />
          {fresh && t("맡기기", "Delegate")}
        </button>
      </div>
    </div>
  );
  function provider(s: Stage, id: string, change: (v: string) => void, except = "") {
    return (
      <select aria-label={n[s]} value={id} onChange={(e) => change(e.target.value)}>
        <option value="">{t("선택", "Choose")}</option>
        {available
          .filter((w) => allowed(w, s) && w.engine !== except)
          .map((w) => (
            <option key={w.engine} value={w.engine}>
              {w.label}
            </option>
          ))}
      </select>
    );
  }
  const titles: Record<string, string> = {
    settings: t("설정", "Settings"),
    team: t("역할별 AI", "Assign roles"),
    start: t("업무 시작", "Start task"),
    spaces: t("워크스페이스", "Workspaces"),
    filter: t("표시할 공간", "Filter"),
    log: t("진행 기록", "Activity"),
    preview: t("직접 써보기", "Preview"),
    swap: t("담당 AI 교체", "Change AI"),
    confirm: t("이어서 할 일 확인", "Confirm handoff"),
    assign: t("역할별 AI 교체", "Change assignments"),
    scope: t("목표 고정", "Goal"),
    stop: t("작업 중단", "Stop"),
    apply: t("원본에 반영", "Apply changes"),
    restore: t("반영 전으로 복원", "Restore"),
  };
  function modal() {
    if (box === "spaces" || box === "filter")
      return (
        <>
          {box === "filter" && (
            <button
              className="menu"
              onClick={() => {
                filter("");
                close();
              }}
            >
              <Layers />
              {t("모든 공간", "All spaces")}
            </button>
          )}
          {projects.map((r) => (
            <button
              className="menu"
              key={r.path}
              onClick={() => {
                if (box === "filter") {
                  filter(r.path);
                  close();
                  return;
                }
                setRoot(r.path);
                search("");
                filter(r.path);
                dashboard();
                if (fresh) go("new");
              }}
            >
              <FolderOpen />
              <div className="sp">
                <b>{r.name}</b>
                <small>{r.path}</small>
              </div>
              {r === repo && <Check />}
            </button>
          ))}
          <button className="menu" onClick={() => void add()}>
            <Plus />
            {t("폴더 추가", "Add folder")}
          </button>
          {props.spaces.length > 1 && (
            <>
              <div className="group">{t("저장한 공간", "Saved workspaces")}</div>
              {props.spaces.map((name, i) => (
                <button
                  className="menu"
                  key={i}
                  onClick={() => {
                    props.switchSpace(name);
                    filter("");
                    setRoot("");
                    dashboard();
                  }}
                >
                  <Layers />
                  {name}
                  {name === props.space && <Check />}
                </button>
              ))}
            </>
          )}
        </>
      );
    if (box === "settings")
      return (
        <>
          <button className="menu" onClick={() => classic(task?.path)}>
            <Layers />
            {t("기존 기능 · 자동 협업과 명령어", "Advanced tools & collaboration")}
          </button>
          <button className="menu" onClick={() => classic(task?.path, undefined, "editor")}>
            <SquarePen />
            {t("편집기와 터미널", "Editor & terminal")}
          </button>
          <button className="menu" onClick={() => classic(undefined, undefined, "live")}>
            <Monitor />
            {t("라이브 컴퓨터 · 원격 연결", "Live computers")}
          </button>
          <button className="menu" onClick={() => classic(undefined, undefined, "settings")}>
            <Settings />
            {t("환경 설정 · AI 연결", "Environment & AI")}
          </button>
          <button
            className="menu"
            onClick={() => {
              device(!phone);
              close();
            }}
          >
            <Smartphone />
            {phone ? t("PC 화면", "Desktop") : t("휴대폰 화면으로 보기", "Phone layout")}
          </button>
          <button
            className="menu"
            onClick={() => {
              void f.scanTools();
              data.refresh();
              void ws.refreshRepos();
              for (const x of f.copies) void f.sync(x);
              close();
            }}
          >
            <RotateCcw />
            {t("상태 새로고침", "Refresh")}
          </button>
        </>
      );
    if (box === "assign")
      return (
        <>
          {lanes
            .filter((l) => l.copy && !l.copy.applied && !l.copy.restored)
            .map((l) => (
              <div key={l.key}>
                <h3>
                  {l.space} · {l.title}
                </h3>
                {l.roles.map((r) => (
                  <button
                    key={r.stage}
                    disabled={locked(l, r)}
                    className="provider"
                    onClick={() => swap(l, r)}
                  >
                    {n[r.stage]} <span className="sp" />
                    {label(r.engine)}
                    <ArrowLeftRight />
                  </button>
                ))}
              </div>
            ))}
          <button className="link" onClick={newTask}>
            <Plus />
            {t("새 업무", "New task")}
          </button>
        </>
      );
    if (box === "team" || box === "start")
      return (
        <>
          {box === "start" && (
            <div className="note">
              <Goal value={draft} ko={ko} />
            </div>
          )}
          {repo && (
            <>
              <div className="tabs mode">
                {[true, false].map((auto) => (
                  <button
                    key={String(auto)}
                    className={selection.auto === auto ? "on" : ""}
                    onClick={() => assign({ ...selection, auto })}
                  >
                    {auto ? t("자동 협업", "Automatic") : t("직접 진행", "Manual")}
                  </button>
                ))}
              </div>
              {stages
                .filter((s) => selection.auto || s === "build")
                .map((s) => (
                  <div className="rolebox" key={s}>
                    <b className="sp">{n[s]}</b>
                    {provider(
                      s,
                      selection[s],
                      (id) =>
                        assign({
                          ...selection,
                          [s]: id,
                          ...(s === "build" && selection.verify === id
                            ? { verify: suggest(available, "verify", id) }
                            : {}),
                        }),
                      s === "verify" ? selection.build : "",
                    )}
                  </div>
                ))}
              <p className="fine">
                {selection.auto
                  ? t(
                      "설계 후 사본에서 구현하고 프로젝트 테스트와 독립 검증을 실행합니다. 수정 요청은 두 번까지 자동 처리합니다.",
                      "Build in a copy, run tests and review. Up to two fixes.",
                    )
                  : t(
                      "선택한 AI가 사본에서 작업합니다. 직접 교체하거나 검증을 요청할 수 있습니다.",
                      "Work on a copy. Choose when to switch or verify.",
                    )}
              </p>
              <p className="fine">
                {t(
                  "담당 AI에 목표와 작업 기록을 공유합니다. 설치 여부만 확인되며 로그인과 사용량 한도는 계정에 따라 다릅니다.",
                  "The goal and recent work are shared. Login and limits depend on the provider.",
                )}
              </p>
              {!repo.isGit && (
                <p className="fine">
                  {t(
                    "일반 폴더는 코드 사본에서 실행합니다. 데이터와 숨김 파일은 제외될 수 있으며 검증 후 파일별로 반영합니다.",
                    "A private code snapshot may omit data and hidden files. Apply verified files individually.",
                  )}
                </p>
              )}
            </>
          )}
          {repo && !selection.build && (
            <button className="link" onClick={() => classic(undefined, undefined, "settings")}>
              {t("AI 연결", "Connect AI")}
            </button>
          )}
          <div className="buttons">
            <button
              disabled={
                pending ||
                f.creating ||
                !selection.build ||
                (selection.auto &&
                  (!selection.plan || !selection.verify || selection.build === selection.verify))
              }
              className="solid"
              onClick={box === "start" ? launch : close}
            >
              {box === "start" ? t("사본에서 시작", "Start on copy") : t("확인", "Done")}
              <ArrowRight />
            </button>
          </div>
        </>
      );
    if (!c || !selected) return <p>{t("업무를 다시 선택하세요.", "Select a task.")}</p>;
    const l = selected;
    const last = l.activity?.history?.filter((v) => !v.review).at(-1);
    if (box === "swap" && role) {
      const skip = stage === "verify" ? last?.engine || c.flow.build : "";
      return (
        <>
          <div className="rolebox">
            <b className="sp">{n[stage]}</b>
            {label(role.engine)}
          </div>
          {available
            .filter((w) => allowed(w, stage))
            .map((w) => (
              <button
                key={w.engine}
                className="provider"
                disabled={w.engine === skip || (w.engine === role.engine && l.activity?.running)}
                onClick={() => {
                  choose(w.engine);
                  menu("confirm");
                }}
              >
                <span className="sp">
                  {w.label}
                  <small>
                    {w.engine === skip
                      ? t("마지막 구현 담당 · 검증 불가", "Last builder")
                      : w.engine === role.engine
                        ? t("현재 담당", "Current AI")
                        : t("이 PC에 설치됨", "Installed")}
                  </small>
                </span>
                {w.engine === role.engine ? <Check /> : <ChevronRight />}
              </button>
            ))}
          <button className="hint" onClick={() => classic(c.path, undefined, "settings")}>
            <Plus />
            {t("AI 연결", "Connect")}
          </button>
        </>
      );
    }
    if (box === "confirm" && role) {
      const assigned = role.state === "wait" && !l.activity?.running;
      const shared =
        [role.engine, target].every((id) => ["codex", "pi"].includes(id)) && target !== role.engine;
      return (
        <>
          <div className="compare">
            <div>
              <small>{t("기존 담당", "From")}</small>
              <b>{label(stage === "verify" && role.engine === target ? c.flow.build : role.engine)}</b>
            </div>
            <ArrowRight />
            <div>
              <small>{t("새 담당", "To")}</small>
              <b>{label(target)}</b>
            </div>
          </div>
          <div className="receipt">
            <div className="row">
              <b className="sp">
                {l.space} · {c.flow.id}
              </b>
              <small>{t("이 PC", "Local")}</small>
            </div>
            <div className="kv">
              <small>{t("목표", "Goal")}</small>
              <Goal value={l.goal} ko={ko} />
            </div>
            <div className="kv">
              <small>{t("완료", "Done")}</small>
              {l.roles
                .filter((r) => r.state === "fin")
                .map((r) => n[r.stage])
                .join(" · ") || t("진행 중", "In progress")}
            </div>
            <div className="kv">
              <small>{t("남은 일", "Next")}</small>
              {n[stage]} ·{" "}
              {stage === "build"
                ? t("현재 변경을 확인하고 남은 작업 계속", "Inspect changes and continue")
                : display(role.detail, 80)}
            </div>
            <div className="kv">
              <small>{t("변경", "Files")}</small>
              {l.activity?.files?.slice(0, 5).join(", ") || "—"}
            </div>
            <div className="kv">
              <small>{t("권한", "Access")}</small>
              {stage === "build" ? t("작업 사본 수정", "Edit work copy") : t("읽기 전용", "Read only")}
            </div>
          </div>
          {shared && (
            <p className="problem">
              <CircleHelp />
              {t(
                "Pi가 같은 ChatGPT 구독을 쓰면 Codex와 사용 한도를 공유할 수 있어요.",
                "Pi and Codex may share limits on the same ChatGPT subscription.",
              )}
            </p>
          )}
          <p className="fine">
            {stage === "verify"
              ? t(
                  "구현 답변을 제외하고 원래 목표와 변경 기록을 검증합니다. 인식한 프로젝트 테스트를 실행합니다.",
                  "Run recognized project tests and review without builder reports.",
                )
              : t(
                  "기존 실행을 종료한 뒤 같은 사본에서 목표와 최근 작업 기록을 전달합니다.",
                  "Stop the previous run before sharing the goal and recent work. Limits may be shared.",
                )}
          </p>
          <div className="buttons">
            <button
              className="solid"
              disabled={pending || props.blocked}
              onClick={() =>
                void run(async () => {
                  setRoot(l.root);
                  select(l.key);
                  go(l.key);
                  split(true);
                  setTab("app");
                  focus(false);
                  menu("");
                  await f.replace(
                    c,
                    stage,
                    target,
                    stage === "plan"
                      ? l.goal + "\n\n[Manta · planning turn] Plan only. No edits."
                      : "Continue the original goal from this work copy. Inspect changes first. Preserve finished work. Never commit or push.",
                  );
                })
              }
            >
              <ArrowLeftRight />
              {assigned
                ? t("담당 지정", "Assign")
                : stage === "verify"
                  ? t("검증 시작", "Verify")
                  : t("교체하고 이어가기", "Switch and continue")}
            </button>
            <button className="outline" onClick={() => menu("swap")}>
              {t("다시 선택", "Re-select")}
            </button>
          </div>
        </>
      );
    }
    if (box === "scope")
      return (
        <>
          <h3>{l.goal}</h3>
          {draft.trim() ? (
            <>
              <div className="note">
                <Goal value={draft} ko={ko} />
              </div>
              <p>{t("이 요청을 원래 목표에 포함할까요?", "Does this belong to the same goal?")}</p>
              <div className="buttons">
                <button
                  className="solid"
                  disabled={pending}
                  onClick={() => {
                    menu("");
                    text("");
                    void f.execute(
                      c,
                      "build",
                      c.flow.build,
                      "[Follow-up] " + draft.trim() + "\nKeep the original goal. Do not commit or push.",
                    );
                  }}
                >
                  {t("이어서 요청", "Continue")}
                </button>
                <button
                  className="outline"
                  onClick={() => {
                    defer((prev) => ({ ...prev, [l.key]: draft }));
                    text("");
                    close();
                  }}
                >
                  {t("별도 초안으로", "Save separately")}
                </button>
              </div>
            </>
          ) : (
            <p>{t("이 업무의 목표와 작업본이 유지됩니다.", "The task goal and copy are retained.")}</p>
          )}
          {hold[l.key] && (
            <button
              className="hint"
              onClick={() => {
                write((old) => ({ ...old, [l.root]: hold[l.key] }));
                newTask();
              }}
            >
              <SquarePen />
              {t("별도 초안 열기", "Open draft")}
            </button>
          )}
        </>
      );
    if (box === "log") return <Log l={l} actions={actions} />;
    if (box === "preview")
      return (
        <Live lane={l} actions={actions} tab="app" setTab={setTab} close={close} menu={inspect} wide />
      );
    if (box === "stop")
      return (
        <>
          <p>
            {t(
              "실행 중인 요청을 멈추고 현재 사본은 남깁니다.",
              "Stop this attempt and keep its work copy.",
            )}
          </p>
          <button
            className="solid"
            onClick={() => {
              close();
              void f.interrupt(c);
            }}
          >
            {t("중단", "Stop")}
          </button>
        </>
      );
    if (c.branch.startsWith("fanout/folder-")) {
      const tree = project(c.root)?.worktrees.find((w) => w.path === c.path);
      if (!tree) return <p>{t("사본을 찾지 못했습니다", "Missing copy")}</p>;
      return (
        <FolderReview
          tree={tree}
          root={c.root}
          ko={ko}
          busy={pending}
          blocked={!!l.activity?.running}
          lock={lock}
          refresh={() => void ws.refreshRepos()}
        />
      );
    }
    const undo = box === "restore";
    return (
      <>
        <h3>
          {l.space} · {c.base}
        </h3>
        <p>
          {undo
            ? t(
                "반영 이후 변경이 없을 때만 직전 상태로 복원합니다.",
                "Restore only if nothing newer would be lost.",
              )
            : t(
                "아래 변경 전체를 사본에 커밋하고 원본 브랜치에 병합합니다. 원격으로 푸시하지 않습니다.",
                "Commit these changes and merge locally.",
              )}
        </p>
        <div className="note">{l.activity?.files?.map((file) => <div key={file}>{file}</div>)}</div>
        <button
          className="solid"
          disabled={pending}
          onClick={() =>
            void run(async () => {
              await f.apply(c, undo);
              menu("");
            })
          }
        >
          {undo ? t("복원 확인", "Restore") : t("확인 후 반영", "Apply")}
        </button>
      </>
    );
  }
  const error = f.error || ws.bannerError;
  const title = fresh ? t("새 업무", "New task") : dash ? t("총괄 대시보드", "Dashboard") : task?.title;
  return (
    <div
      ref={(el) => {
        if (el && !el.shadowRoot) attach(el.attachShadow({ mode: "open" }));
      }}
      style={{
        position: "fixed",
        inset: 0,
        display: visible ? "block" : "none",
        background: "#e6e8ed",
        zIndex: 100,
      }}
    >
      {host &&
        visible &&
        createPortal(
          <>
            <style>{spec + styles}</style>
            <div id="desk" className={phone ? "phone" : ""}>
              <div
                id="app"
                className={[
                  task && live ? "withLive" : "",
                  inLive ? "inLive" : "",
                  mobile ? "show" : "",
                ].join(" ")}
              >
                <aside>
                  <div className="rail">
                    {logo}
                    <b>Manta</b>
                    <div className="sp" />
                    <button onClick={newTask}>
                      <SquarePen />
                      {t("새 업무", "New task")}
                    </button>
                  </div>
                  <button onClick={dashboard} className={"ovnav " + (dash ? "sel" : "")}>
                    <PanelLeft />
                    <b>{t("총괄 대시보드", "Dashboard")}</b>
                    <span className="sp" />
                    {lanes.some((l) => outcome(l.roles) === "need") && (
                      <span className="counter">
                        {lanes.filter((l) => outcome(l.roles) === "need").length}
                      </span>
                    )}
                  </button>
                  <button className="ws" onClick={() => menu("spaces")}>
                    <span className="dd">
                      <Layers />
                    </span>
                    <div className="sp">
                      <small>{t("워크스페이스", "Workspace")}</small>
                      <b>{display(repo?.name || t("폴더 선택", "Open folder"), 24)}</b>
                    </div>
                    <ChevronsUpDown />
                  </button>
                  <label className="search">
                    <Search />
                    <input
                      type="search"
                      aria-label={t("업무 검색", "Search tasks")}
                      placeholder={t("이 공간에서 검색", "Search here")}
                      ref={searchBox}
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    <kbd>Ctrl K</kbd>
                  </label>
                  <div id="list">
                    {filtered.length ? (
                      <>
                        {[true, false].map((today) => {
                          const group = filtered.filter(
                            (l) =>
                              (new Date(l.time).toDateString() === new Date().toDateString()) === today,
                          );
                          return group.length ? (
                            <div key={String(today)}>
                              <div className="group">
                                {today ? t("오늘", "Today") : t("이전 업무", "Earlier")}
                              </div>
                              {group.map((l) => (
                                <button
                                  key={l.key}
                                  className={"task " + (l.key === page ? "sel" : "")}
                                  onClick={() => open(l)}
                                >
                                  <div className="row">
                                    <b className="sp">{l.title}</b>
                                    <time>
                                      {new Date(l.time).toLocaleTimeString(ko ? "ko" : "en", {
                                        hour: "2-digit",
                                        minute: "2-digit",
                                        hour12: false,
                                      })}
                                    </time>
                                  </div>
                                  <small>
                                    <span className={"dot " + outcome(l.roles)} />
                                    {n[outcome(l.roles)]}
                                  </small>
                                </button>
                              ))}
                            </div>
                          ) : null;
                        })}
                      </>
                    ) : (
                      <div className="empty">
                        <small>
                          {query
                            ? t("일치하는 업무가 없습니다", "No matches")
                            : t("이 공간에 맡긴 업무가 없습니다.", "No tasks here yet.")}
                        </small>
                      </div>
                    )}
                  </div>
                  <footer>
                    <button onClick={() => menu("settings")}>
                      <Settings />
                      {t("설정", "Settings")}
                    </button>
                    <div className="sp" />
                    <button onClick={() => classic(task?.path)}>
                      {t("고급 도구", "Tools")}
                      <ChevronRight />
                    </button>
                  </footer>
                </aside>
                <main className={dash ? "dash" : ""}>
                  <header>
                    <button
                      className="mobile icon"
                      aria-label={t("업무 목록", "Tasks")}
                      onClick={() => list(true)}
                    >
                      <PanelLeft />
                    </button>
                    <div className="sp">
                      <strong>{title}</strong>
                      <small>
                        {dash
                          ? t("전체 워크스페이스", "All workspaces")
                          : task
                            ? task.space + "　·　" + n[outcome(task.roles)]
                            : t("이 PC", "Local")}
                      </small>
                    </div>
                    {task && (
                      <>
                        <button className="scope" onClick={() => inspect("scope")}>
                          <LockKeyhole />
                          <span>
                            {t("목표 고정", "Goal")}
                            {hold[task.key] ? " · 1" : ""}
                          </span>
                        </button>
                        <button className="livejump" onClick={() => show("app")}>
                          <Monitor />
                          {t("라이브", "Live")}
                        </button>
                      </>
                    )}
                    <button
                      className={"icon " + (phone ? "" : "desktop")}
                      aria-label={t("화면 크기 전환", "Toggle device")}
                      onClick={() => {
                        device(!phone);
                        focus(false);
                      }}
                    >
                      {phone ? <Monitor /> : <Smartphone />}
                    </button>
                    <button
                      className="icon"
                      aria-label={t("더보기", "More")}
                      onClick={() => menu("settings")}
                    >
                      <Ellipsis />
                    </button>
                  </header>
                  <div className="feed" key={page}>
                    <div className="wrap">
                      {error && !box && (
                        <button
                          className="problem"
                          onClick={() => {
                            f.setError("");
                            ws.setBannerError(null);
                          }}
                        >
                          <CircleHelp />
                          {error}
                          <X />
                        </button>
                      )}
                      {dash && lanes.length > 0 ? (
                        <Board
                          lanes={lanes}
                          actions={actions}
                          filterRoot={filterRoot}
                          choose={() => menu("filter")}
                          create={newTask}
                          team={() => menu("assign")}
                        />
                      ) : task ? (
                        <Task lane={task} actions={actions} menu={inspect} show={show} review={review} />
                      ) : (
                        <div className="fresh">
                          {logo}
                          <h1>{t("어떤 일을 맡길까요?", "What shall we work on?")}</h1>
                          {!repo ? (
                            <button
                              className="solid"
                              disabled={!ws.ready || ws.openingFolder}
                              onClick={() => void add()}
                            >
                              <FolderOpen />
                              {t("작업 폴더 선택", "Open folder")}
                            </button>
                          ) : fresh ? (
                            <>
                              {composer}
                              <button
                                className="hint"
                                onClick={() =>
                                  text(
                                    t(
                                      "업무관리 시스템에서 직원별 업무 진척도를 한눈에 볼 수 있게 해 줘.",
                                      "Show task completion per team member.",
                                    ),
                                  )
                                }
                              >
                                <RotateCcw />
                                {t("예시 요청 넣기", "Insert example")}
                              </button>
                            </>
                          ) : (
                            <button className="solid" onClick={newTask}>
                              <Plus />
                              {t("첫 업무 시작", "Start a task")}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  {task && (
                    <div className="dock">
                      <div className="wrap">
                        {task.copy?.applied ? (
                          <button className="solid" onClick={newTask}>
                            {t("새 업무", "New task")}
                          </button>
                        ) : (
                          composer
                        )}
                      </div>
                    </div>
                  )}
                </main>
                {task && live && (
                  <Live
                    key={task.key}
                    lane={task}
                    actions={actions}
                    menu={inspect}
                    tab={tab}
                    setTab={setTab}
                    close={() => {
                      split(false);
                      focus(false);
                    }}
                  />
                )}
                {box && (
                  <Dialog title={titles[box]} key={box} close={close} wide={box === "preview"}>
                    {error && <div className="problem">{error}</div>}
                    {modal()}
                  </Dialog>
                )}
              </div>
            </div>
          </>,
          host,
        )}
    </div>
  );
}
