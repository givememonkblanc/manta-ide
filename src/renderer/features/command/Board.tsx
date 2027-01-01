import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  CodeXml,
  Columns2,
  CornerDownRight,
  GitBranch,
  ListChecks,
  Monitor,
  Pause,
  Play,
  ShieldCheck,
  SquarePen,
} from "lucide-react";
import {
  question,
  verdict,
  summary,
  locked,
  display,
  outcome,
  type Lane,
  type Role,
  type State,
  type Stage,
} from "./flow";

export const icons = { plan: ClipboardList, build: CodeXml, verify: ShieldCheck };
export const signs = { need: CircleHelp, run: Play, wait: Clock3, fin: Check };
export const names = (ko: boolean) =>
  ko
    ? {
        plan: "설계",
        build: "구현",
        verify: "검증",
        all: "전체",
        need: "내 결정",
        run: "작업 중",
        wait: "대기",
        fin: "완료",
      }
    : {
        plan: "Plan",
        build: "Build",
        verify: "Verify",
        all: "All",
        need: "My decision",
        run: "Running",
        wait: "Waiting",
        fin: "Done",
      };
export type Actions = {
  answer: (l: Lane) => void;
  quick: (l: Lane, r: Role, id: string) => void;
  alternate: (l: Lane, r: Role) => string | undefined;
  ko: boolean;
  label: (id: string) => string;
  open: (l: Lane, stage?: Stage) => void;
  swap: (l: Lane, r: Role) => void;
  pick: (l: Lane) => void;
};
function Wires({ roles, loop }: { roles: Role[]; loop: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const [lines, set] = useState<{ d: string; tip: string }[]>([]);
  useLayoutEffect(() => {
    const lane = ref.current!.parentElement!;
    const draw = () => {
      const box = lane.getBoundingClientRect();
      const nodes = [...lane.querySelectorAll<HTMLElement>(".node")].map((n) => n.getBoundingClientRect());
      set(
        nodes.slice(1).map((b, i) => {
          const a = nodes[i],
            small = box.width <= 650;
          if (small && i === 0) return { d: "", tip: "" };
          const x = a.right - box.left,
            y = a.top - box.top + a.height / 2,
            u = b.left - box.left,
            v = b.top - box.top + b.height / 2;
          if (small && i === roles.length) {
            const tx = u + b.width / 2,
              ty = v + b.height / 2;
            return {
              d:
                "M" +
                (x - a.width / 2) +
                " " +
                (y - a.height / 2) +
                " Q" +
                tx +
                " " +
                (ty + 22) +
                " " +
                tx +
                " " +
                (ty + 4),
              tip: "M" + (tx - 4) + " " + (ty + 7) + " l4 -6 4 6Z",
            };
          }
          return {
            d: "M" + x + " " + y + " L" + u + " " + v,
            tip: "M" + (u - 7) + " " + (v - 3) + " l6 3 -6 3Z",
          };
        }),
      );
    };
    const ob = new ResizeObserver(draw);
    ob.observe(lane);
    draw();
    return () => ob.disconnect();
  }, [roles.length]);
  return (
    <svg ref={ref} className="wires" aria-hidden="true">
      {lines.map((line, i) => (
        <g key={i} className={roles[i]?.state ?? (outcome(roles) === "fin" ? "fin" : "wait")}>
          <path className="wire" d={line.d} />
          <path className="tip" d={line.tip} />
        </g>
      ))}
      {loop && (
        <g className="run">
          <line x1="71%" x2="50%" y1="86%" y2="86%" stroke="currentColor" strokeDasharray="4 3" />
        </g>
      )}
    </svg>
  );
}
export function Board({
  lanes,
  actions,
  filterRoot,
  choose,
  create,
  team,
}: {
  lanes: Lane[];
  actions: Actions;
  filterRoot: string;
  choose: () => void;
  create: () => void;
  team: () => void;
}) {
  const { ko, label, open, swap, pick } = actions,
    n = names(ko);
  const [mode, setMode] = useState("graph");
  const [filter, filterBy] = useState<State | "all">("all");
  // Keep lanes stable as concurrent workers change stages.
  const visible = lanes.filter((l) => !filterRoot || filterRoot === l.root);
  const all = visible.flatMap((l) => l.roles.map((r) => ({ l, r })));
  const rows = all.filter(({ r }) => filter === "all" || r.state === filter);
  const groups = visible.filter((l) => rows.some((x) => x.l === l));
  const count = new Set(visible.map((l) => l.root)).size;
  const issue = rows.find(({ l, r }) => l.copy && r.state === "need" && l.copy.flow.paused);
  const ask = issue && question(issue.l.activity?.history?.at(-1)) !== undefined;
  const explain = issue?.r.stage === "verify" && !!verdict(issue.l.activity?.history?.at(-1));
  const alternative = issue && actions.alternate(issue.l, issue.r);
  const modes = [
    { id: "graph", name: ko ? "그래프" : "Graph", I: GitBranch },
    { id: "list", name: ko ? "목록" : "List", I: ListChecks },
    { id: "wall", name: ko ? "분할 라이브" : "Split live", I: Columns2 },
  ];
  function row({ l, r }: { l: Lane; r: Role }) {
    const I = icons[r.stage];
    const pill = (
      <span className={"status " + r.state}>
        <span className="dot" />
        {n[r.state]}
      </span>
    );
    const who = (
      <span className="row">
        <span className={"initial badge-" + r.stage}>
          <I />
        </span>
        <span className="who">
          <b>{n[r.stage]}</b>
          <small>
            {label(r.engine)} · {ko ? "이 PC" : "Local"}
          </small>
        </span>
      </span>
    );
    const next =
      r.stage === "plan" ? n.build : r.stage === "build" ? n.verify : ko ? "결과 보기" : "Results";
    const review = verdict(l.activity?.history?.at(-1));
    const excerpt = r.stage === "verify" && review ? review.text : r.detail;
    const detail = (
      <span className="detail">
        <b>{mode === "wall" ? n[r.state] + " · " + label(r.engine) : display(summary(r.detail), 62)}</b>
        <small>
          <CornerDownRight />
          {mode === "wall" ? next : l.title}
        </small>
      </span>
    );
    const key = l.key + r.stage;
    return mode === "wall" ? (
      <button className="tile" key={key} onClick={() => open(l, r.stage)}>
        <span className="row">
          {who}
          <span className="sp" />
          {pill}
        </span>
        <span className="walltitle">
          {l.space} · {l.title}
        </span>
        <div className="mini">
          <div className="mininote">
            {r.stage === "build" && l.activity?.files?.length
              ? l.activity.files.slice(0, 3).map((f) => <div key={f}>{f}</div>)
              : display(summary(excerpt), 130)}
          </div>
        </div>
        {detail}
      </button>
    ) : (
      <button className="agentrow" key={key} onClick={() => open(l, r.stage)}>
        {who}
        {pill}
        {detail}
        <ChevronRight />
      </button>
    );
  }
  return (
    <div className="overview">
      <div className="row summaryline">
        <h2>
          {filterRoot
            ? visible[0]?.space || n.all
            : ko
              ? "워크스페이스 " + count + "개"
              : count + " workspaces"}{" "}
          <span>·</span> {ko ? "역할 " + all.length + "개" : all.length + " roles"}
        </h2>
        <div className="sp" />
        <div className="tabs">
          {modes.map(({ id, I, name }) => (
            <button
              key={id}
              aria-label={name}
              aria-pressed={id === mode}
              className={id === mode ? "on" : ""}
              onClick={() => setMode(id)}
            >
              <I />
              <span>{name}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="controls">
        {(["all", "run", "need", "wait", "fin"] as const).map((s) => {
          const I = s === "all" ? null : signs[s];
          return (
            <button
              key={s}
              aria-pressed={filter === s}
              className={filter === s ? "on" : ""}
              onClick={() => filterBy(s)}
            >
              {I && (
                <i className={s}>
                  <I />
                </i>
              )}
              {n[s]} <b>{all.filter((x) => s === "all" || x.r.state === s).length}</b>
            </button>
          );
        })}
        <div className="sp" />
        <button className="pick" onClick={choose}>
          <ChevronDown />
          {filterRoot ? visible[0]?.space || n.all : ko ? "모든 공간" : "All spaces"}
        </button>
      </div>
      {issue && (
        <div className="quota">
          <div className="signal">{ask ? <CircleHelp /> : <Pause />}</div>
          <div className="sp">
            <b>
              {label(issue.r.engine)} · {display(issue.r.detail, 68)}
            </b>
            <small>
              {issue.l.space} · {n[issue.r.stage]} · {display(issue.l.title, 30)}
            </small>
          </div>
          {ask || explain ? (
            <button
              className="solid"
              onClick={() => (ask ? actions.answer(issue.l) : open(issue.l, "verify"))}
            >
              {ask ? (ko ? "질문에 답하기" : "Answer") : ko ? "검증 결과 확인" : "View review"}
              <ArrowRight />
            </button>
          ) : (
            <button
              className="solid"
              onClick={() =>
                alternative ? actions.quick(issue.l, issue.r, alternative) : swap(issue.l, issue.r)
              }
            >
              {alternative
                ? ko
                  ? label(alternative) + "로 이어가기"
                  : "Continue with " + label(alternative)
                : ko
                  ? "다른 AI로 이어가기"
                  : "Continue with another AI"}
              <ArrowRight />
            </button>
          )}
        </div>
      )}
      {!rows.length ? (
        <div className="blank">
          <img src="/manta-icon.png" width="52" alt="" />
          <h2>
            {all.length
              ? ko
                ? "해당하는 역할이 없습니다"
                : "No matching roles"
              : ko
                ? "어떤 일을 맡길까요?"
                : "What shall we work on?"}
          </h2>
          <button className="solid" onClick={all.length ? () => filterBy("all") : create}>
            <SquarePen />
            {all.length ? n.all : ko ? "새 업무" : "New task"}
          </button>
        </div>
      ) : mode === "graph" ? (
        <div className="graph">
          {groups.map((l) => (
            <div className={"lane " + (l.roles.length === 1 ? "one" : "")} key={l.key} aria-label={l.title}>
              <Wires roles={l.roles} loop={!!l.copy?.flow.fixes} />
              <button
                className="node src"
                data-id="day"
                style={{ left: "10%", top: "50%" }}
                onClick={() => open(l)}
              >
                <span className="glyph">
                  <ChartNoAxesColumn />
                </span>
                <span className="nodeLabel">
                  <b>{display(l.space, 15)}</b>
                  <small>{display(l.title, 19)}</small>
                </span>
              </button>
              {l.roles.map((r, j) => {
                const I = icons[r.stage],
                  S = signs[r.state],
                  fixed = locked(l, r);
                return (
                  <div
                    className={
                      "node roleNode " + r.state + (filter !== "all" && filter !== r.state ? " dim" : "")
                    }
                    key={r.stage}
                    data-id={r.stage === "verify" ? "code" : r.stage}
                    style={{ left: (l.roles.length === 1 ? 50 : 29 + j * 21) + "%", top: "50%" }}
                  >
                    <button
                      className="nodeMain"
                      aria-label={n[r.stage] + " · " + n[r.state] + " · " + l.title}
                      title={r.detail}
                      onClick={() => open(l, r.stage)}
                    >
                      <span className="glyph">
                        <I />
                      </span>
                      <b>{n[r.stage]}</b>
                      <span className="indicator">
                        <S />
                      </span>
                    </button>
                    {fixed ? (
                      <span className="locked">{label(r.engine)}</span>
                    ) : (
                      <button
                        className="owner"
                        aria-label={n[r.stage] + " · " + label(r.engine)}
                        onClick={() => swap(l, r)}
                      >
                        {label(r.engine)}
                        <ArrowLeftRight />
                      </button>
                    )}
                  </div>
                );
              })}
              <button
                className={"node out " + (outcome(l.roles) === "fin" ? "fin" : "wait")}
                data-id="result"
                style={{ left: "91%", top: "50%" }}
                onClick={() => pick(l)}
              >
                <span className="glyph">
                  <Monitor />
                </span>
                <b>
                  {outcome(l.roles) === "fin" ? (ko ? "결과 보기" : "Result") : ko ? "미리보기" : "Preview"}
                </b>
              </button>
              {!!l.copy?.flow.fixes && (
                <span className="looptext">
                  {ko ? "수정 " : "Fix "}
                  {l.copy.flow.fixes}
                </span>
              )}
            </div>
          ))}
        </div>
      ) : mode === "wall" ? (
        <div className="wall">{rows.map(row)}</div>
      ) : (
        groups.map((l) => (
          <div className="wsblock" key={l.key}>
            <h3>
              {l.space} · {l.title}
            </h3>
            {rows.filter((x) => x.l === l).map(row)}
          </div>
        ))
      )}
      <div className="footrow">
        <button className="quiet" onClick={team}>
          <ArrowLeftRight />
          {ko ? "역할별 AI 교체" : "Role assignments"}
        </button>
        <div className="sp" />
        <small>
          {ko ? "AI 이름을 눌러 담당을 바꿀 수 있습니다." : "Select an AI to change the assignment."}
        </small>
      </div>
    </div>
  );
}
