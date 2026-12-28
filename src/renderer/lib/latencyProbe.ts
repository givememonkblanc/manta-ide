/**
 * Measures how long the app itself takes to show a typed character: marker text is written to
 * the active terminal and timed until the shell's echo is painted by xterm. Screen-capture or
 * remote-desktop delay is not part of this number, which is the point — it separates "the app is
 * slow" from "the picture of the app arrives late".
 */
export interface LatencyReport {
  samples: number;
  missed: number;
  medianMs: number;
  maxMs: number;
  /** Round trip of a trivial request to the local shell, without any rendering. */
  rpcMedianMs: number;
}

const SAMPLES = 20;
const TIMEOUT_MS = 5000;

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

export async function measureTerminalLatency(sessionId: string): Promise<LatencyReport | null> {
  // The terminal that is actually on screen (other tabs stay mounted but hidden).
  const rows = [...document.querySelectorAll<HTMLElement>(".xterm-rows")].find((el) => el.offsetParent !== null);
  if (!rows) return null;

  const rpc: number[] = [];
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    await window.ide.listTerminals();
    rpc.push(performance.now() - t0);
  }

  const echo: number[] = [];
  let missed = 0;
  for (let i = 0; i < SAMPLES; i++) {
    const marker = `q${String(i).padStart(2, "0")}z`;
    const t0 = performance.now();
    const seen = new Promise<number | null>((resolve) => {
      const done = (value: number | null) => {
        observer.disconnect();
        clearTimeout(timer);
        resolve(value);
      };
      const observer = new MutationObserver(() => {
        if (rows.textContent?.includes(marker)) done(performance.now() - t0);
      });
      observer.observe(rows, { childList: true, subtree: true, characterData: true });
      const timer = setTimeout(() => done(null), TIMEOUT_MS);
    });
    window.ide.writeTerminal(sessionId, marker);
    const ms = await seen;
    if (ms === null) missed++;
    else echo.push(ms);
    await new Promise((r) => setTimeout(r, 50));
  }
  // Remove the marker text from the prompt line: Escape clears it in PowerShell, Ctrl+U in Unix shells.
  const isWindows = /^win/i.test(navigator.platform) || /windows/i.test(navigator.userAgent);
  window.ide.writeTerminal(sessionId, isWindows ? "\x1b" : "\x15");

  return {
    samples: SAMPLES,
    missed,
    medianMs: Math.round(median(echo)),
    maxMs: Math.round(Math.max(0, ...echo)),
    rpcMedianMs: Math.round(median(rpc) * 10) / 10,
  };
}
