import type { RefObject } from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";

import { useStrings } from "../../i18n";

interface TerminalSearchBarProps {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (q: string) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}

export function TerminalSearchBar({
  inputRef,
  query,
  onQueryChange,
  onNext,
  onPrev,
  onClose,
}: TerminalSearchBarProps) {
  const tr = useStrings();
  return (
    <div className="term-search-bar">
      <Search size={12} color="var(--ink-subtle)" />
      <input
        ref={inputRef}
        className="term-search-input"
        value={query}
        placeholder={tr.findInTerminal}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (e.shiftKey) onPrev();
            else onNext();
          } else if (e.key === "Escape") {
            onClose();
          }
        }}
      />
      <button className="row-act-btn" title={tr.prevMatch} onClick={onPrev}>
        <ChevronUp size={13} />
      </button>
      <button className="row-act-btn" title={tr.nextMatch} onClick={onNext}>
        <ChevronDown size={13} />
      </button>
      <button className="row-act-btn" title={tr.closeEsc} onClick={onClose}>
        <X size={12} />
      </button>
    </div>
  );
}
