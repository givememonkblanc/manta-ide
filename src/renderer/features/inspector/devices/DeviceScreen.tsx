import { Camera } from "lucide-react";

import type { HubDeviceView } from "../../../../shared/types";

interface DeviceScreenProps {
  device: HubDeviceView;
  screenUrl: string | null;
  capturing: boolean;
  lastClick: string | null;
  onCapture: () => void;
  onClickScreen: (e: React.MouseEvent<HTMLImageElement>) => void;
}

export function DeviceScreen({
  device,
  screenUrl,
  capturing,
  lastClick,
  onCapture,
  onClickScreen,
}: DeviceScreenProps) {
  const c = device.capabilities;
  return (
    <>
      <div className="viewer-header">
        <span>
          {c.name}
          {c.has_screen ? ` · ${c.screen_width}×${c.screen_height}` : " · headless"}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {lastClick && <span style={{ color: "var(--primary-hover)" }}>click {lastClick}</span>}
          {c.has_screen && (
            <button
              className="icon-btn"
              style={{ padding: "2px 6px", fontSize: 11 }}
              disabled={capturing}
              onClick={onCapture}
              title="Capture fresh screenshot"
            >
              <Camera size={11} />
              <span>{capturing ? "..." : "Capture"}</span>
            </button>
          )}
        </div>
      </div>

      {c.has_screen && (
        <div className="screen-frame">
          {screenUrl ? (
            <img
              src={screenUrl}
              alt={`${c.name} screen`}
              className="screen-img"
              title="Click anywhere to remotely click on this device"
              onClick={onClickScreen}
            />
          ) : (
            <button className="preset-btn" disabled={capturing} onClick={onCapture}>
              <Camera size={12} />
              <span>Capture Live Screen</span>
            </button>
          )}
        </div>
      )}
    </>
  );
}
