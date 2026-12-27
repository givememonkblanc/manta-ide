import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";

import { useStrings } from "../../i18n";

export interface PaletteCommand {
  id: string;
  label: string;
  group: string;
  hint?: string;
  run: () => void;
}

interface CommandPaletteProps {
  commands: PaletteCommand[];
  onClose: () => void;
}

export function CommandPalette({ commands, onClose }: CommandPaletteProps) {
  const tr = useStrings();
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.group.toLowerCase().includes(q) ||
        (c.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [commands, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const execute = (cmd: PaletteCommand | undefined) => {
    if (!cmd) return;
    onClose();
    cmd.run();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="cmd-palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelectedIdx((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            execute(filtered[selectedIdx]);
          }
        }}
      >
        <div className="cmd-input-row">
          <Search size={14} color="var(--ink-subtle)" />
          <input
            autoFocus
            className="cmd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tr.palettePlaceholder}
          />
          <span className="kbd-chip">ESC</span>
        </div>

        <div className="cmd-list">
          {filtered.length === 0 ? (
            <div className="hub-empty">{tr.noCommands}</div>
          ) : (
            filtered.slice(0, 14).map((cmd, idx) => (
              <button
                key={cmd.id}
                className={`cmd-item ${idx === selectedIdx ? "active" : ""}`}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => execute(cmd)}
              >
                <span className="cmd-group">{cmd.group}</span>
                <span className="cmd-label">{cmd.label}</span>
                {cmd.hint && <span className="cmd-hint">{cmd.hint}</span>}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
