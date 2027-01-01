import type { MergeEdit } from "../../../shared/threeWay";

type Props = {
  edit: MergeEdit;
  ko: boolean;
  incoming: boolean;
  disabled: boolean;
  choose: (incoming: boolean) => void;
};

export function MergeConflict({edit, ko, incoming, disabled, choose}: Props) {
  const t = (en: string, kr: string) => ko ? kr : en;
  const empty = t("(no lines)", "(내용 없음)");
  return <section className="merge-conflict">
    <strong>{t("Conflict","충돌")} · L{edit.at+1}</strong>
    <details>
      <summary>{t("Common base","공통 시작본")}</summary>
      <pre>{edit.conflict?.join("") || empty}</pre>
    </details>
    <div role="group" aria-label={t("Resolve conflict at line ","충돌 해결 · 줄 ")+(edit.at+1)}>
      <button type="button" disabled={disabled} aria-pressed={!incoming} onClick={()=>choose(false)}>
        {t("Keep current","현재 내용 유지")}
      </button>
      <button type="button" disabled={disabled} aria-pressed={incoming} onClick={()=>choose(true)}>
        {t("Take incoming","가져올 내용 사용")}
      </button>
    </div>
    <small>{t("Current","현재")}</small><pre data-picked={!incoming}>{edit.before.join("") || empty}</pre>
    <small>{t("Incoming","가져올 내용")}</small><pre data-picked={incoming}>{edit.after.join("") || empty}</pre>
  </section>;
}
