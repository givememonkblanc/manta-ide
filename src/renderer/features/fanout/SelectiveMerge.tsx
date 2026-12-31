import { useEffect, useState } from "react";
import type { FanoutGroup } from "../../../shared/fanout";
import { applySelection, combine, compareText, readable, type Review } from "../../../shared/selectiveMerge";
import { useLang } from "../../i18n";

interface Props {
  group: FanoutGroup;
  onChanged: () => void;
  onBack: () => void;
}

export function SelectiveMerge({ group, onChanged, onBack }: Props) {
  const ko = useLang() === "ko";
  const t = (en: string, kr: string) => ko ? kr : en;
  const choices = group.members.map(m => ({ path: m.worktree.path, name: m.agentId }));
  if (!choices.some(c => c.path === group.repoPath)) {
    choices.push({ path: group.repoPath, name: t("Repository root", "기본 작업 폴더") });
  }
  const [source, setSource] = useState(choices[0].path);
  const [target, setTarget] = useState(choices[1]?.path ?? "");
  const [paths, setPaths] = useState<string[]>([]);
  const [path, setPath] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [selected, setSelected] = useState(new Set<number>());
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const clear = () => {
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
      setPath(options[0] ?? "");
    }).catch(e => live && setNotice(String(e)));
    return () => { live = false; };
  }, [source, target]);

  const read = () => Promise.all([target, source].map(root => window.ide.readFile(root, path)));
  const inspect = async () => {
    clear();
    setBusy(true);
    try {
      const [a, b] = await read();
      if (!readable(a) || !readable(b)) {
        setNotice(t("Only complete UTF-8 text is supported.", "UTF-8 텍스트 전체를 읽을 수 있어야 합니다."));
        return;
      }
      const result = compareText(a.content, b.content);
      if (!result) setNotice(t("Too many differences to review safely.", "변경량이 너무 많아 비교할 수 없습니다."));
      else if (!result.edits.length) setNotice(t("No text differences.", "내용이 같습니다."));
      else setReview(result);
    } catch (e) {
      setNotice(t("The file must exist in both worktrees. ", "두 작업 폴더에 모두 있는 파일을 선택하세요. ") + String(e));
    } finally { setBusy(false); }
  };

  const save = async () => {
    if (!review || busy) return;
    setBusy(true);
    try {
      const ok = await applySelection(review, selected, read, text => window.ide.writeFile(target, path, text));
      clear();
      if (ok) {
        setNotice(t("Saved without staging. ", "스테이징 없이 저장했습니다. ") + path);
        onChanged();
      } else setNotice(t("Files changed or nothing to apply. Compare again.", "파일이 바뀌었거나 적용할 내용이 없습니다. 다시 비교하세요."));
    } catch (e) {
      setNotice(String(e));
    } finally { setBusy(false); }
  };

  const targetName = choices.find(c => c.path === target)?.name;
  return (
    <div className="pick-panel">
      <div className="compare-head">
        <button className="preset-btn" disabled={busy} onClick={onBack}>← {t("Results", "결과 비교")}</button>
        <h3>{t("Pick changes", "선택 병합")} · {group.group}</h3>
        <span>{selected.size} / {review?.edits.length ?? 0}</span>
      </div>
      <div className="pick-controls">
        <label>{t("Take from", "가져올 작업본")}
          <select disabled={busy} value={source} onChange={e => {
            clear();
            if (e.target.value === target) setTarget(source);
            setSource(e.target.value);
          }}>{choices.map(c => <option key={c.path} value={c.path}>{c.name}</option>)}</select>
        </label>
        <label>{t("Write to", "저장할 작업본")}
          <select disabled={busy} value={target} onChange={e => { clear(); setTarget(e.target.value); }}>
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
      <small>{t("Only checked edits replace target lines. Unchecked lines stay as they are.", "체크한 부분만 대상 파일에 반영합니다. 선택하지 않은 줄은 그대로 유지합니다.")}</small>
      {notice && <div role="status" className="compare-banner">{notice}</div>}
      <div className="pick-scroll">
        {!review && !notice && <p>{paths.length ? t("Choose a file present in both worktrees.", "두 작업본에 공통으로 있는 파일을 선택하세요.") : t("No changed files available.", "비교할 변경 파일이 없습니다.")}</p>}
        {review && (preview ? <pre>{combine(review, selected) || t("(empty file)", "(빈 파일)")}</pre> :
          review.edits.map((edit, i) => (
            <label key={i} className="pick-edit">
              <input type="checkbox" checked={selected.has(i)} onChange={() => {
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
      {review && <div className="compare-head">
        <span>{preview ? target + "/" + path : t("Left: current target → Right: incoming", "왼쪽은 현재 내용, 오른쪽은 가져올 내용입니다.")}</span>
        {preview && <button className="preset-btn" disabled={busy} onClick={() => setPreview(false)}>{t("Back", "선택 수정")}</button>}
        <button className="preset-btn primary" disabled={busy || !selected.size}
          onClick={() => preview ? void save() : setPreview(true)}>
          {preview ? t("Apply to ", "적용 대상 · ") + targetName : t("Preview result", "결과 미리보기")}
        </button>
      </div>}
    </div>
  );
}
