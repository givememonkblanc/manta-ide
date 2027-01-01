import { AGENT_PRESETS, type AgentPresetId } from "../../../shared/types";
import { useLang, useStrings } from "../../i18n";
import { portalStrings } from "../portal/strings";

interface TerminalLauncherProps {
  worktreePath: string | null;
  onSpawnPreset: (preset: AgentPresetId) => void;
  ordersFirst?: boolean;
}

export function TerminalLauncher({ worktreePath, onSpawnPreset, ordersFirst = false }: TerminalLauncherProps) {
  const tr = useStrings();
  const lang = useLang();
  return (
    <div className="empty-stage">
      <img src="./manta-icon.png" alt="Manta" className="launcher-emblem" />
      <h2>{worktreePath ? tr.launcherTitle : tr.welcomeTitle}</h2>
      {worktreePath && (
        <p className="empty-sub">{ordersFirst ? portalStrings(lang).shellOnly : tr.launcherSub}</p>
      )}
      {worktreePath ? (
        <div className="launcher-grid">
          {AGENT_PRESETS.filter((p) => ordersFirst ? p.id==="shell" : !p.id.startsWith("manta-")).map((preset) => (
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
