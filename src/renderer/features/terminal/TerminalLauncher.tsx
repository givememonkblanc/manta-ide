import { AGENT_PRESETS, type AgentPresetId } from "../../../shared/types";

interface TerminalLauncherProps {
  worktreePath: string | null;
  onSpawnPreset: (preset: AgentPresetId) => void;
}

export function TerminalLauncher({ worktreePath, onSpawnPreset }: TerminalLauncherProps) {
  return (
    <div className="empty-stage">
      <img src="./manta-icon.png" alt="Manta" className="launcher-emblem" />
      <h2>{worktreePath ? "Launch an Agent or Terminal" : "Welcome to Manta IDE"}</h2>
      {worktreePath && (
        <p className="empty-sub">
          Each worktree runs independent parallel tabs in full interactive PTY.
        </p>
      )}
      {worktreePath ? (
        <div className="launcher-grid">
          {AGENT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className={`launcher-card ${preset.id === "manta-native" ? "featured" : ""}`}
              onClick={() => onSpawnPreset(preset.id)}
            >
              <strong>{preset.label}</strong>
              <span>{preset.description}</span>
            </button>
          ))}
        </div>
      ) : (
        <p style={{ margin: 0 }}>
          Add a Git repository or folder on the left sidebar to manage worktrees and parallel
          agents.
        </p>
      )}
    </div>
  );
}
