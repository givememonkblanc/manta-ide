import { useEffect, useRef, useState } from "react";
import type { FanoutGroup } from "../../../shared/fanout";
import { applySelection, combine, readable } from "../../../shared/selectiveMerge";
import { threeWay, toggleSafe, type MergeReview } from "../../../shared/threeWay";
import { useWork } from "../studio/Work";
import { invalidateCheck, lastCommand } from "../studio/checkHistory";
import { MergeConflict } from "./MergeConflict";
import { useLang } from "../../i18n";

import { verifySelection } from "../../../shared/verifiedSelection";
import { formatDuration, type CheckResult } from "../../../shared/check";

interface Props {
  initialSource?: string;
  initialTarget?: string;
  initialFile?: string;
  standalone?: boolean;
  command: string;
  onCommand: (command: string) => void;
  onVerified: (target: string, result?: CheckResult) => void;
  group: FanoutGroup;
  onChanged: () => void;
  onBack: () => void;
}

export function SelectiveMerge({ group, initialSource, initialTarget, initialFile, standalone, command, onCommand, onVerified, onChanged, onBack }: Props) {
  const work=useWork();
  const [saved,setSaved]=useState<"checks"|"report">();
  const ko = useLang() === "ko";
  const t = (en: string, kr: string) => ko ? kr : en;
  const choices = group.members.map(m => ({ path: m.worktree.path, name: m.agentId }));
  if (!choices.some(c => c.path === group.repoPath)) {
    choices.push({ path: group.repoPath, name: t("Repository root", "기본 작업 폴더") });
  }
  const [source, setSource] = useState(initialSource ?? choices[0].path);
  const [target, setTarget] = useState(initialTarget ?? choices.find(c => c.path !== source)?.path ?? "");
  const [paths, setPaths] = useState<string[]>([]);
  const [path, setPath] = useState("");
  const [review, setReview] = useState<MergeReview | null>(null);
  const [selected, setSelected] = useState(new Set<number>());
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [report, setReport] = useState("");
  const [recovery, setRecovery] = useState<string | null>(null);
  const commandEdited=useRef(false);
  const [checking, setChecking] = useState(false);
  const clear = () => {
    setSaved(undefined);
    setReport("");
    setRecovery(null);
    setReview(null);
    setSelected(new Set());
    setPreview(false);
    setNotice("");
  };

  useEffect(() => {
    let live = true;
    setPaths([]);
    setPath("");
    if (!target || target === source) return;
    const list = async (root: string) => {
      const summary = await window.ide.gitBranchSummary(root);
      const committed = summary ? await window.ide.gitBranchChanges(root, summary.base) : [];
      return [...committed, ...await window.ide.gitStatus(root)].map(c => c.path);
    };
    void Promise.all([list(source), list(target)]).then(files => {
      if (!live) return;
      const options = Array.from(new Set(files.flat())).filter(p =>
        !/(^|[\\/])(?:\.git|\.\.)([\\/]|$)/i.test(p) && !p.includes(":"),
      ).sort();
      setPaths(options);
      setPath(initialFile && options.includes(initialFile) ? initialFile : options[0] ?? "");
    }).catch(e => live && setNotice(String(e)));
    return () => { live = false; };
  }, [source, target, initialFile]);

  const read = () => Promise.all([target, source].map(root => window.ide.readFile(root, path)));
  const ancestor = () => window.ide.gitMergeBaseFile(source, target, path);
  const inspect = async () => {
    clear();
    setBusy(true);
    try {
      const [[a, b], base] = await Promise.all([read(), ancestor()]);
      if (!readable(a) || !readable(b)) {
        setNotice(t("Only complete UTF-8 text is supported.", "UTF-8 텍스트 전체를 읽을 수 있어야 합니다."));
        return;
      }
      const result = threeWay(base, a.content, b.content);
      if (!result) setNotice(t("Too many differences to review safely.", "변경량이 너무 많아 비교할 수 없습니다."));
      else if (!result.edits.length) setNotice(t("No incoming changes left.", "새로 가져올 변경이 없습니다."));
      else setReview(result);
    } catch (e) {
      setNotice(t("Check the worktree files and common base. ", "두 작업본의 파일과 공통 시작본을 확인하세요. ") + String(e));
    } finally { setBusy(false); }
  };

  useEffect(()=>{
    if(path && source!==target) void inspect();
  },[path]);
  useEffect(()=>{
    if(!target || !preview) return;
    commandEdited.current=false;
    let live=true;
    void window.ide.listTasks(target).then(tasks=>{
      const choice=tasks.find(o=>/^(?:(?:cargo|make) )?test$/i.test(o.name)) ??
        tasks.find(o=>/^(?:(?:cargo|make) )?(check|build)$/i.test(o.name));
      if(live && !commandEdited.current && (!command || (/^(npm|bun|pnpm|yarn) run [a-z0-9:_-]+$/i.test(command) && !tasks.some(o=>o.command===command)))) onCommand(choice?.command ?? "");
    }).catch(()=>{});
    return ()=>{live=false;};
  },[target,preview]);

  const save = async (verify = false) => {
    if (!review || busy) return;
    setBusy(true);
    try {
      if (await ancestor() !== review.base) {
        clear();
        setNotice(t("Merge base changed. Compare again.", "공통 시작본이 바뀌었습니다. 다시 비교하세요."));
        return;
      }
      const write = (text: string) => window.ide.writeFile(target, path, text);
      const applied=(result?:CheckResult)=>{
        work.applied(target,{file:path,source:{kind:"tree",id:source,name:choices.find(c=>c.path===source)?.name ?? source}},
          result?{command:command.trim(),result}:undefined);
        setSaved(result?"report":"checks");
      };
      if (verify) {
        setChecking(true);
        const outcome = await verifySelection({
          review, selected, write,
          readTarget: () => window.ide.readFile(target, path),
          readSource: () => window.ide.readFile(source, path),
          run: () => window.ide.runCheck(target, command.trim()),
        });
        clear();
        const messages = {
          oversize: t("Result exceeds the 256 KiB verification limit. Nothing written.", "결과가 256KiB를 넘어 저장하지 않았습니다."),
          stale: t("Files changed. Compare again.", "파일이 바뀌었습니다. 다시 비교하세요."),
          passed: t("Check passed. Changes kept without staging.", "검사 통과 · 변경을 유지했습니다. 스테이징하지 않았습니다."),
          restored: t("Check failed. Original file restored.", "검사 실패 · 병합 전 파일을 복원했습니다."),
          changed: t("File changed during the check. Left untouched.", "검사 중 파일이 변경되어 덮어쓰지 않았습니다."),
          restoreError: t("Could not confirm file state. Review the original below.", "파일 상태를 확인하지 못했습니다. 아래 원본을 확인하세요."),
        };
        setNotice(messages[outcome.kind] + " · " + path);
        if ("result" in outcome) {
          const r = outcome.result;
          const status = r.timedOut ? t("Time limit exceeded", "시간 초과") : "exit " + (r.exitCode ?? "?");
          setReport([status + " · " + formatDuration(r.durationMs), r.output, outcome.detail].filter(Boolean).join("\n"));
          if (outcome.kind === "changed" || outcome.kind === "restoreError") setRecovery(review.target);
          if (outcome.kind==="passed") applied(r);
          else invalidateCheck(target);
          onVerified(target, outcome.kind === "passed" ? r : undefined);
          onChanged();
        }
        return;
      }
      const ok = await applySelection(review, selected, read, write);
      clear();
      if (ok) {
        applied();
        onVerified(target);
        setNotice(targetName+" · "+path+t(" saved locally, without staging.", "에 선택한 변경을 저장했습니다. 아직 커밋하지 않았습니다."));
        onChanged();
      } else setNotice(t("Files changed or nothing to apply. Compare again.", "파일이 바뀌었거나 적용할 내용이 없습니다. 다시 비교하세요."));
    } catch (e) {
      setNotice(String(e));
    } finally { setBusy(false); setChecking(false); }
  };

  const targetName = choices.find(c => c.path === target)?.name;
  return (
    <div className="pick-panel">
      <div className="compare-head">
        <button className="preset-btn" disabled={busy} onClick={onBack}>← {standalone ? t("Back","돌아가기") : t("Results", "결과 비교")}</button>
        <h3>{t("Pick changes", "선택 병합")} · {group.group}</h3>
        <span>{selected.size} / {review?.edits.length ?? 0}</span>
      </div>
      <div className="pick-controls">
        <label>{t("Take from", "가져올 작업본")}
          <select disabled={busy} value={source} onChange={e => {
            clear();
            if (e.target.value === target) {setTarget(source);onCommand(lastCommand(source));}
            setSource(e.target.value);
          }}>{choices.map(c => <option key={c.path} value={c.path}>{c.name}</option>)}</select>
        </label>
        <label>{t("Write to", "저장할 작업본")}
          <select disabled={busy} value={target} onChange={e => { clear(); setTarget(e.target.value); onCommand(lastCommand(e.target.value)); }}>
            {choices.filter(c => c.path !== source).map(c => <option key={c.path} value={c.path}>{c.name}</option>)}
          </select>
        </label>
        <label>{t("Changed file", "변경 파일")}
          <select disabled={busy} value={path} onChange={e => { clear(); setPath(e.target.value); }}>
            {paths.map(p => <option key={p}>{p}</option>)}
          </select>
        </label>
        <button className="preset-btn" disabled={busy || !path || source === target} onClick={inspect}>
          {t("Compare file", "파일 비교")}
        </button>
      </div>
      <small>{t("Three-way merge · Only incoming edits are shown. Conflicts keep the current version by default.", "3-way 병합 · 가져올 작업본이 바꾼 부분만 표시합니다. 충돌은 기본적으로 현재 내용을 유지합니다.")}</small>
      {notice && <div role="status" className="compare-banner">{notice}
        {saved && <button className="preset-btn primary" disabled={busy} onClick={()=>work.inspect(target,saved)}>
          {saved==="report"?t("View work report","작업 보고서 보기"):t("Check merged work","병합 결과 검사")} →</button>}
      </div>}
      <div className="pick-scroll">
        {report && <pre className="compare-check-output">{report}</pre>}
        {recovery !== null && <details open>
          <summary>{t("Original before merge", "병합 전 원본")}</summary>
          <pre>{recovery}</pre>
        </details>}
        {!review && !notice && <p>{busy?t("Comparing…","비교 중…"):paths.length ? t("Choose a file present in both worktrees.", "두 작업본에 공통으로 있는 파일을 선택하세요.") : t("No changed files available.", "비교할 변경 파일이 없습니다.")}</p>}
        {review && (preview ? <>
          {review.edits.map((edit,i)=>selected.has(i) && <div className="pick-edit" key={i}>
            <span>✓</span><span>L{edit.at+1}</span>
            <pre>{edit.before.join("") || t("(insert)","(추가)")}</pre>
            <pre>{edit.after.join("") || t("(delete)","(삭제)")}</pre>
          </div>)}
          <details><summary>{t("Full result","전체 파일 보기")}</summary>
            <pre>{combine(review, selected) || t("(empty file)", "(빈 파일)")}</pre></details>
        </> :
          review.edits.map((edit, i) => edit.conflict !== undefined ?
            <MergeConflict key={i} edit={edit} disabled={busy} ko={ko} incoming={selected.has(i)}
              choose={incoming => {
                const next = new Set(selected);
                if (incoming) next.add(i); else next.delete(i);
                setSelected(next);
              }}/> : (
            <label key={i} className="pick-edit">
              <input type="checkbox" disabled={busy} checked={selected.has(i)} onChange={() => {
                const next = new Set(selected);
                if (!next.delete(i)) next.add(i);
                setSelected(next);
              }} />
              <span>L{edit.at + 1}</span>
              <pre>{edit.before.join("") || t("(insert)", "(추가)")}</pre>
              <pre>{edit.after.join("") || t("(delete)", "(삭제)")}</pre>
            </label>
          )))}
      </div>
      {preview && <>
        <label className="compare-check-bar">
          {t("Check command", "검사 명령")}
          <input className="compare-check-input" value={command} disabled={busy}
            spellCheck={false} onChange={e => {commandEdited.current=true;onCommand(e.target.value);}} />
        </label>
        <small>{t("Run a trusted command in the target. Failure restores only this file, unless it changed during the check.",
          "대상에서 신뢰하는 명령만 실행하세요. 실패하면 이 파일만 복원합니다. 검사 중 추가 수정은 덮어쓰지 않습니다.")}</small>
      </>}
      {review && <div className="compare-head">
        {!preview && review.edits.length > review.conflicts &&
          <button className="preset-btn" disabled={busy} onClick={()=>setSelected(toggleSafe(review,selected))}>{review.edits.every((e,i)=>e.conflict!==undefined||selected.has(i))?
            t("Deselect","선택 해제"):review.conflicts?t("Select safe","충돌 제외 선택"):t("Select all","전체 선택")}</button>}
        {review.conflicts > 0 && <strong>{t("Conflicts","충돌")} {review.conflicts}</strong>}
        <span>{preview ? target + "/" + path : t("Left: current target → Right: incoming", "왼쪽은 현재 내용, 오른쪽은 가져올 내용입니다.")}</span>
        {preview && <button className="preset-btn" disabled={busy} onClick={() => setPreview(false)}>{t("Back", "선택 수정")}</button>}
        <button className={preview ? "preset-btn" : "preset-btn primary"} disabled={busy || !selected.size}
          onClick={() => preview ? void save() : setPreview(true)}>
          {preview ? t("Apply only", "적용만") : t("Preview result", "결과 미리보기")}
        </button>
        {preview && <button className="preset-btn primary" disabled={busy || !command.trim() || !selected.size}
          onClick={() => void save(true)}>
          {checking ? t("Checking…", "검사 중…") : t("Apply & check · ", "적용 후 검사 · ") + targetName}
        </button>}
      </div>}
    </div>
  );
}
