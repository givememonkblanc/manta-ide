import { AGENT_PRESETS, type AgentPresetId } from "../../../shared/types";
import { useStrings } from "../../i18n";

interface TerminalLauncherProps {
  worktreePath: string | null;
  onSpawnPreset: (preset: AgentPresetId) => void;
}

export function TerminalLauncher({ worktreePath, onSpawnPreset }: TerminalLauncherProps) {
  const tr = useStrings();
  return (
    <div className="empty-stage">
      <img src="./manta-icon.png" alt="Manta" className="launcher-emblem" />
      <h2>{worktreePath ? tr.launcherTitle : tr.welcomeTitle}</h2>
      {worktreePath && (
        <p className="empty-sub">{tr.launcherSub}</p>
      )}
      {worktreePath ? (
        <div className="launcher-grid">
          {AGENT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              className={`launcher-card ${preset.id === "manta-native" ? "featured" : ""}`}
              onClick={() => onSpawnPreset(preset.id)}
            >
              <strong>{tr.presetLabel[preset.id]}</strong>
              <span>{tr.presetDescription[preset.id]}</span>
            </button>
          ))}
        </div>
      ) : (
        <p style={{ margin: 0 }}>{tr.launcherNoWorktree}</p>
      )}
    </div>
  );
}
