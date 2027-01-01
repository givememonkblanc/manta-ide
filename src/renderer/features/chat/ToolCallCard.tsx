import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Loader2, XCircle } from "lucide-react";

import type { ChatToolCall } from "../../../shared/types";
import { useLang, useStrings } from "../../i18n";

export function ToolCallCard({ toolCall }: { toolCall: ChatToolCall }) {
  const [open, setOpen] = useState(false);
  const tr = useStrings();
  const ko=useLang()==="ko";
  const command=["run_command","command_execution"].includes(toolCall.name);
  const hasDetails = Boolean(toolCall.args || toolCall.output);

  return (
    <div className={`tool-card tool-${toolCall.status}`}>
      <button
        type="button"
        className="tool-card-head"
        onClick={() => hasDetails && setOpen((v) => !v)}
        style={{ cursor: hasDetails ? "pointer" : "default" }}
      >
        {toolCall.status === "completed" ? (
          <Check size={12} color="var(--success-text)" />
        ) : toolCall.status === "failed" ? (
          <XCircle size={12} color="var(--danger-text)" />
        ) : (
          <Loader2 size={12} color="var(--primary-hover)" className="spin" />
        )}
        <span className="tool-card-name">{command?(ko?"터미널 명령":"Terminal command"):toolCall.name}</span>
        {toolCall.args && !command && !open && (
          <span className="tool-card-preview">{toolCall.args.slice(0, 56)}</span>
        )}
        {hasDetails && (
          <span style={{ marginLeft: "auto", color: "var(--ink-tertiary)" }}>
            {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </span>
        )}
      </button>
      {open && hasDetails && (
        <div className="tool-card-body">
          {toolCall.args && (
            <pre className="tool-card-pre">
              <strong>{tr.toolInput}</strong> {toolCall.args}
            </pre>
          )}
          {toolCall.output && (
            <pre className="tool-card-pre">{toolCall.output.slice(0, 1200)}</pre>
          )}
        </div>
      )}
    </div>
  );
}
