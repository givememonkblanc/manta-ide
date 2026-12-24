import { useEffect, useRef } from "react";
import { Send } from "lucide-react";

import type { HubChatEntry } from "../../../../shared/types";

interface DeviceChatProps {
  deviceName: string;
  messages: HubChatEntry[];
  input: string;
  sending: boolean;
  onInputChange: (val: string) => void;
  onSend: (e: React.FormEvent) => void;
}

export function DeviceChat({
  deviceName,
  messages,
  input,
  sending,
  onInputChange,
  onSend,
}: DeviceChatProps) {
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, deviceName]);

  return (
    <>
      <div className="hub-chat-feed">
        {messages.length === 0 ? (
          <div className="hub-empty">Send a task to @{deviceName} below.</div>
        ) : (
          messages.slice(-24).map((m, idx) => (
            <div
              key={idx}
              className={`hub-msg ${m.sender === "user" ? "hub-msg-user" : "hub-msg-ai"}`}
            >
              <div className="hub-msg-meta">
                <span>{m.sender === "user" ? "you" : m.sender}</span>
                {m.device && <span className="pill pill-main">@{m.device}</span>}
              </div>
              <div className="hub-msg-text">{m.text}</div>
              {m.tool_events?.length > 0 && (
                <div className="hub-tool-list">
                  {m.tool_events.slice(0, 3).map((ev, i) => (
                    <span key={i} className="hub-tool-pill">
                      {ev}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

      <form className="hub-chat-box" onSubmit={onSend}>
        <input
          className="commit-input"
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          placeholder={`@${deviceName} instruct agent...`}
          disabled={sending}
        />
        <button
          type="submit"
          className="preset-btn primary"
          style={{ padding: "5px 10px" }}
          disabled={sending || !input.trim()}
        >
          <Send size={11} />
          <span>{sending ? "..." : "Send"}</span>
        </button>
      </form>
    </>
  );
}
