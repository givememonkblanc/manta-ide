import { startChecks } from "./schedule";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Activity, AlarmClock, CheckCircle2, Command, FileSearch, FolderGit2, GitCompareArrows,
  Layers3, Monitor, Moon, PanelLeft, PanelRight, Puzzle, Settings2, Sun, X,
} from "lucide-react";
import type { FanoutGroup } from "../../../shared/fanout";
import { runProjectCheck } from "../studio/checkHistory";
import { checkPassed, formatDuration } from "../../../shared/check";
import { useLang } from "../../i18n";
import { parsePack, type Pack, type Theme } from "./preferences";

type Panel = "groups" | "settings" | "schedule" | "packs";
interface Props {
  basic?: boolean;
  groups: FanoutGroup[];
  root: string | null;
  head?: string;
  git: boolean;
  sidebar: boolean;
  inspector: boolean;
  toggleSidebar: () => void;
  toggleInspector: () => void;
  openCommands: () => void;
  search: () => void;
  compare: (group: FanoutGroup) => void;
  create: () => void;
  reset: () => void;
  env: () => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  pack: Pack | null;
  setPack: (pack: Pack | null) => void;
  openFolder: () => void;
  showBrand: boolean;
  onSchedule: (active: boolean) => void;
}

export function Sheet({ title, close, children, locked }: { locked?: boolean; title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="desk-sheet" aria-label={title} onCancel={e => { e.preventDefault(); close(); }}>
      <header><h2>{title}</h2><button disabled={locked} className="icon-btn" aria-label={useLang() === "ko" ? "닫기" : "Close"} onClick={close}><X size={18}/></button></header>
      {children}
    </dialog>
  );
}

export function DeskRail(p: Props) {
  const ko = useLang() === "ko";
  const t = (en: string, kr: string) => ko ? kr : en;
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState("");
  const [command, setCommand] = useState("");
  const [interval, setIntervalMinutes] = useState(15);
  const [job, setJob] = useState<{ root: string; head:string; command: string; minutes: number } | null>(null);
  const [runs, setRuns] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const title = {
    groups: t("Compare agents", "에이전트 비교"),
    settings: t("Workspace settings", "작업 공간 설정"),
    schedule: t("Scheduled checks", "반복 검사"),
    packs: t("Saved chat prompts", "자주 쓰는 채팅 문구"),
  };
  const close = () => { setPanel(null); setError(""); };
  useEffect(() => {
    if (!job) return;
    let live = true;
    const tick = async () => {
      setBusy(true);
      let message;
      try {
        const r = await runProjectCheck(job.root, job.head, job.command);
        message = (r.timedOut ? t("Timeout", "시간 초과") : checkPassed(r) ? t("Passed", "통과") : t("Failed", "실패")) +
          " · " + formatDuration(r.durationMs) + "\n" + r.output.slice(-1500);
      } catch (e) { message = String(e); }
      setBusy(false);
      if (live) setRuns(prev => [new Date().toLocaleTimeString() + " · " + message, ...prev].slice(0, 8));
    };
    const stop = startChecks(tick, job.minutes * 60000);
    return () => { live = false; stop(); };
  }, [job]);
  const icon = (label: string, glyph: ReactNode, click: () => void, active = false, disabled = false) =>
    <button type="button" className={"desk-icon" + (active ? " selected" : "")} title={label}
      aria-label={label} disabled={disabled} onClick={click}>{glyph}</button>;
  return (
    <>
      <nav className="desk-rail" aria-label={t("Workspace", "작업 공간")}>
        {p.showBrand && <img src="./manta-icon.png" alt="Manta"/>}
        {icon(t("Projects", "프로젝트") + " · Ctrl+Shift+B", <FolderGit2/>, p.toggleSidebar, p.sidebar)}
        {icon(t("Search text", "본문 검색") + " · Ctrl+Shift+F", <FileSearch/>, p.search, false, !p.root)}
        {icon(title.groups, <GitCompareArrows/>, () => setPanel("groups"), panel === "groups")}
        {icon(title.schedule, <AlarmClock/>, () => setPanel("schedule"), !!job)}
        {!p.basic && icon(title.packs, <Puzzle/>, () => setPanel("packs"), !!p.pack)}
        <span className="desk-fill"/>
        {icon(t("Commands", "명령 팔레트") + " · Ctrl+K", <Command/>, p.openCommands)}
        {icon(t("Inspector", "검토 패널") + " · Ctrl+Shift+I", <PanelRight/>, p.toggleInspector, p.inspector, !p.root)}
        {icon(title.settings, <Settings2/>, () => setPanel("settings"))}
      </nav>
      {panel && <Sheet title={title[panel]} close={close}>
        {panel === "groups" && <>
          <p>{t("Run one check across worktrees, then select edits to verify together.", "작업본마다 같은 검사를 실행하고 필요한 변경만 골라 다시 검증하세요.")}</p>
          {p.groups.map(g => <button className="desk-item" key={g.repoPath + "/" + g.group}
            onClick={() => { close(); p.compare(g); }}>
            <Layers3 size={18}/><span><strong>{g.group}</strong><small>{g.repoPath.split(/[\\/]/).pop()} · {g.members.map(m => m.agentId).join(" / ")}</small></span>
          </button>)}
          <button className="preset-btn primary" onClick={() => { close(); if (p.git) p.create(); else p.openFolder(); }}>
            {p.git ? t("Start parallel work", "여러 에이전트에 작업 맡기기") : t("Open a Git repository", "Git 저장소 열기")}
          </button>
        </>}
        {panel === "settings" && <>
          <h3>{t("Appearance", "화면 테마")}</h3>
          <div className="desk-options">
            {(["system", "light", "dark"] as const).map((mode, i) => {
              const Icon = [Monitor, Sun, Moon][i];
              return <button key={mode} aria-pressed={p.theme === mode} onClick={() => p.setTheme(mode)}>
                <Icon size={17}/>{[t("System", "시스템"), t("Light", "라이트"), t("Dark", "다크")][i]}</button>;
            })}
          </div>
          {p.basic && <button className="desk-item" onClick={()=>setPanel("packs")}><Puzzle size={16}/>{title.packs}</button>}
          <h3>{t("Layout", "화면 구성")}</h3>
          <button className="desk-item" onClick={p.toggleSidebar}><PanelLeft size={16}/>{t("Project sidebar", "프로젝트 사이드바")} {p.sidebar && <CheckCircle2 size={15}/>}</button>
          <button className="desk-item" onClick={p.toggleInspector}><PanelRight size={16}/>{t("Inspector", "검토 패널")} {p.inspector && <CheckCircle2 size={15}/>}</button>
          <button className="preset-btn" onClick={() => { p.reset(); close(); }}>{t("Reset layout", "기본 배치로 복원")}</button>
          <button className="desk-item" onClick={() => { close(); p.env(); }}><Activity size={17}/>{t("Check environment", "개발 환경 진단")}</button>
        </>}
        {panel === "schedule" && <>
          <p>{t("Runs now and repeats while this workspace stays open. Only use trusted commands. Stopping skips future runs.", "지금 실행하고 앱이 열려 있는 동안 반복합니다. 신뢰하는 명령만 입력하세요. 중지하면 다음 실행부터 취소됩니다.")}</p>
          <code>{job?.root ?? p.root ?? t("Open a project first.", "프로젝트를 먼저 여세요.")}</code>
          <input className="compare-check-input" aria-label={t("Command", "검사 명령")} disabled={!!job} placeholder="bun run check" value={command} onChange={e => setCommand(e.target.value)}/>
          <select disabled={!!job} aria-label={t("Frequency", "주기")} value={interval} onChange={e => setIntervalMinutes(Number(e.target.value))}>
            {[5, 15, 30, 60].map(m => <option key={m} value={m}>{m}{t(" minutes", "분마다")}</option>)}
          </select>
          {job ? <button className="preset-btn" onClick={() => { setJob(null); p.onSchedule(false); }}>{t("Stop schedule", "반복 중지")}</button>
            : <button className="preset-btn primary" disabled={!command.trim() || !p.root || busy} onClick={() => {
              setRuns([]); setJob({ root: p.root!, head:p.head ?? "", command: command.trim(), minutes: interval }); p.onSchedule(true);
            }}>{t("Run and repeat", "실행 및 반복")}</button>}
          {busy && <span>{t("Running…", "검사 중…")}</span>}
          {runs.map((r,i) => <pre key={i}>{r}</pre>)}
        </>}
        {panel === "packs" && <>
          <p>{t("Load a local JSON pack. Selecting a prompt adds it to the chat draft for review.", "로컬 JSON 파일에서 문구를 불러옵니다. 선택한 문구는 채팅 초안에 추가되며 직접 전송할 수 있습니다.")}</p>
          <pre>{JSON.stringify({name: t("Review", "리뷰"), prompts: [t("Review this diff", "변경 내용을 검토해 줘")]}, null, 2)}</pre>
          {p.pack && <><strong>{p.pack.name} · {p.pack.prompts.length}</strong>
            <button className="preset-btn" onClick={() => p.setPack(null)}>{t("Remove pack", "확장 제거")}</button></>}
          <input type="file" accept=".json" aria-label={title.packs} onChange={async e => {
            const file = e.currentTarget.files?.[0];
            if (!file) return;
            try {
              if (file.size > 32768) throw new Error();
              p.setPack(parsePack(await file.text())); setError("");
            } catch { setError(t("Check the JSON format and 32 KiB limit.", "JSON 형식과 32KiB 용량 제한을 확인하세요.")); }
          }}/>
          {error && <p role="alert">{error}</p>}
        </>}
      </Sheet>}
    </>
  );
}
