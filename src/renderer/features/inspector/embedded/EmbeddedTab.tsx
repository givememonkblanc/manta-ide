import { useEffect, useState } from "react";
import { CircuitBoard, Hammer, Radio, Upload, Usb } from "lucide-react";
import { EMBEDDED_BOARDS, type EmbeddedAction, type EmbeddedBoard, type EmbeddedProject, type TerminalSessionInfo } from "../../../../shared/types";

interface Props {
  dir: string;
  refreshTick: number;
  onSession: (session: TerminalSessionInfo) => void;
}

export function EmbeddedTab({ dir, refreshTick, onSession }: Props) {
  const [project, setProject] = useState<EmbeddedProject | null>(null);
  const [environment, setEnvironment] = useState("");
  const [port, setPort] = useState("");
  const [board, setBoard] = useState<EmbeddedBoard>("esp32dev");
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setProject(null);
    setError("");
    window.ide.inspectEmbedded(dir).then((next) => {
      if (!active) return;
      setProject(next);
      setEnvironment((old) => next.environments.some((env) => env.name === old) ? old
        : next.environments.length === 1 ? next.environments[0].name : "");
    }).catch((err) => { if (active) setError(String(err)); });
    return () => { active = false; };
  }, [dir, refreshTick, revision]);

  async function start(action: EmbeddedAction | "create") {
    setBusy(true);
    setError("");
    try {
      if (action === "create") {
        await window.ide.createEmbedded(dir, board);
        setRevision((n) => n + 1);
      } else {
        onSession(await window.ide.runEmbedded(dir, action, environment, port.trim()));
      }
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  }

  const canRun = project?.cliAvailable && environment && !busy;
  return (
    <section className="embedded-panel" aria-label="Embedded development">
      <h3><CircuitBoard size={18} /> Embedded</h3>
      {error && <div className="error-banner" role="alert">{error}</div>}
      {!project && !error && <p>Reading project configuration…</p>}
      {project && <>
        {!project.cliAvailable && <p>Install <a href="https://docs.platformio.org/en/latest/core/installation/index.html" target="_blank" rel="noreferrer">PlatformIO Core</a> on this computer, then refresh the inspector.</p>}
        {project.configured ? <>
          <label>PlatformIO environment
            <select value={environment} onChange={(e) => setEnvironment(e.target.value)} disabled={busy || !project.environments.length}>
              <option value="">Select an environment</option>
              {project.environments.map((env) => <option key={env.name} value={env.name}>
                {env.name}{env.board && env.board !== env.name ? ` · ${env.board}` : ""}
              </option>)}
            </select>
          </label>
          {project.cliAvailable && !project.environments.length && <p>Add an [env:name] section to platformio.ini.</p>}
          <label>Serial port
            <input value={port} onChange={(e) => setPort(e.target.value)} placeholder="Project setting or auto-detect" />
          </label>
          <div className="embedded-actions">
            <button disabled={!canRun} onClick={() => void start("build")}><Hammer size={14} /> Build</button>
            <button disabled={!canRun} onClick={() => void start("upload")}><Upload size={14} /> Upload</button>
            <button disabled={!canRun} onClick={() => void start("monitor")}><Radio size={14} /> Serial monitor</button>
            <button disabled={!project.cliAvailable || busy} onClick={() => void start("ports")}><Usb size={14} /> List ports</button>
          </div>
        </> : project.empty ? <>
          <label>Starter board
            <select value={board} onChange={(e) => setBoard(e.target.value as EmbeddedBoard)}>
              {Object.entries(EMBEDDED_BOARDS).map(([id, preset]) => <option key={id} value={id}>{preset.label}</option>)}
            </select>
          </label>
          <button disabled={busy} onClick={() => void start("create")}>Create firmware project</button>
        </> : <p>Open the folder containing platformio.ini, or open an empty folder to create an ESP32 or STM32 project.</p>}
      </>}
    </section>
  );
}
