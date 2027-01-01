import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FileCode2, Folder, Pencil, Save } from "lucide-react";

import type { FileTreeEntry } from "../../../../shared/types";
import { currentStrings, useStrings } from "../../../i18n";
import { usePolling } from "../../../lib/poll";

interface FilesTabProps {
  worktreePath: string;
  refreshTick: number;
  jumpTarget?: { relPath: string; line?: number; nonce: number } | null;
  onFileSaved: () => void;
}

export function FilesTab({ worktreePath, refreshTick, jumpTarget, onFileSaved }: FilesTabProps) {
  const tr = useStrings();
  const [rootEntries, setRootEntries] = useState<FileTreeEntry[]>([]);
  const [expandedDirs, setExpandedDirs] = useState<Record<string, FileTreeEntry[]>>({});
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [highlightLine, setHighlightLine] = useState<number | null>(null);
  const [fileContent, setFileContent] = useState("");
  const [image,setImage]=useState<string|null>(null);
  const [fileTruncated, setFileTruncated] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const request=useRef(0);
  const selectedRef = useRef<string | null>(null);
  const editingRef = useRef(false);
  const highlightElRef = useRef<HTMLDivElement | null>(null);
  selectedRef.current = selectedFile;
  editingRef.current = editing;

  const refresh = useCallback(async () => {
    try {
      const entries = await window.ide.listDir(worktreePath, "");
      setRootEntries(entries);
      if (selectedRef.current && !editingRef.current) {
        try {
          const id=request.current;
          const res = await window.ide.readFile(worktreePath, selectedRef.current);
          if(id!==request.current || editingRef.current)return;
          setFileContent(res.content);
          setFileTruncated(res.truncated);
        } catch {
          // File may have been deleted by an agent.
        }
      }
    } catch {
      setRootEntries([]);
    }
  }, [worktreePath]);

  useEffect(() => {
    setSelectedFile(null);
    setExpandedDirs({});
    setFileContent("");
    setEditing(false);
    setError(null);
    void refresh();
  }, [worktreePath, refresh]);

  useEffect(() => {
    if (refreshTick > 0) void refresh();
  }, [refreshTick, refresh]);

  usePolling(refresh, 5000);

  const toggleDir = async (relPath: string) => {
    if (expandedDirs[relPath]) {
      const next = { ...expandedDirs };
      delete next[relPath];
      setExpandedDirs(next);
      return;
    }
    try {
      const children = await window.ide.listDir(worktreePath, relPath);
      setExpandedDirs((prev) => ({ ...prev, [relPath]: children }));
    } catch {
      // Ignore unreadable directories.
    }
  };

  const openFile = useCallback(
    async (relPath: string, targetLine?: number) => {
      if(editingRef.current)return;
      const id=++request.current;
      setImage(null);setFileContent("");setFileTruncated(true);
      setSelectedFile(relPath);
      setHighlightLine(targetLine ?? null);
      setEditing(false);
      setError(null);
      try {
        const res = await window.ide.readFile(worktreePath, relPath);
        if(id!==request.current)return;
        setFileContent(res.content);
        setFileTruncated(res.truncated);
        if(res.content.startsWith("[Binary file:") && /\.(png|gif|webp|jpe?g)$/i.test(relPath)){
          const data=await window.ide.readImage?.(worktreePath,relPath);
          if(id===request.current)setImage(data??null);
        }
      } catch (e) {
        if(id!==request.current)return;
        setFileContent(currentStrings().fileReadError(String(e)));
        setFileTruncated(true);
      }
    },
    [worktreePath],
  );

  useEffect(() => {
    if (!jumpTarget) return;
    void openFile(jumpTarget.relPath, jumpTarget.line);
  }, [jumpTarget, openFile]);

  useEffect(() => {
    if (highlightLine && highlightElRef.current) {
      highlightElRef.current.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [highlightLine, fileContent]);

  const handleSaveFile = useCallback(async () => {
    if (!selectedFile || saving) return;
    setSaving(true);
    setError(null);
    try {
      await window.ide.writeFile(worktreePath, selectedFile, editDraft);
      setFileContent(editDraft);
      setEditing(false);
      onFileSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }, [worktreePath, selectedFile, saving, editDraft, onFileSaved]);

  const canEditSelected =
    Boolean(selectedFile) && !fileTruncated && !fileContent.startsWith("[Binary file:");

  const renderTree = (entries: FileTreeEntry[], depth = 0) =>
    entries.map((entry) => {
      const isOpen = Boolean(expandedDirs[entry.relPath]);
      return (
        <div key={entry.relPath}>
          <button
            disabled={editing && !entry.isDir}
            title={entry.relPath}
            className={`file-row ${selectedFile === entry.relPath ? "active" : ""}`}
            style={{ paddingLeft: `${8 + depth * 14}px` }}
            onClick={() =>
              entry.isDir ? void toggleDir(entry.relPath) : void openFile(entry.relPath)
            }
          >
            {entry.isDir ? (
              <>
                {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <Folder size={13} color="var(--primary-hover)" />
              </>
            ) : (
              <>
                <span style={{ width: 13 }} />
                <FileCode2 size={13} color="var(--ink-subtle)" />
              </>
            )}
            <span className="change-path">{entry.name}</span>
          </button>
          {entry.isDir && isOpen && renderTree(expandedDirs[entry.relPath], depth + 1)}
        </div>
      );
    });

  return (
    <div className="inspector-split">
      {error && (
        <div className="git-toast err">
          <span>{error}</span>
          <button
            style={{ border: "none", background: "transparent", color: "inherit" }}
            onClick={() => setError(null)}
          >
            ✕
          </button>
        </div>
      )}
      <div className="inspector-list">{renderTree(rootEntries)}</div>
      <div className="inspector-viewer">
        <div className="viewer-header">
          <span>{selectedFile ?? tr.fileViewer}</span>
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {fileTruncated && <span style={{ color: "var(--amber)" }}>{tr.truncated}</span>}
            {canEditSelected && !editing && (
              <button
                className="icon-btn"
                style={{ padding: "2px 6px", fontSize: 11 }}
                onClick={() => {
                  setEditDraft(fileContent);
                  setEditing(true);
                }}
              >
                <Pencil size={11} />
                <span>{tr.edit}</span>
              </button>
            )}
            {editing && (
              <>
                <button
                  className="icon-btn"
                  style={{ padding: "2px 6px", fontSize: 11 }}
                  onClick={() => setEditing(false)}
                >
                  {tr.cancel}
                </button>
                <button
                  className="preset-btn primary"
                  style={{ padding: "2px 8px", fontSize: 11 }}
                  disabled={saving}
                  onClick={() => void handleSaveFile()}
                >
                  <Save size={11} />
                  <span>{saving ? tr.saving : tr.save}</span>
                </button>
              </>
            )}
          </div>
        </div>
        <div className="viewer-body" style={editing ? { padding: 0 } : undefined}>
          {editing ? (
            <textarea
              className="code-editor"
              value={editDraft}
              spellCheck={false}
              onChange={(e) => setEditDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                  e.preventDefault();
                  void handleSaveFile();
                }
              }}
            />
          ) : image ? <img src={image} alt={selectedFile??""} style={{maxWidth:"100%"}}/> : selectedFile ? (
            fileContent.split("\n").map((line, i) => {
              const ln = i + 1;
              const isHit = highlightLine === ln;
              return (
                <div
                  key={i}
                  ref={isHit ? highlightElRef : undefined}
                  className={`code-line ${isHit ? "code-line-hit" : ""}`}
                >
                  <span className="code-ln">{ln}</span>
                  <span>{line || " "}</span>
                </div>
              );
            })
          ) : (
            <div style={{ padding: 12, color: "var(--ink-subtle)" }}>
              {tr.selectFile}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
