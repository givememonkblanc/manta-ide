import { useEffect, useRef, useState } from "react";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal as XTerm } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";

import type {
  AgentPresetId,
  SplitDirection,
  TerminalOutputEvent,
  TerminalSessionInfo,
} from "../../../shared/types";
import { currentStrings } from "../../i18n";
import { TerminalLauncher } from "./TerminalLauncher";
import { TerminalSearchBar } from "./TerminalSearchBar";
import { TerminalTabStrip } from "./TerminalTabStrip";
import { IDE_CTRL_SHIFT_KEYS, XTERM_THEME } from "./xtermTheme";

const IS_WINDOWS =
  typeof navigator !== "undefined" &&
  (/^win/i.test(navigator.platform) || /windows/i.test(navigator.userAgent));

interface TerminalPaneProps {
  onDraft?:(text:string)=>void; ko:boolean;
  allSessions: TerminalSessionInfo[];
  worktreePath: string | null;
  activeSessionId: string | null;
  splitSessionId: string | null;
  splitDirection: SplitDirection;
  unreadIds: Set<string>;
  onSelectSession: (sessionId: string) => void;
  onRenameSession: (sessionId: string, title: string) => void;
  onRestartSession: (sessionId: string) => void;
  onCloseSession: (sessionId: string) => void;
  onToggleSplit: () => void;
  onToggleSplitDirection: () => void;
  onSpawnPreset: (preset: AgentPresetId) => void;
  ordersFirst?: boolean;
}

interface MountedTerminal {
  term: XTerm;
  fit: FitAddon;
  search: SearchAddon;
  container: HTMLDivElement;
  hydrated: boolean;
  lastSeq: number;
  queued: TerminalOutputEvent[];
}

export function TerminalPane({
  allSessions, ko, onDraft,
  worktreePath,
  activeSessionId,
  splitSessionId,
  splitDirection,
  unreadIds,
  onSelectSession,
  onRenameSession,
  onRestartSession,
  onCloseSession,
  onToggleSplit,
  onToggleSplitDirection,
  onSpawnPreset,
  ordersFirst = false,
}: TerminalPaneProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef<Map<string, MountedTerminal>>(new Map());
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const visibleTabs = worktreePath
    ? allSessions.filter((s) => s.worktreePath === worktreePath)
    : [];

  const effectiveSplitId =
    splitSessionId &&
    splitSessionId !== activeSessionId &&
    visibleTabs.some((t) => t.id === splitSessionId)
      ? splitSessionId
      : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (stageRef.current?.offsetWidth && mod && !e.shiftKey && e.key.toLowerCase() === "f" && activeSessionId) {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeSessionId]);

  const runSearch = (direction: "next" | "prev", q = searchQuery) => {
    if (!activeSessionId || !q) return;
    const item = mountedRef.current.get(activeSessionId);
    if (!item) return;
    if (direction === "next") item.search.findNext(q, { incremental: false });
    else item.search.findPrevious(q);
  };

  useEffect(() => {
    const unsubData = window.ide.onTerminalData((ev) => {
      const item = mountedRef.current.get(ev.sessionId);
      if (!item) return;
      if (!item.hydrated) {
        item.queued.push(ev);
        return;
      }
      if (ev.seq <= item.lastSeq) return;
      item.lastSeq = ev.seq;
      item.term.write(ev.data);
    });
    const unsubExit = window.ide.onTerminalExit(({ sessionId, exitCode }) => {
      mountedRef.current
        .get(sessionId)
        ?.term.writeln(`\r\n\x1b[90m${currentStrings().processExited(String(exitCode ?? "?"))}\x1b[0m`);
    });
    return () => {
      unsubData();
      unsubExit();
    };
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const currentIds = new Set(allSessions.map((s) => s.id));
    for (const [id, item] of mountedRef.current.entries()) {
      if (!currentIds.has(id)) {
        item.term.dispose();
        item.container.remove();
        mountedRef.current.delete(id);
      }
    }

    for (const s of allSessions) {
      if (mountedRef.current.has(s.id)) continue;

      const container = document.createElement("div");
      container.className = "xterm-mount hidden";
      stage.appendChild(container);

      const term = new XTerm({
        cursorBlink: true,
        fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, monospace',
        fontSize: 13,
        lineHeight: 1.25,
        scrollback: 5000,
        theme: XTERM_THEME,
      });
      const fit = new FitAddon();
      const search = new SearchAddon();
      term.loadAddon(fit);
      term.loadAddon(search);
      term.loadAddon(new WebLinksAddon());
      term.open(container);

      const paste = () => {
        void window.ide.readClipboardText().then((text) => {
          if (text && container.isConnected) term.paste(text);
        }).catch(() => console.warn("Clipboard read failed"));
      };
      const copy = (text: string) => {
        void window.ide.writeClipboardText(text).catch(() => console.warn("Clipboard write failed"));
      };

      term.attachCustomKeyEventHandler((ev) => {
        if (ev.type !== "keydown") return true;
        const mod = ev.ctrlKey || ev.metaKey;
        const key = ev.key.toLowerCase();
        if (mod && !ev.shiftKey && (key === "k" || key === "f" || key === "p")) return false;
        if (mod && ev.shiftKey && key === "f") return false;
        if (mod && ev.shiftKey && key === "c") {
          const sel = term.getSelection();
          if (sel) copy(sel);
          return false;
        }
        if (mod && ev.shiftKey && key === "v") {
          paste();
          return false;
        }
        // Windows terminals paste on plain Ctrl+V (elsewhere it stays the shell's literal-next key).
        if (IS_WINDOWS && ev.ctrlKey && !ev.shiftKey && !ev.altKey && key === "v") {
          ev.preventDefault();
          paste();
          return false;
        }
        if (mod && ev.shiftKey && IDE_CTRL_SHIFT_KEYS.has(key)) return false;
        return true;
      });

      container.addEventListener("contextmenu", (ev) => {
        ev.preventDefault();
        const sel = term.getSelection();
        if (sel) {
          copy(sel);
          term.clearSelection();
        } else {
          paste();
        }
      });

      term.onData((data) => window.ide.writeTerminal(s.id, data));

      const entry: MountedTerminal = {
        term,
        fit,
        search,
        container,
        hydrated: false,
        lastSeq: 0,
        queued: [],
      };
      mountedRef.current.set(s.id, entry);

      void window.ide.getTerminalBuffer(s.id).then(({ buffer, lastSeq }) => {
        if (!mountedRef.current.has(s.id)) return;
        if (buffer.length > 0) entry.term.write(buffer);
        entry.lastSeq = lastSeq;
        entry.hydrated = true;
        for (const q of entry.queued) {
          if (q.seq > entry.lastSeq) {
            entry.lastSeq = q.seq;
            entry.term.write(q.data);
          }
        }
        entry.queued = [];
      });
    }
  }, [allSessions]);

  useEffect(() => {
    const visibleIds = new Set<string>();
    if (activeSessionId) visibleIds.add(activeSessionId);
    if (effectiveSplitId) visibleIds.add(effectiveSplitId);

    for (const [id, item] of mountedRef.current.entries()) {
      const isPrimary = id === activeSessionId;
      const isSecondary = id === effectiveSplitId;
      item.container.classList.remove(
        "hidden",
        "pane-full",
        "pane-left",
        "pane-right",
        "pane-top",
        "pane-bottom",
      );

      if (isPrimary && effectiveSplitId) {
        item.container.classList.add(splitDirection === "vertical" ? "pane-top" : "pane-left");
      } else if (isPrimary) {
        item.container.classList.add("pane-full");
      } else if (isSecondary) {
        item.container.classList.add(splitDirection === "vertical" ? "pane-bottom" : "pane-right");
      } else {
        item.container.classList.add("hidden");
      }

      if (visibleIds.has(id)) {
        requestAnimationFrame(() => {
          try {
            item.fit.fit();
            window.ide.resizeTerminal(id, item.term.cols, item.term.rows);
            if (isPrimary) item.term.focus();
          } catch {
            // Container might still be laying out.
          }
        });
      }
    }
  }, [activeSessionId, effectiveSplitId, splitDirection, allSessions]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const observer = new ResizeObserver(() => {
      for (const id of [activeSessionId, effectiveSplitId]) {
        if (!id) continue;
        const item = mountedRef.current.get(id);
        if (!item) continue;
        try {
          item.fit.fit();
          window.ide.resizeTerminal(id, item.term.cols, item.term.rows);
        } catch {
          // Ignore transient zero-size layout passes.
        }
      }
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [activeSessionId, effectiveSplitId]);

  return (
    <>
      {onDraft && activeSessionId && visibleTabs.length>0 && <div className="terminal-transfer">
        <span>{ko?"이 폴더의 터미널":"Folder terminal"} · {worktreePath}</span>
        <button className="preset-btn" onClick={()=>{
          const term=mountedRef.current.get(activeSessionId)?.term;
          if(!term)return;
          const buffer=term.buffer.active;
          const lines=[];
          for(let i=Math.max(0,buffer.baseY+buffer.cursorY-19);i<=buffer.baseY+buffer.cursorY;i++){
            lines.push(buffer.getLine(i)?.translateToString(true)??"");
          }
          const text=(term.getSelection() || lines.join("\n")).trim().slice(-4000);
          if(text)onDraft((ko?"터미널 출력":"Terminal output")+"\n"+text+"\n");
        }}>{ko?"선택 또는 최근 출력 → 채팅 초안":"Selection or recent output → draft"}</button>
      </div>}
      {visibleTabs.length > 0 && (
        <TerminalTabStrip
          tabs={visibleTabs}
          activeSessionId={activeSessionId}
          effectiveSplitId={effectiveSplitId}
          splitDirection={splitDirection}
          unreadIds={unreadIds}
          searchOpen={searchOpen}
          onSelectSession={onSelectSession}
          onRenameSession={onRenameSession}
          onRestartSession={onRestartSession}
          onCloseSession={onCloseSession}
          onToggleSearch={() => {
            setSearchOpen((v) => !v);
            setTimeout(() => searchInputRef.current?.focus(), 0);
          }}
          onToggleSplit={onToggleSplit}
          onToggleSplitDirection={onToggleSplitDirection}
        />
      )}

      <div className="terminal-stage" ref={stageRef}>
        {searchOpen && activeSessionId && (
          <TerminalSearchBar
            inputRef={searchInputRef}
            query={searchQuery}
            onQueryChange={(q) => {
              setSearchQuery(q);
              if (q) runSearch("next", q);
            }}
            onNext={() => runSearch("next")}
            onPrev={() => runSearch("prev")}
            onClose={() => setSearchOpen(false)}
          />
        )}
        {effectiveSplitId && (
          <div className={splitDirection === "vertical" ? "split-divider-h" : "split-divider"} />
        )}
        {(!activeSessionId || visibleTabs.length === 0) && (
          <TerminalLauncher worktreePath={worktreePath} onSpawnPreset={onSpawnPreset} ordersFirst={ordersFirst} />
        )}
      </div>
    </>
  );
}
