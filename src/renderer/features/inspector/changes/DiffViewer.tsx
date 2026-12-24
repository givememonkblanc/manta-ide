import { useState } from "react";
import { MessageSquarePlus, Send } from "lucide-react";

interface DiffViewerProps {
  selectedChange: string | null;
  diffText: string;
  onSubmitComment: (lineIdx: number, diffLine: string, text: string) => void;
}

export function DiffViewer({ selectedChange, diffText, onSubmitComment }: DiffViewerProps) {
  const [commentLineIdx, setCommentLineIdx] = useState<number | null>(null);
  const [commentDraft, setCommentDraft] = useState("");

  return (
    <div className="inspector-viewer">
      <div className="viewer-header">
        <span>{selectedChange ? `diff — ${selectedChange}` : "Git Diff"}</span>
        {selectedChange && (
          <span style={{ color: "var(--ink-tertiary)", fontSize: 10.5 }}>
            Click any line to comment → Agent
          </span>
        )}
      </div>
      <div className="viewer-body">
        {diffText ? (
          diffText.split("\n").map((line, i) => {
            let cls = "diff-line";
            if (line.startsWith("+++") || line.startsWith("---")) cls += " diff-meta";
            else if (line.startsWith("@@")) cls += " diff-hunk";
            else if (line.startsWith("+")) cls += " diff-add";
            else if (line.startsWith("-")) cls += " diff-del";
            const commentingHere = commentLineIdx === i;
            return (
              <div key={i}>
                <div
                  className={`${cls} diff-clickable`}
                  onClick={() => {
                    if (commentingHere) {
                      setCommentLineIdx(null);
                    } else {
                      setCommentLineIdx(i);
                      setCommentDraft("");
                    }
                  }}
                  title="Click to attach review comment for the active agent"
                >
                  <MessageSquarePlus size={10} className="diff-comment-icon" />
                  <span>{line || " "}</span>
                </div>
                {commentingHere && (
                  <form
                    className="diff-comment-box"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = commentDraft.trim();
                      if (!trimmed) return;
                      onSubmitComment(i, line, trimmed);
                      setCommentLineIdx(null);
                      setCommentDraft("");
                    }}
                  >
                    <input
                      autoFocus
                      className="commit-input"
                      value={commentDraft}
                      onChange={(e) => setCommentDraft(e.target.value)}
                      placeholder="Write review instruction to send to active agent..."
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setCommentLineIdx(null);
                      }}
                    />
                    <button
                      type="submit"
                      className="preset-btn primary"
                      style={{ padding: "4px 9px", fontSize: 11 }}
                      disabled={!commentDraft.trim()}
                    >
                      <Send size={11} />
                      <span>Send</span>
                    </button>
                  </form>
                )}
              </div>
            );
          })
        ) : (
          <div style={{ padding: 12, color: "var(--ink-subtle)" }}>
            Select a changed file above to inspect its diff.
          </div>
        )}
      </div>
    </div>
  );
}
