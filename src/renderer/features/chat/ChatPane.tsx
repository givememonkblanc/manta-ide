import { available } from "../agents/workPlan";
import { useEffect, useRef, useState } from "react";
import { GitFork, BookOpen, Beaker, ScanSearch, ArrowUp, ImagePlus, NotebookPen, Plus, Shield, Square, Wrench, X } from "lucide-react";

import type {
  ChatBackendId,
  ChatImageAttachment,
  ChatMode,
  ChatThread,
} from "../../../shared/types";
import { MarkdownBlock } from "./MarkdownBlock";
import { ToolCallCard } from "./ToolCallCard";
import { getStrings, type UiLang } from "../../i18n";
import { enterAction } from "../../lib/enterKey";
import {
  buildContextBlock,
  buildRecordPrompt,
  parseAgentDraft,
  type ThoughtDraft,
  type ThoughtRecord,
} from "../../../shared/thoughts";
import type { ThoughtMeta } from "../../hooks/useThoughts";

interface ChatPaneProps {
  fixDraft?:{path:string;text:string};
  original?:boolean;
  help?: (page:"protect"|"overview"|"checks"|"guide", direct?:()=>void)=>void;
  pack?: import("../desk/preferences").Pack | null;
  projectName?: string;
  onParallel?: (draft: string) => void;
  worktreePath: string | null;
  threads: ChatThread[];
  activeThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  onCreateThread: (backend: ChatBackendId, mode: ChatMode) => void;
  onDeleteThread: (threadId: string) => void;
  onSetMode: (threadId: string, mode: ChatMode) => void;
  onSendMessage: (
    text: string,
    images: ChatImageAttachment[],
    backend: ChatBackendId,
    mode: ChatMode,
    context?: string,
  ) => void | Promise<void>;
  /** Project thought records (oldest first) and how to add one. */
  thoughts?: ThoughtRecord[];
  branch?: string;
  onSaveThought?: (draft: ThoughtDraft, meta: ThoughtMeta) => Promise<ThoughtRecord | null>;
  onNotice?: (text: string | null) => void;
  onCancelTurn: (threadId: string) => void;
  onAddRepo?: () => void;
  openingFolder?: boolean;
  lang?: UiLang;
  onFiles?:()=>void;
  onEnvironment?:()=>void;
  onOpenTerminal?: (preset: ChatBackendId | "shell") => void;
}

const MANTA_BACKENDS: Array<{ id: ChatBackendId; label: string }> = [
  { id: "manta-native", label: "manta·native" },
  { id: "manta-agy", label: "manta·agy" },
  { id: "manta-codex", label: "manta·codex" },
];

/** The agents' own CLIs, with no Manta wrapper in between. Native shell only. */
const DIRECT_BACKENDS: Array<{ id: ChatBackendId; label: string }> = [
  { id: "claude", label: "Claude Code" },
  { id: "codex", label: "Codex" },
  { id: "agy", label: "Antigravity" },
  { id: "opencode", label: "OpenCode" },
];

/** Name shown for an engine, so `manta·codex` (through Manta) and `Codex` (direct) stay distinct. */
function backendLabel(id: ChatBackendId): string {
  if(id==="team") return "Codex + OpenCode";
  return [...MANTA_BACKENDS, ...DIRECT_BACKENDS].find((b) => b.id === id)?.label ?? id;
}

export function ChatPane({
  worktreePath,
  threads,
  activeThreadId,
  onSelectThread,
  onCreateThread,
  onDeleteThread,
  onSetMode,
  thoughts = [],
  branch = "",
  onSaveThought,
  onNotice,
  onSendMessage,
  onCancelTurn,
  onAddRepo,
  openingFolder = false,
  lang = "en",
  fixDraft, onFiles, onEnvironment, onOpenTerminal, pack, projectName, onParallel, help, original,
}: ChatPaneProps) {
  const s = getStrings(lang);
  const editor = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState("");
  useEffect(()=>{
    if (fixDraft && fixDraft.path===worktreePath) {
      setDraft(previous=>previous ? previous+"\n"+fixDraft.text : fixDraft.text);
      editor.current?.focus();
    }
  },[fixDraft,worktreePath]);
  const manual=useRef(false);
  const [backend, setBackend] = useState<ChatBackendId>("manta-native");
  const [mode, setMode] = useState<ChatMode>("build");
  const [attachments, setAttachments] = useState<ChatImageAttachment[]>([]);
  const endRef = useRef<HTMLDivElement | null>(null);
  // IME state for the composer: the text being composed, and whether Enter was pressed mid-composition.
  const compositionTextRef = useRef("");
  const sendAfterCompositionRef = useRef(false);
  const lastSubmitRef = useRef({ text: "", at: 0 });
  // Thought records: carry them into a new session, and collect the one a session writes.
  const [carryThoughts, setCarryThoughts] = useState(true);
  const [recordingThread, setRecordingThread] = useState<string | null>(null);
  // null = unknown (older shell, or check failed): never nag unless we know there is no model.
  const [modelConnected, setModelConnected] = useState<boolean | null>(null);
  const [modelInfo, setModelInfo] = useState<Awaited<
    ReturnType<NonNullable<typeof window.ide.checkModelConnection>>
  > | null>(null);
  const [checkingModel, setCheckingModel] = useState(false);

  const recheckModel = () => {
    if (!window.ide.checkModelConnection) return;
    setCheckingModel(true);
    void window.ide
      .checkModelConnection()
      .then((res) => {
        setModelConnected(res.connected);
        setModelInfo(res);
      })
      .catch(() => {
        setModelConnected(null);
        setModelInfo(null);
      })
      .finally(() => setCheckingModel(false));
  };

  const visibleThreads = worktreePath
    ? threads.filter((t) => t.worktreePath === worktreePath)
    : [];
  const activeThread =
    visibleThreads.find((t) => t.id === activeThreadId) ?? visibleThreads.at(-1) ?? null;

  useEffect(() => {
    manual.current=false;
    if (activeThread) {
      setBackend(activeThread.backend);
      setMode(activeThread.mode);
    }
  }, [activeThread?.id, activeThread?.backend, activeThread?.mode]);

  // Re-check on open, on project switch, and after each turn (a sign-in may have just happened).
  const threadBusy = activeThread?.busy ?? false;
  useEffect(() => {
    if (!threadBusy) recheckModel();
  }, [worktreePath, threadBusy]);
  const recommended=window.ide.capabilities.directAgents ? available(modelInfo??undefined)[0]?.target as ChatBackendId|undefined : undefined;
  useEffect(()=>{
    if(!manual.current && !activeThread) setBackend(recommended ?? "manta-native");
  },[recommended,activeThread?.id,worktreePath]);
  const showModelSetup = Boolean(worktreePath) && backend === "manta-native" && modelConnected === false;
  const codexReady = Boolean(modelInfo?.engines?.codexInstalled && modelInfo.engines.codexSignedIn);
  const threadStarted = Boolean(activeThread && activeThread.messages.length > 0);
  // Which account or model the selected engine will use, shown next to the engine picker.
  const engineStatus: { text: string; ok: boolean } | null = !modelInfo
    ? null
    : backend === "team" ? null
    : backend === "manta-native"
      ? modelInfo.connected
        ? {
            ok: true,
            text: s.engineNativeConnected(
              modelInfo.sources.map((src) => src.replace(/^(env|saved|local):/, "")).join(", "),
            ),
          }
        : { ok: false, text: s.engineNativeMissing }
      : !modelInfo.engines
        ? null
        : backend === "manta-codex" || backend === "codex"
          ? !modelInfo.engines.codexInstalled
            ? { ok: false, text: s.engineCodexMissing }
            : modelInfo.engines.codexSignedIn
              ? { ok: true, text: s.engineCodexReady }
              : { ok: false, text: s.engineCodexSignIn }
          : backend === "claude"
            ? modelInfo.engines.claudeInstalled
              ? { ok: true, text: s.engineInstalled("Claude Code") }
              : { ok: false, text: s.engineMissing("Claude Code") }
            : backend === "opencode"
              ? modelInfo.engines.opencodeInstalled
                ? { ok: true, text: s.engineInstalled("OpenCode") }
                : { ok: false, text: s.engineMissing("OpenCode") }
              : modelInfo.engines.agyInstalled
                ? { ok: true, text: s.engineAgyReady }
                : { ok: false, text: s.engineAgyMissing };

  const msgCount = activeThread?.messages.length ?? 0;
  const lastContentLen = activeThread?.messages.at(-1)?.content.length ?? 0;
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgCount, lastContentLen, activeThread?.id]);

  const approvedFolder=useRef<string|null>(null);
  useEffect(()=>{ approvedFolder.current=null; },[worktreePath,activeThreadId]);
  const handleSubmit = (textOverride?: string) => {
    const text = (textOverride ?? draft).trim();
    if (!text && attachments.length === 0) return;
    if (activeThread?.busy) return;
    if(engineStatus?.ok===false){onEnvironment?.();return;}
    if (original && help && mode!=="plan" && approvedFolder.current!==worktreePath) {
      help("protect",()=>{
        approvedFolder.current=worktreePath;
        handleSubmit(text);
      });
      return;
    }
    // Some IMEs deliver Enter twice (once while composing, once after). Never send the same text
    // twice within a moment.
    const now = Date.now();
    if (lastSubmitRef.current.text === text && now - lastSubmitRef.current.at < 400) return;
    lastSubmitRef.current = { text, at: now };
    setDraft("");
    const imgs = attachments;
    setAttachments([]);
    // A new session starts from the project's records instead of an old transcript.
    const startsSession = !activeThread || activeThread.messages.length === 0;
    const context = startsSession && carryThoughts && thoughts.length > 0 ? buildContextBlock(thoughts) : undefined;
    Promise.resolve(onSendMessage(text, imgs, backend, mode, context)).catch(e=>{
      setDraft(previous=>previous ? text+"\n"+previous : text);
      setAttachments(previous=>[...imgs,...previous]);
      onNotice?.(String(e));
    });
  };

  const canRecord =
    Boolean(onSaveThought) &&
    Boolean(activeThread) &&
    !activeThread!.busy &&
    recordingThread === null &&
    activeThread!.messages.some((m) => m.role === "assistant" && !m.error && m.content.trim());

  const requestThoughtRecord = () => {
    if (!activeThread || !canRecord) return;
    setRecordingThread(activeThread.id);
    onNotice?.(s.thoughtSaving);
    // The instructions travel as hidden context; the chat shows only a one-line request.
    onSendMessage(s.thoughtRequestVisible, [], activeThread.backend, activeThread.mode, buildRecordPrompt(thoughts));
    // If the request never starts (engine missing, send rejected), do not stay stuck in "writing".
    const requested = activeThread.id;
    window.setTimeout(() => {
      if (recordSeenBusyRef.current) return;
      setRecordingThread((cur) => {
        if (cur === requested) onNotice?.(s.thoughtSaveFailed);
        return cur === requested ? null : cur;
      });
    }, 10_000);
  };

  // When the session has answered the record request, turn its reply into a file.
  const recordingBusy = threads.find((t) => t.id === recordingThread)?.busy;
  const recordingLen = threads.find((t) => t.id === recordingThread)?.messages.length ?? 0;
  const recordSeenBusyRef = useRef(false);
  useEffect(() => {
    if (!recordingThread) {
      recordSeenBusyRef.current = false;
      return;
    }
    const thread = threads.find((t) => t.id === recordingThread);
    if (!thread) {
      setRecordingThread(null);
      return;
    }
    if (thread.busy) {
      recordSeenBusyRef.current = true;
      return;
    }
    if (!recordSeenBusyRef.current) return; // the request has not started yet
    const reply = thread.messages.at(-1);
    setRecordingThread(null);
    const draft = reply && reply.role === "assistant" && !reply.error ? parseAgentDraft(reply.content) : null;
    if (!draft || !onSaveThought) {
      onNotice?.(s.thoughtSaveFailed);
      return;
    }
    void onSaveThought(draft, {
      engine: thread.backend,
      mode: thread.mode,
      branch,
      since: new Date(thread.createdAt).toISOString(),
    })
      .then((saved) => onNotice?.(saved ? s.thoughtSaved(saved.title) : s.thoughtSaveFailed))
      .catch(() => onNotice?.(s.thoughtSaveFailed));
  }, [recordingThread, recordingBusy, recordingLen]);

  const handleAttachImage = async () => {
    try {
      const picked = await window.ide.chatPickImage();
      if (picked) setAttachments((prev) => [...prev, picked]);
    } catch {
      // Ignore canceled picker.
    }
  };

  if (!worktreePath) {
    return (
      <div className="empty-stage">
        <img src="./manta-icon.png" alt="Manta" className="launcher-emblem" />
        <h2>{s.welcomeTitle}</h2>
        <p className="empty-sub">{s.welcomeSubtitle}</p>
        <div className="onboarding-steps">
          <div className="onboarding-step">
            <strong>{s.step1Title}</strong>
            <span>{s.step1Desc}</span>
          </div>
          <div className="onboarding-step">
            <strong>{s.step2Title}</strong>
            <span>{s.step2Desc}</span>
          </div>
          <div className="onboarding-step">
            <strong>{s.step3Title}</strong>
            <span>{s.step3Desc}</span>
          </div>
        </div>
        {onAddRepo && (
          <button
            type="button"
            className="preset-btn primary"
            style={{ marginTop: 12, padding: "9px 18px" }}
            disabled={openingFolder}
            onClick={onAddRepo}
          >
            {openingFolder ? s.openingFolder : s.openFolderOrGit}
          </button>
        )}
      </div>
    );
  }

  const landing = !activeThread || activeThread.messages.length === 0;
  const ko = lang === "ko";
  return (
    <div className={landing ? "chat-pane landing" : "chat-pane"}>
      <div className="tab-strip">
        {onOpenTerminal && worktreePath && engineStatus?.ok && <button className="preset-btn" onClick={()=>onOpenTerminal(backend)}
          title={ko?"같은 폴더에서 별도의 터미널 세션을 시작합니다":"Start a separate session in the same folder"}>{backendLabel(backend)} · {s.terminalTab} ↗</button>}
        <div className="tab-list">
          {visibleThreads.map((t) => {
            const active = t.id === activeThread?.id;
            return (
              <div
                key={t.id}
                className={`term-tab ${active ? "active" : ""}`}
                onClick={() => onSelectThread(t.id)}
              >
                <span className={`status-dot ${t.busy ? "unread" : "live"}`} />
                <span style={{ maxWidth: 160, overflow: "hidden", textOverflow: "ellipsis" }}>
                  {t.title}
                </span>
                <span className="split-tag">{backendLabel(t.backend)}</span>
                {t.mode === "yolo" && <span className="split-tag chat-tab-yolo">YOLO</span>}
                <button
                  className="tab-close"
                  title={s.closeThread}
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteThread(t.id);
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>
        {onSaveThought && activeThread && (
          <button
            className="icon-btn split-toggle"
            disabled={!canRecord}
            onClick={requestThoughtRecord}
            title={s.saveThoughtTitle}
          >
            <NotebookPen size={13} />
            <span>{recordingThread ? s.thoughtSaving : s.saveThought}</span>
          </button>
        )}
        <button
          className="icon-btn split-toggle"
          // A new chat never inherits "run without approval" from the previous one.
          onClick={() => onCreateThread(recommended && (!manual.current || engineStatus?.ok===false) ? recommended : backend==="team"?"codex":backend, mode === "yolo" ? "build" : mode)}
          title={s.newChat}
        >
          <Plus size={13} />
          <span>{s.newChat}</span>
        </button>
      </div>

      <div className="chat-scroll">
        {!activeThread || activeThread.messages.length === 0 ? (
          <div className="chat-empty">
            <div className="home-symbol">
              <img src="./manta-icon.png" alt="Manta" />
              <span>{projectName}</span>
            </div>
            <h2>{help ? (ko?"무엇을 만들거나 고칠까요?":"What would you like to improve?"):s.chatEmptyTitle}</h2>
            {help && <p className="coding-hint">{ko?"여기에 요청하면 선택한 AI가 이 폴더에서 작업합니다.":"Ask the selected AI to work in this folder."}</p>}
            {help && <button className="project-hint" onClick={()=>help("overview")}>
              {ko?"프로젝트 분석과 최근 작업 보기 →":"See project details and recent work →"}
            </button>}
          </div>
        ) : (
          <div className="chat-thread-body">
            {activeThread.restored && (
              <div className="chat-restored-note" role="note">
                {s.restoredNote}
              </div>
            )}
            {activeThread.messages.map((m) => (
              <div key={m.id} className={`chat-row chat-row-${m.role}`}>
                {m.role === "user" ? (
                  <div className="chat-user-bubble">
                    {m.images && m.images.length > 0 && (
                      <div className="chat-img-row">
                        {m.images.map((im) => (
                          <img key={im.id} src={im.dataUrl} alt={im.fileName} className="chat-img" />
                        ))}
                      </div>
                    )}
                    {m.content && <div className="chat-user-text">{m.content}</div>}
                    {m.withContext && <div className="chat-context-chip">{s.withThoughts}</div>}
                  </div>
                ) : (
                  <div className="chat-ai-card">
                    <div className="chat-ai-head">
                      <img src="./manta-icon.png" alt="Manta" className="chat-avatar" />
                      <span className="chat-ai-name">Manta</span>
                      <span className="pill pill-main">{backendLabel(activeThread.backend)}</span>
                      {m.streaming && <span className="pill pill-unread">{s.streaming}</span>}
                    </div>

                    {m.toolCalls && m.toolCalls.length > 0 && (
                      <div className="chat-tool-stack">
                        {m.toolCalls.map((tc) => (
                          <ToolCallCard key={tc.id} toolCall={tc} />
                        ))}
                      </div>
                    )}

                    {m.content ? (
                      <MarkdownBlock text={m.content} />
                    ) : m.streaming ? (
                      <div className="chat-thinking">{s.thinking}</div>
                    ) : null}

                    {(/setup refresh|sandbox initialization|샌드박스 초기화/i.test(m.content+" "+(m.error??"")) ||
                      m.toolCalls?.some(c=>c.status==="failed" && /setup refresh|sandbox|샌드박스/i.test(c.output??""))) &&
                      <div role="alert">{ko?"Codex 실행 환경을 시작하지 못했어요. 파일 탭에서 폴더 내용을 확인하거나 Codex 터미널에서 설정을 확인하세요.":"Codex could not start its sandbox. Check Files or open the Codex terminal."}
                        <button className="preset-btn" onClick={onFiles}>{ko?"폴더 내용 보기":"View files"}</button>
                        {recommended==="codex" && backend!=="codex" && <button className="preset-btn" onClick={()=>onCreateThread("codex","plan")}>
                          {ko?"Codex로 새 채팅":"New Codex chat"}</button>}
                      </div>}
                    {m.error && activeThread.backend!=="team" && onOpenTerminal && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
                        <button
                          type="button"
                          className="preset-btn primary"
                          onClick={() => onOpenTerminal(activeThread.backend)}
                        >
                          {backendLabel(activeThread.backend)} · {s.terminalTab}
                        </button>
                        <button
                          type="button"
                          className="preset-btn"
                          onClick={() => onOpenTerminal("shell")}
                        >
                          {s.openShell}
                        </button>
                      </div>
                    )}

                    {m.images && m.images.length > 0 && (
                      <div className="chat-img-row">
                        {m.images.map((im) => (
                          <figure key={im.id} className="chat-figure">
                            <img src={im.dataUrl} alt={im.fileName} className="chat-img-lg" />
                            {im.caption && <figcaption>{im.caption}</figcaption>}
                          </figure>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div className="chat-composer-wrap">
        {engineStatus?.ok===false && !showModelSetup && <div className="chat-model-setup">
          {engineStatus.text} · {ko?"다른 AI를 선택하거나 설치 상태를 확인하세요.":"Choose another agent or check installation."}
          <button className="preset-btn" onClick={onEnvironment}>{ko?"설치 안내":"Setup"}</button>
          <button className="preset-btn" onClick={recheckModel}>{s.modelSetupRecheck}</button>
        </div>}
        {showModelSetup && (
          <div className="chat-model-setup" role="status">
            <strong>{s.modelSetupTitle}</strong>
            <p>{s.modelSetupBody}</p>
            <p>{s.modelSetupStep}</p>
            {codexReady && <p>{s.modelSetupUseCodex}</p>}
            <div className="chat-model-setup-actions">
              {codexReady && (
                <button
                  type="button"
                  className="preset-btn primary"
                  onClick={() => {
                    // The engine of a started conversation is fixed, so switch by opening a new one.
                    const id=window.ide.capabilities.directAgents?"codex":"manta-codex";
                    manual.current=true;
                    if (threadStarted) onCreateThread(id, mode === "yolo" ? "build" : mode);
                    else setBackend(id);
                  }}
                >
                  {window.ide.capabilities.directAgents?"Codex":s.modelSetupSwitchCodex}
                </button>
              )}
              {onOpenTerminal && (
                <button
                  type="button"
                  className={codexReady ? "preset-btn" : "preset-btn primary"}
                  onClick={() => onOpenTerminal("manta-native")}
                >
                  {s.modelSetupOpenTerminal}
                </button>
              )}
              <button type="button" className="preset-btn" disabled={checkingModel} onClick={recheckModel}>
                {s.modelSetupRecheck}
              </button>
            </div>
          </div>
        )}
        <div className="chat-composer">
          {attachments.length > 0 && (
            <div className="chat-attach-strip">
              {attachments.map((att) => (
                <div key={att.id} className="chat-attach-pill">
                  <img src={att.dataUrl} alt={att.fileName} />
                  <span>{att.fileName}</span>
                  <button
                    type="button"
                    title={s.removeAttachment}
                    onClick={() => setAttachments((p) => p.filter((x) => x.id !== att.id))}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}

          <textarea
            ref={editor}
            className="chat-textarea"
            rows={2}
            value={draft}
            placeholder={help?(ko?"예) 이 폴더를 살펴보고 실행 방법을 알려 줘":"Ask about the folder or describe a change"):s.chatPlaceholder(backendLabel(backend), mode.toUpperCase())}
            onChange={(e) => setDraft(e.target.value)}
            onCompositionStart={() => {
              compositionTextRef.current = "";
              sendAfterCompositionRef.current = false;
            }}
            onCompositionUpdate={(e) => {
              compositionTextRef.current = e.data;
            }}
            onCompositionEnd={(e) => {
              compositionTextRef.current = "";
              if (!sendAfterCompositionRef.current) return;
              sendAfterCompositionRef.current = false;
              // The committed syllable is in the DOM value now; React state may lag one event behind.
              const el = e.currentTarget;
              setTimeout(() => handleSubmit(el.value), 0);
            }}
            onKeyDown={(e) => {
              const action = enterAction({
                key: e.key,
                code: e.code,
                keyCode: e.keyCode,
                shiftKey: e.shiftKey,
                isComposing: e.nativeEvent.isComposing,
                compositionText: compositionTextRef.current,
              });
              if (action === "send") {
                e.preventDefault();
                handleSubmit(e.currentTarget.value);
              } else if (action === "send-after-composition") {
                sendAfterCompositionRef.current = true;
              }
            }}
          />

          {landing && window.ide.capabilities.directAgents && <div className="agent-choice">
            {DIRECT_BACKENDS.map(({id,label})=><button key={id} type="button" aria-pressed={backend===id}
              onClick={()=>{manual.current=true;setBackend(id);editor.current?.focus();}}>{label}</button>)}
            <select className="chat-select" value={backend.startsWith("manta-")?backend:""} aria-label={s.engineGroupManta}
              onChange={e=>{manual.current=true;setBackend(e.target.value as ChatBackendId);}}>
              <option value="" disabled>{ko?"기타 AI":"More"}</option>
              {MANTA_BACKENDS.map(b=><option key={b.id} value={b.id}>{b.label}</option>)}
            </select>
          </div>}
          <div className="chat-composer-bar">
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {(!landing || !window.ide.capabilities.directAgents) && <select
                className="chat-select"
                value={backend}
                disabled={Boolean(activeThread && activeThread.messages.length > 0)}
                onChange={(e) => {manual.current=true;setBackend(e.target.value as ChatBackendId);}}
                title={s.backendTitle}
              >
                {(window.ide.capabilities.directAgents ||
                  DIRECT_BACKENDS.some((b) => b.id === backend)) && (
                  <optgroup label={s.engineGroupDirect}>
                    {DIRECT_BACKENDS.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={s.engineGroupManta}>
                  {MANTA_BACKENDS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </optgroup>
              </select>}
              {engineStatus && (
                <span
                  className={`chat-engine-status ${engineStatus.ok ? "ok" : "warn"}`}
                  title={s.engineStatusTitle}
                >
                  {engineStatus.text}
                </span>
              )}

              {!threadStarted && thoughts.length > 0 && (
                <label className="chat-carry" title={s.carryThoughtsTitle}>
                  <input
                    type="checkbox"
                    checked={carryThoughts}
                    onChange={(e) => setCarryThoughts(e.target.checked)}
                  />
                  <span>{s.carryThoughts(Math.min(thoughts.length, 6))}</span>
                </label>
              )}

              {/* Permission mode belongs to the session: chosen before the first message, fixed after. */}
              <span className={`chat-mode chat-mode-${mode}`} title={threadStarted ? s.modeLockedTitle : s.modeSelectTitle}>
                {mode === "plan" ? <Shield size={11} /> : <Wrench size={11} />}
                {threadStarted ? (
                  <span>{s.modeLabel[mode]}</span>
                ) : (
                  <select
                    className="chat-mode-select"
                    value={mode}
                    aria-label={s.modeSelectTitle}
                    onChange={(e) => {
                      const next = e.target.value as ChatMode;
                      if (next === "yolo" && !window.confirm(s.yoloConfirm)) return;
                      setMode(next);
                      if (activeThread) onSetMode(activeThread.id, next);
                    }}
                  >
                    <option value="plan">{s.modeLabel.plan}</option>
                    <option value="build">{s.modeLabel.build}</option>
                    {window.ide.capabilities.directAgents && <option value="yolo">{s.modeLabel.yolo}</option>}
                  </select>
                )}
              </span>

              {window.ide.capabilities.imagePicker && (
                <button
                  type="button"
                  className="icon-btn"
                  style={{ padding: "4px 7px" }}
                  onClick={() => void handleAttachImage()}
                  title={s.attachImage}
                >
                  <ImagePlus size={14} />
                </button>
              )}
            </div>

            {activeThread?.busy ? (
              <button
                type="button"
                className="preset-btn danger-btn"
                style={{ padding: "5px 11px" }}
                onClick={() => onCancelTurn(activeThread.id)}
              >
                <Square size={11} />
                <span>{s.stop}</span>
              </button>
            ) : (
              <button
                type="button"
                className="preset-btn primary"
                style={{ padding: "5px 12px" }}
                disabled={engineStatus?.ok===false || (!draft.trim() && attachments.length === 0)}
                onClick={() => handleSubmit()}
              >
                <ArrowUp size={13} />
                <span>{s.send}</span>
              </button>
            )}
          </div>
        </div>
        {pack && <details className="desk-prompts">
          <summary>{pack.name} · {pack.prompts.length}</summary>
          {pack.prompts.map(text => <button key={text} onClick={() => {
            setDraft(before => before ? before + "\n" + text : text);
            editor.current?.focus();
          }}>{text}</button>)}
        </details>}
        {landing && help && <div className="starter-grid">
          {(ko?["기능 추가","버그 수정","디자인 개선"]:["Add a feature","Fix a bug","Improve design"]).map((label,i)=>
            <button key={label} className="starter-chip" onClick={()=>{
              if(!draft.trim()) setDraft((ko?[
                "기존 기능과 디자인을 유지하면서 추가할 기능은 ",
                "다음 문제의 원인을 찾고 수정한 뒤 회귀 테스트를 추가해 줘. 증상은 ",
                "기존 동작은 유지하고 다음 화면을 개선해 줘. 원하는 변화는 "
              ]:["Preserve the current behavior and design. Add this feature: ","Diagnose this bug, fix it and add a regression test: ","Keep current behavior and improve this design: "])[i]);
              editor.current?.focus();
            }}>{label}</button>)}
          <button className="starter-chip" onClick={()=>help("checks")}>{ko?"검사 실행":"Run checks"}</button>
          {onParallel && <button className="starter-chip parallel-chip" onClick={()=>onParallel(draft)}>
            <GitFork size={16}/>{ko?"여러 AI에게 맡기기":"Use multiple agents"}</button>}
          <button className="starter-chip" onClick={()=>help("guide")}>{ko?"사용법 물어보기":"Ask how to use Manta"}</button>
        </div>}
        {landing && !help && <div className="starter-grid">
          {onParallel && <button className="starter-chip parallel-chip" onClick={() => onParallel(draft)}>
            <GitFork size={16}/>{ko ? "여러 에이전트로 시작" : "Start with multiple agents"}
          </button>}
          {s.starterPrompts.map((prompt, i) => {
            const Icon = [BookOpen, Beaker, ScanSearch][i] ?? BookOpen;
            return <button key={prompt} type="button" title={prompt} className="starter-chip" onClick={() => handleSubmit(prompt)}>
              <Icon size={15}/>{prompt}
            </button>;
          })}
        </div>}
      </div>
    </div>
  );
}
