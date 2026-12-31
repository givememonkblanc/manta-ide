export function startChecks(
  run: () => Promise<void>,
  periodMs: number,
  repeat = (tick: () => void, ms: number) => {
    const id = setInterval(tick, ms);
    return () => clearInterval(id);
  },
) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { await run(); } finally { busy = false; }
  };
  const stop = repeat(tick, periodMs);
  void tick();
  return stop;
}
