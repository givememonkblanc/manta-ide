import { useEffect, useMemo, useState } from "react";
import { FileCode2, Search } from "lucide-react";

import type { SearchMatch } from "../../../shared/types";
import { useLang, useStrings } from "../../i18n";

export type QuickOpenMode = "files" | "text";

interface QuickOpenModalProps {
  worktreePath: string;
  initialMode: QuickOpenMode;
  onSelectFile: (relPath: string, line?: number) => void;
  onClose: () => void;
}

export function QuickOpenModal({
  worktreePath,
  initialMode,
  onSelectFile,
  onClose,
}: QuickOpenModalProps) {
  const tr = useStrings();
  const [mode, setMode] = useState<QuickOpenMode>(initialMode);
  const [query, setQuery] = useState("");
  const [allFiles, setAllFiles] = useState<string[]>([]);
  const [textMatches, setTextMatches] = useState<SearchMatch[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedIdx, setSelectedIdx] = useState(0);

  const ko=useLang()==="ko";
  const [error,fail]=useState("");
  useEffect(() => {
    const q=query.trim();
    let active=true;
    setAllFiles([]);setTextMatches([]);fail("");
    setSearching(true);
    const timer=setTimeout(async()=>{
      try{
        const files=mode==="files"?await window.ide.listAllFiles(worktreePath,q):[];
        if(!active)return;
        setAllFiles(files);
        if(q && (mode==="text" || !(files.some(f=>q.toLowerCase().split(/\\s+/).every(w=>f.toLowerCase().includes(w)))))){
          const hits=await window.ide.searchFiles(worktreePath,q);
          if(active)setTextMatches(hits);
        }
      }catch(e){if(active)fail(String(e));}
      finally{if(active)setSearching(false);}
    },q?180:0);
    return ()=>{active=false;clearTimeout(timer);};
  },[mode,query,worktreePath]);

  const filteredFiles = useMemo(() => {
    const q = query.trim().replace(/\\/g,"/").toLowerCase();
    if (!q) return allFiles.slice(0, 30);
    const tokens = q.split(/\s+/).filter(Boolean);
    return allFiles
      .filter((f) => {
        const lower = f.toLowerCase();
        return tokens.every((tok) => lower.includes(tok));
      })
      .slice(0, 30);
  }, [allFiles, query]);

  const names=mode==="files" && filteredFiles.length>0;
  const itemsCount = names ? filteredFiles.length : textMatches.length;

  useEffect(() => {
    setSelectedIdx(0);
  }, [query, mode]);

  const openSelected = (idx = selectedIdx) => {
    if (names) {
      const f = filteredFiles[idx];
      if (!f) return;
      onClose();
      onSelectFile(f);
    } else {
      const m = textMatches[idx];
      if (!m) return;
      onClose();
      onSelectFile(m.relPath, m.line);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="cmd-palette"
        style={{ width: 620 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if(e.nativeEvent.isComposing)return;
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelectedIdx((i) => Math.min(Math.max(0, itemsCount - 1), i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelectedIdx((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            openSelected();
          }
        }}
      >
        <div className="cmd-input-row">
          <Search size={14} color="var(--primary-hover)" />
          <input
            autoFocus
            className="cmd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              mode === "files"
                ? tr.quickOpenPlaceholder
                : tr.grepPlaceholder
            }
          />
          <div className="seg-group" style={{ padding: 2 }}>
            <button
              type="button"
              className={`seg-btn ${mode === "files" ? "active" : ""}`}
              style={{ padding: "2px 8px", fontSize: 11 }}
              onClick={() => setMode("files")}
            >
              {tr.filesTab}
            </button>
            <button
              type="button"
              className={`seg-btn ${mode === "text" ? "active" : ""}`}
              style={{ padding: "2px 8px", fontSize: 11 }}
              onClick={() => setMode("text")}
            >
              {tr.grepTab}
            </button>
          </div>
          <span className="kbd-chip">ESC</span>
        </div>

        <div className="cmd-list" style={{ maxHeight: 400 }}>
          {error?<div className="hub-empty" role="alert">{error}</div>:names ? (
              filteredFiles.map((file, idx) => (
                <button
                  key={file}
                  className={`cmd-item ${idx === selectedIdx ? "active" : ""}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => openSelected(idx)}
                >
                  <FileCode2 size={13} color="var(--ink-subtle)" style={{ flexShrink: 0 }} />
                  <span className="cmd-label" style={{ fontFamily: "var(--font-mono)", fontSize: 12 }}>
                    {file}
                  </span>
                </button>
              ))
          ) : !query.trim() ? (
            <div className="hub-empty">{searching?tr.searching:mode==="files"?tr.noFiles:tr.grepPlaceholder}</div>
          ) : searching ? (
            <div className="hub-empty">{tr.searching}</div>
          ) : textMatches.length === 0 ? (
            <div className="hub-empty">{tr.noMatchesFor(query.trim())}</div>
          ) : (
            <>{mode==="files" && <div className="search-fallback">{ko?"파일명 대신 본문에서 찾았습니다":"Found in file contents"}</div>}
            {textMatches.map((m, idx) => (
              <button
                key={`${m.relPath}:${m.line}:${idx}`}
                className={`cmd-item ${idx === selectedIdx ? "active" : ""}`}
                style={{ flexDirection: "column", alignItems: "flex-start", gap: 3 }}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => openSelected(idx)}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 6, width: "100%" }}>
                  <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--primary-hover)" }}>
                    {m.relPath}:{m.line}
                  </span>
                </div>
                <span
                  className="cmd-label"
                  style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--ink-subtle)", width: "100%" }}
                >
                  {m.text}
                </span>
              </button>
            ))}</>
          )}
        </div>
      </div>
    </div>
  );
}
