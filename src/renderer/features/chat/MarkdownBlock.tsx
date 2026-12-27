import { useState } from "react";
import { Check, Copy } from "lucide-react";

import { useStrings } from "../../i18n";

interface MarkdownBlockProps {
  text: string;
}

function renderInline(line: string): React.ReactNode[] {
  const parts = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code key={idx} className="md-inline-code">
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <span key={idx}>{part}</span>;
  });
}

function CodeFence({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  const tr = useStrings();
  return (
    <div className="md-code-block">
      <div className="md-code-head">
        <span>{lang || tr.codeLabel}</span>
        <button
          type="button"
          className="icon-btn"
          style={{ padding: "2px 6px", fontSize: 11 }}
          onClick={async () => {
            try {
              await window.ide.writeClipboardText(code);
            } catch {
              console.warn("Clipboard write failed");
              return;
            }
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <Check size={11} /> : <Copy size={11} />}
          <span>{copied ? tr.copied : tr.copy}</span>
        </button>
      </div>
      <pre className="md-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function MarkdownBlock({ text }: MarkdownBlockProps) {
  const segments = text.split(/(```[\s\S]*?```)/g);
  return (
    <div className="md-body">
      {segments.map((seg, idx) => {
        if (seg.startsWith("```") && seg.endsWith("```")) {
          const inner = seg.slice(3, -3);
          const nl = inner.indexOf("\n");
          const lang = nl >= 0 ? inner.slice(0, nl).trim() : "";
          const code = nl >= 0 ? inner.slice(nl + 1).replace(/\n$/, "") : inner;
          return <CodeFence key={idx} lang={lang} code={code} />;
        }
        const lines = seg.split("\n");
        return (
          <div key={idx} className="md-text-seg">
            {lines.map((line, li) => {
              if (!line.trim()) return <div key={li} className="md-spacer" />;
              if (line.startsWith("### ")) {
                return (
                  <h4 key={li} className="md-h">
                    {renderInline(line.slice(4))}
                  </h4>
                );
              }
              if (line.startsWith("## ") || line.startsWith("# ")) {
                const body = line.replace(/^#{1,2}\s+/, "");
                return (
                  <h3 key={li} className="md-h">
                    {renderInline(body)}
                  </h3>
                );
              }
              if (/^\s*[-*]\s+/.test(line)) {
                return (
                  <div key={li} className="md-li">
                    <span className="md-bullet">•</span>
                    <span>{renderInline(line.replace(/^\s*[-*]\s+/, ""))}</span>
                  </div>
                );
              }
              return (
                <p key={li} className="md-p">
                  {renderInline(line)}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}
