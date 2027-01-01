import { useEffect, useRef, useState } from "react";
import type { PadoWorker } from "../../../shared/api";
import type { RepoState } from "../../../shared/workspace";
import type { useWorkspaceState } from "../../hooks/useWorkspaceState";
import { saveCopy } from "../agents/workPlan";
import {
  allowed,
  divider,
  editsAllowed,
  goalOf,
  isCopy,
  routing,
  question,
  verdict,
  type Activity,
  type Choice,
  type Copy,
  type Stage,
  type Turn,
} from "./flow";

export type Workspace = ReturnType<typeof useWorkspaceState>;
const api = () => window.ide;
type Call = NonNullable<typeof window.ide.padoForeground>;
type Snapshot = { stamp: string; branch: string; command: string };
const invoke: Call = (...args) => api().padoForeground!(...args);
const info = async (c: Copy) => (await invoke(c.path, "snapshot", c.flow.id)) as Snapshot;
const read = async (c: Copy) => (await invoke(c.path, "history", c.flow.id)) as Turn[];
const files = async (c: Copy) => (await api().gitStatus(c.path)).map((f) => f.path);
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export function useFlow(ws: Workspace, ko: boolean) {
  const t = (kr: string, en: string) => (ko ? kr : en);
  const [tools, setTools] = useState<PadoWorker[]>([]);
  const [activity, setActivity] = useState<Record<string, Activity>>({});
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const busy = useRef(new Set<string>()),
    stop = useRef(new Set<string>()),
    creatingRef = useRef(false);
  const latest = useRef(new Map<string, Copy>());
  const copies = (ws.ledger.copies ?? [])
    .filter(isCopy)
    .filter((c) => ws.catalog.some((r) => r.path === c.root));
  const patch = (key: string, data: Partial<Activity>) =>
    setActivity((prev) => ({ ...prev, [key]: { ...prev[key], ...data } }));
  function save(c: Copy) {
    const next = { ...c, flow: { ...c.flow, updated: Date.now() } };
    latest.current.set(c.path, next);
    ws.setLedger((l) => saveCopy(l, next));
  }
  const scanTools = () =>
    api()
      .padoCommands?.()
      .then((data) => {
        if (Array.isArray(data)) setTools(data);
      })
      .catch((e) => setError(String(e)));
  useEffect(() => {
    void scanTools();
  }, []);
  // The ledger contains routing and approval stamps only. Reopen the local
  // journal after a restart, without replaying any pending request.
  async function sync(c: Copy) {
    if (busy.current.has(c.path)) return;
    const version = latest.current.get(c.path);
    try {
      const status = (await invoke(c.path, "status", c.flow.id)) as { running: boolean; engine?: string };
      if (status.running) {
        if (!busy.current.has(c.path) && version === latest.current.get(c.path))
          patch(c.path, { running: true, engine: status.engine });
        return;
      }
      const history = await read(c);
      const paths = await files(c);
      const changed = c.flow.stamp && !c.applied && !c.restored && (await info(c)).stamp !== c.flow.stamp;
      if (busy.current.has(c.path) || version !== latest.current.get(c.path)) return;
      patch(c.path, {
        history,
        files: paths,
        goal: goalOf(history[0]?.request || ""),
        running: false,
        engine: undefined,
        problem: changed
          ? t("검증 후 변경됨 · 다시 검증하세요", "Changes after review")
          : c.flow.paused
            ? question(history.at(-1)) ||
              verdict(history.at(-1))?.text ||
              t("중단됨 · 작업 사본 보존", "Paused · copy kept")
            : undefined,
      });
    } catch (e) {
      if (!busy.current.has(c.path) && version === latest.current.get(c.path))
        patch(c.path, { running: false, problem: String(e) });
    }
  }
  const keys = JSON.stringify(copies.map((c) => c.path).sort());
  useEffect(() => {
    let gone = false;
    void (async () => {
      for (const c of copies) {
        if (gone) return;
        if (!activity[c.path]) await sync(c);
      }
    })();
    return () => {
      gone = true;
    };
  }, [keys]);
  const active = copies.filter((c) => activity[c.path]?.running);
  const pending = JSON.stringify(active.map((c) => c.path));
  useEffect(() => {
    if (!active.length) return;
    let done = false,
      timer = 0;
    async function poll() {
      for (const c of active) {
        if (done) return;
        if (!busy.current.has(c.path)) await sync(c);
        const found = await files(c).catch(() => undefined);
        if (!done && found) patch(c.path, { files: found });
      }
      if (!done) timer = window.setTimeout(poll, 1800);
    }
    void poll();
    return () => {
      done = true;
      clearTimeout(timer);
    };
  }, [pending]);

  async function interrupt(c: Copy) {
    stop.current.add(c.path);
    patch(c.path, { status: t("중단 요청 중", "Stopping") });
    try {
      await invoke(c.path, "stop", c.flow.id);
    } catch (e) {
      if (!busy.current.has(c.path)) setError(String(e));
    }
  }
  async function execute(
    original: Copy,
    stage: Stage,
    target: string,
    request: string,
    initial = false,
    afterStop = false,
  ) {
    const path = original.path;
    if (busy.current.has(path)) return;
    busy.current.add(path);
    stop.current.delete(path);
    patch(path, {
      running: true,
      stage,
      engine: target,
      problem: undefined,
      status: t("작업 사본 확인 중", "Checking work copy"),
    });
    const c = {
      ...(latest.current.get(path) ?? original),
      flow: { ...(latest.current.get(path) ?? original).flow },
    };
    const f = c.flow;
    let history: Turn[] = [];
    const pause = t("중단됨 · 작업 사본 보존", "Paused · copy preserved");
    const record = (status: string) => {
      save(c);
      patch(path, {
        running: true,
        stage: f.stage,
        engine: f[f.stage],
        history,
        status,
        problem: undefined,
      });
    };
    try {
      if (c.applied || c.restored) throw Error(t("새 업무를 시작하세요", "Start a new task"));
      if (!initial) history = await read(c);
      const first = await info(c);
      if (first.branch !== c.branch || !first.stamp.split(":")[0].startsWith(c.start))
        throw Error(t("작업 기준이 바뀌었습니다", "Work copy base changed"));
      const expected = activity[path]?.history?.length;
      if (!initial && !afterStop && expected !== undefined && history.length !== expected)
        throw Error(t("업무가 변경됐어요. 새로고침하세요.", "Task changed. Refresh first."));
      f.stamp = undefined;
      f.checked = false;
      f.paused = false;
      if (stage !== "verify") f.fixes = 0;
      f[stage] = target;
      if (stage === "build" && f.verify === target) f.verify = "";
      for (;;) {
        if (stop.current.has(path)) throw Error(pause);
        const engine = f[stage];
        f.stage = stage;
        if (!tools.some((w) => w.engine === engine && allowed(w, stage)))
          throw Error(t("이 역할의 AI를 선택하세요", "Choose a compatible AI"));
        const action = routing(stage, engine, history);
        const check = stage === "verify" ? await info(c) : undefined;
        record(
          stage === "plan"
            ? t("요구사항 정리 중", "Planning")
            : stage === "verify"
              ? t("독립 검증 중", "Reviewing")
              : f.fixes
                ? t("자동 수정 중", "Fixing")
                : t("작업 중", "Working"),
        );
        if (stop.current.has(path)) throw Error(pause);
        let failure = "";
        try {
          await invoke(
            path,
            check ? "verify-copy" : action,
            f.id,
            engine,
            stage === "build" ? "write" : "read",
            request,
          );
        } catch (e) {
          failure = String(e);
        }
        history = await read(c);
        const last = history.at(-1);
        patch(path, { history, files: await files(c), goal: goalOf(history[0]?.request || request) });
        if (stop.current.has(path)) throw Error(pause);
        if (stage === "verify" && check) {
          if ((await info(c)).stamp !== check.stamp)
            throw Error(t("검증 중 파일이 바뀌었습니다", "Stale review"));
          const result = verdict(last);
          if (!failure && last?.succeeded && result?.decision === "pass") {
            f.checked = check.command === "node --test" ? result.check?.ok === true : !!check.command;
            if (!f.checked)
              throw Error(
                check.command
                  ? t("테스트 실패 · 반영 차단", "Tests failed")
                  : t(
                      "테스트 명령을 찾지 못했습니다. 고급 도구에서 확인하세요.",
                      "No tests found. Open advanced tools.",
                    ),
              );
            f.stamp = check.stamp;
            break;
          }
          if (result?.decision === "revise" && f.auto && f.fixes < 2 && check.command) {
            f.fixes++;
            stage = "build";
            request =
              "Fix only this independently verified defect within the original goal. Keep tests intact. Never commit or push. Review data: " +
              result.text;
            continue;
          }
          if (!check.command)
            throw Error(
              t(
                "테스트를 찾지 못해 반영을 보류했어요. 테스트를 추가하고 다시 검증하세요.",
                "No tests found. Add tests before applying.",
              ),
            );
          if (result?.decision === "pass" && failure)
            throw Error(
              t("테스트 실패 또는 변경 감지 · 다시 검증하세요.", "Check failed or copy changed. Recheck."),
            );
          throw Error(result?.text || failure || t("검증 보류", "Review blocked"));
        }
        if (failure || !last?.succeeded) throw Error(failure || t("실행 중단", "Interrupted"));
        if (question(last) !== undefined) {
          throw Error(question(last) || t("추가 정보를 입력하세요", "Provide clarification"));
        }
        if (stage === "plan") {
          if ((await info(c)).stamp !== first.stamp)
            throw Error(t("설계 중 파일이 바뀌었습니다", "Files changed while planning"));
          stage = "build";
          request =
            "Implement the original user goal now. Planning is finished. Preserve user changes and tests. Do not commit or push.";
        } else if (f.auto && f.verify) {
          stage = "verify";
          request = "";
        } else break;
      }
      patch(path, { problem: undefined });
    } catch (e) {
      f.paused = true;
      patch(path, { problem: stop.current.has(path) ? pause : String(e).replace(/^Error: /, "") });
    } finally {
      save(c);
      busy.current.delete(path);
      stop.current.delete(path);
      patch(path, { running: false, status: undefined, engine: undefined, stage: f.stage });
      void ws.refreshRepos();
    }
  }

  async function start(repo: RepoState, choice: Choice, goal: string, show: (path: string) => void) {
    if (creatingRef.current || !goal.trim()) return;
    creatingRef.current = true;
    setCreating(true);
    setError("");
    try {
      const base = (await api().listRepos())
        .find((r) => r.path === repo.path)
        ?.worktrees.find((w) => w.isMain);
      const id = "v3-" + crypto.randomUUID().slice(0, 12);
      let branch = "fanout/" + id + "/team",
        path: string,
        start: string,
        baseName: string;
      if (repo.isGit) {
        if (!base?.head || !base.branch || (await api().gitStatus(base.path)).length)
          throw Error(
            t(
              "원본에서 변경 사항을 커밋한 후 다시 시도하세요. 기존 작업은 유지됩니다.",
              "Commit changes in the original before starting.",
            ),
          );
        path = (await api().createWorktree({ repoPath: repo.path, branchName: branch, baseRef: base.head }))
          .createdPath;
        start = base.head;
        baseName = base.branch;
      } else {
        const tree = await api().createFolderTeam?.(repo.path);
        if (!tree) throw Error(t("폴더 사본을 만들 수 없습니다", "Cannot copy folder"));
        path = tree.path;
        branch = tree.branch;
        start = tree.head;
        baseName = "original";
      }
      const stage = choice.auto ? "plan" : "build";
      const c: Copy = {
        root: repo.path,
        path,
        branch,
        base: baseName,
        start,
        time: Date.now(),
        label: "Manta",
        flow: { ...choice, plan: choice.auto ? choice.plan : "", id, stage, updated: Date.now(), fixes: 0 },
      };
      save(c);
      patch(path, { goal, running: true, stage, history: [] });
      show(path);
      void ws.refreshRepos();
      const brief = repo.isGit
        ? goal
        : goal +
          "\n\n[Manta · folder] Private source snapshot, not the entire original. Leave hidden files, data and omitted assets alone. For code without tests add a small root *.test.cjs or test_*.py if appropriate. Do not commit.";
      const request = choice.auto
        ? brief +
          divider +
          " If blocked on a user decision reply only MANTA_QUESTION: followed by one question. Plan only in this first turn. Read files, state acceptance criteria and next steps. Do not edit. A separate worker will implement, then a separate reviewer will check the user goal."
        : brief;
      void execute(c, stage, choice[stage], request, true);
    } catch (e) {
      setError(String(e));
    } finally {
      setCreating(false);
      creatingRef.current = false;
    }
  }
  async function replace(c: Copy, stage: Stage, target: string, message: string) {
    const running = activity[c.path]?.running;
    if (running) {
      await interrupt(c);
      for (let i = 0; i < 100; i++) {
        if (
          !busy.current.has(c.path) &&
          !((await invoke(c.path, "status", c.flow.id)) as { running: boolean }).running
        )
          break;
        await sleep(250);
      }
      if (
        busy.current.has(c.path) ||
        ((await invoke(c.path, "status", c.flow.id)) as { running: boolean }).running
      )
        throw Error(t("기존 AI가 아직 종료되지 않았습니다", "Previous worker is still active"));
    }
    const cur = latest.current.get(c.path) ?? c;
    if (cur.flow.stage !== stage && running) {
      throw Error(t("단계가 변경되었습니다. 다시 확인하세요", "Stage changed"));
    }
    if (!running && cur.flow.stage === "plan" && stage !== "plan") {
      save({ ...cur, flow: { ...cur.flow, [stage]: target } });
      return;
    }
    if (!running && stage === "verify" && cur.flow.stage === "build" && cur.flow.paused) {
      save({ ...cur, flow: { ...cur.flow, verify: target } });
      return;
    }
    const next = { ...cur, flow: { ...cur.flow, [stage]: target } };
    if (stage === "build" && next.flow.verify === target) {
      next.flow.verify = tools.some((w) => w.engine === cur.flow.build && allowed(w, "verify"))
        ? cur.flow.build
        : "";
    }
    save(next);
    await execute(next, stage, target, message, false, !!running);
  }

  async function apply(c: Copy, restore = false) {
    if (busy.current.has(c.path)) return;
    busy.current.add(c.path);
    try {
      if (c.branch.startsWith("fanout/folder-")) throw Error("Use the folder file review");
      if (restore && c.undo && !c.restored) {
        await api().undoMerge(c.undo);
        save({ ...c, restored: Date.now() });
      } else {
        const base = (await api().listRepos())
          .find((r) => r.path === c.root)
          ?.worktrees.find((w) => w.isMain);
        const current = await info(c);
        const last = (await read(c)).at(-1);
        if (
          !editsAllowed(c, activity[c.path] ?? {}) ||
          current.stamp !== c.flow.stamp ||
          current.branch !== c.branch ||
          !last?.review ||
          !last.succeeded ||
          last.number !== activity[c.path]?.history?.at(-1)?.number ||
          base?.head !== c.start ||
          base.branch !== c.base ||
          (await api().gitStatus(base.path)).length
        )
          throw Error(
            t("원본 또는 작업본이 변경되었습니다. 다시 검증하세요.", "Base or copy changed. Recheck."),
          );
        const msg = "Manta " + c.flow.id;
        await api().gitStage(c.path);
        await api().gitCommit(c.path, msg);
        const result = await api().mergeWorktree(c.path, "no-ff", msg, false);
        if (!result.merged || !result.mergedHead || !result.preMergeHead)
          throw Error(t("반영 충돌 · 사본을 보존했습니다", "Conflict · copy kept"));
        save({
          ...c,
          applied: Date.now(),
          undo: {
            repoPath: c.root,
            base: c.base,
            branch: c.branch,
            preMergeHead: result.preMergeHead,
            mergedHead: result.mergedHead,
          },
        });
      }
    } finally {
      busy.current.delete(c.path);
      void ws.refreshRepos();
    }
  }
  return {
    copies,
    activity,
    tools,
    scanTools,
    error,
    setError,
    start,
    creating,
    sync,
    execute,
    interrupt,
    replace,
    apply,
  };
}
export type Controller = ReturnType<typeof useFlow>;
