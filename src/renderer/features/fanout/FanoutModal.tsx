import { useEffect, useMemo, useState } from "react";

import { slugify, uniqueGroupName } from "../../../shared/fanout";
import type { RepoState } from "../../../shared/types";
import { useLang, useStrings } from "../../i18n";
import { DEFAULT_FANOUT_SELECTION, FANOUT_AGENTS } from "./agents";
import { runFanout } from "./runFanout";

interface FanoutModalProps {
  repo: RepoState;
  initialPrompt?: string;
  brief?:string;
  onClose: () => void;
  /** Called once worktrees exist and agents were started (even if some agents failed). */
  onLaunched: (group: string) => void;
}

export function FanoutModal({ repo, initialPrompt, brief, onClose, onLaunched }: FanoutModalProps) {
  const tr = useStrings();
  const ko=useLang()==="ko";
  const [prompt, setPrompt] = useState(initialPrompt ?? "");
  const [assignments,setAssignments] = useState<Record<string,string>>({});
  const [selected, setSelected] = useState<string[]>(DEFAULT_FANOUT_SELECTION);
  const [baseRef, setBaseRef] = useState("HEAD");
  const [branches, setBranches] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  useEffect(() => {
    void window.ide
      .listBranches(repo.path)
      .then((list) => {
        setBranches(list);
        if (list.includes("main")) setBaseRef("main");
      })
      .catch(() => setBranches([]));
  }, [repo.path]);

  const group = useMemo(
    () => uniqueGroupName(slugify(prompt), branches),
    [prompt, branches],
  );
  const agents = FANOUT_AGENTS.filter((a) => selected.includes(a.id));
  const running = progress !== null;
  const canSubmit = prompt.trim().length > 0 && agents.length >= 2 && !running;

  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setErrors([]);
    setProgress({ done: 0, total: agents.length });
    const outcomes = await runFanout(
      window.ide,
      { repoPath: repo.path, baseRef, group, prompt:prompt.trim(), brief, assignments, agents },
      { onProgress: (done, total) => setProgress({ done, total }) },
    );
    const failed = outcomes.filter((o) => o.error);
    if (failed.length === outcomes.length) {
      setErrors(failed.map((o) => `${tr.fanoutAgentLabel(o.agent.label)}: ${o.error}`));
      setProgress(null);
      return;
    }
    if (failed.length > 0) {
      // Keep going: the successful agents are running. Failures are listed in the compare view.
      window.alert(
        `${tr.fanoutStartedSome(outcomes.length - failed.length, outcomes.length)}\n` +
          failed.map((o) => `${tr.fanoutAgentLabel(o.agent.label)}: ${o.error}`).join("\n"),
      );
    }
    onLaunched(group);
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <form
        className="modal-card fanout-modal"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => void handleSubmit(e)}
      >
        <h3>{tr.fanoutHeading} — {repo.name}</h3>
        <p style={{ margin: 0, color: "var(--ink-muted)", lineHeight: 1.5 }}>
          {tr.fanoutIntro}
        </p>
        <div className="field">
          <label>{tr.prompt}</label>
          {brief && <details><summary>＋ {ko?"프로젝트 지침 포함":"Project brief included"}</summary><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",maxHeight:110,overflow:"auto"}}>{brief}</pre></details>}
          <textarea
            autoFocus
            rows={4}
            placeholder={tr.fanoutPromptPlaceholder}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>
        <div className="field">
          <label>{tr.agentsPickTwo}</label>
          <div className="fanout-agents">
            {FANOUT_AGENTS.map((a) => (
              <label key={a.id} className="checkbox-row">
                <input
                  type="checkbox"
                  checked={selected.includes(a.id)}
                  onChange={() => toggle(a.id)}
                />
                <span>{tr.fanoutAgentLabel(a.label)}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="field">
          <details>
            <summary>{ko?"에이전트별 추가 지시":"Individual assignments"} · {agents.filter(a=>assignments[a.id]?.trim()).length}</summary>
            {agents.map(a=><div key={a.id} className="field">
              <label htmlFor={"assignment-"+a.id}>{tr.fanoutAgentLabel(a.label)}</label>
              <textarea id={"assignment-"+a.id} rows={2} maxLength={2000} disabled={running} value={assignments[a.id] ?? ""}
                placeholder={ko?"예) UI만 수정하고 인증 코드는 유지하세요.":"e.g. Only change the UI. Preserve authentication."}
                onChange={e=>setAssignments({...assignments,[a.id]:e.target.value})}/>
            </div>)}
          </details>
        </div>
        <div className="field">
          <label>{tr.baseRef}</label>
          <select value={baseRef} onChange={(e) => setBaseRef(e.target.value)}>
            <option value="HEAD">{tr.headCurrent}</option>
            {branches
              .filter((b) => !b.startsWith("fanout/"))
              .map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
          </select>
        </div>
        <div className="modal-hint">
          → {tr.fanoutWorktrees(agents.length)}: fanout/{group}/…
        </div>
        {errors.map((msg) => (
          <div key={msg} className="error-banner">
            {msg}
          </div>
        ))}
        <div className="modal-actions">
          <button type="button" className="preset-btn" onClick={onClose} disabled={running}>
            {tr.cancel}
          </button>
          <button type="submit" className="preset-btn primary" disabled={!canSubmit}>
            {running ? tr.fanoutStarting(progress.done, progress.total) : tr.fanOutTo(agents.length)}
          </button>
        </div>
      </form>
    </div>
  );
}
