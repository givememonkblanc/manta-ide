import { FitAddon } from "@xterm/addon-fit";
import { Terminal as XTerm } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";

import { XTERM_THEME } from "../terminal/xtermTheme";

/**
 * A look into a session pado holds. The session is not ours: unmounting closes only this
 * terminal, and the session goes on working.
 */
export function SessionTerminal({ name, cwd }: { name: string; cwd: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !window.ide.padoAttach) return;
    setError(null);
    const term = new XTerm({
      fontFamily: '"JetBrains Mono", "Fira Code", "Cascadia Code", ui-monospace, monospace',
      fontSize: 12.5,
      lineHeight: 1.25,
      scrollback: 3000,
      theme: XTERM_THEME,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    try {
      fit.fit();
    } catch {
      // The pane may not be laid out yet; the observer below fits it.
    }

    let id: string | null = null;
    let gone = false;
    let lastSeq = 0;
    let hydrated = false;
    const queued: { seq: number; data: string }[] = [];

    const offData = window.ide.onTerminalData((ev) => {
      if (ev.sessionId !== id) return;
      if (!hydrated) {
        queued.push(ev);
        return;
      }
      if (ev.seq <= lastSeq) return;
      lastSeq = ev.seq;
      term.write(ev.data);
    });
    const input = term.onData((data) => {
      if (id) window.ide.writeTerminal(id, data);
    });
    const observer = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
        return;
      }
      if (id) window.ide.resizeTerminal(id, term.cols, term.rows);
    });
    observer.observe(host);

    void window.ide
      .padoAttach(name, cwd, term.cols, term.rows)
      .then(async (info) => {
        if (gone) {
          void window.ide.closeTerminal(info.id);
          return;
        }
        id = info.id;
        const snap = await window.ide.getTerminalBuffer(info.id);
        if (gone) return;
        if (snap.buffer) term.write(snap.buffer);
        lastSeq = snap.lastSeq;
        hydrated = true;
        for (const q of queued) {
          if (q.seq > lastSeq) {
            lastSeq = q.seq;
            term.write(q.data);
          }
        }
        window.ide.resizeTerminal(info.id, term.cols, term.rows);
        term.focus();
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));

    return () => {
      gone = true;
      offData();
      input.dispose();
      observer.disconnect();
      if (id) void window.ide.closeTerminal(id);
      term.dispose();
    };
  }, [name, cwd]);

  return (
    <div className="portal-term">
      {error && <div className="error-banner">{error}</div>}
      <div ref={hostRef} className="portal-term-host" />
    </div>
  );
}
