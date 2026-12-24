import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, KeyRound, Monitor, Play, RefreshCw, Square } from "lucide-react";

import type { HubChatEntry, HubDeviceView } from "../../../../shared/types";
import { DeviceChat } from "./DeviceChat";
import { DeviceScreen } from "./DeviceScreen";

export function DevicesTab() {
  const [url, setUrl] = useState("http://127.0.0.1:7700");
  const [token, setToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [localRunning, setLocalRunning] = useState(false);

  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [devices, setDevices] = useState<HubDeviceView[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [screenUrl, setScreenUrl] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [lastClick, setLastClick] = useState<string | null>(null);

  const [chat, setChat] = useState<HubChatEntry[]>([]);
  const [chatInput, setChatInput] = useState("");
  const [sendingChat, setSendingChat] = useState(false);

  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedNodeId;

  const loadScreen = useCallback(async (nodeId: string) => {
    try {
      const dataUrl = await window.ide.hubGetScreen(nodeId);
      if (selectedRef.current === nodeId) setScreenUrl(dataUrl);
    } catch {
      // Screen may not be captured yet.
    }
  }, []);

  const refreshHub = useCallback(
    async (silent = false) => {
      try {
        const [devs, messages] = await Promise.all([
          window.ide.hubListDevices(),
          window.ide.hubGetChat(),
        ]);
        setDevices(devs);
        setChat(messages);
        setConnected(true);
        setError(null);

        let nextId = selectedRef.current;
        if (!nextId || !devs.some((d) => d.capabilities.node_id === nextId)) {
          nextId = devs[0]?.capabilities.node_id ?? null;
          selectedRef.current = nextId;
          setSelectedNodeId(nextId);
        }
        if (nextId) void loadScreen(nextId);
        else setScreenUrl(null);
      } catch (err) {
        setConnected(false);
        if (!silent) {
          setError(err instanceof Error ? err.message : String(err));
        }
      }
    },
    [loadScreen],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      const cfg = await window.ide.hubGetConfig();
      if (!active) return;
      setUrl(cfg.url);
      setToken(cfg.token);
      setLocalRunning(cfg.localRunning);
      await refreshHub(true);
    })();
    return () => {
      active = false;
    };
  }, [refreshHub]);

  useEffect(() => {
    if (!connected) return;
    const timer = setInterval(() => void refreshHub(true), 5000);
    return () => clearInterval(timer);
  }, [connected, refreshHub]);

  const handleConnect = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const cfg = await window.ide.hubSetConfig({ url, token });
      setUrl(cfg.url);
      setLocalRunning(cfg.localRunning);
      await refreshHub();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleToggleLocalHub = async () => {
    setLoading(true);
    setError(null);
    try {
      if (localRunning) {
        const cfg = await window.ide.hubStopLocal();
        setLocalRunning(cfg.localRunning);
        setConnected(false);
        setDevices([]);
        setScreenUrl(null);
      } else {
        const cfg = await window.ide.hubStartLocal("auto");
        setUrl(cfg.url);
        setLocalRunning(cfg.localRunning);
        await refreshHub();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const selectedDevice = devices.find((d) => d.capabilities.node_id === selectedNodeId) ?? null;

  const handleSelectDevice = (nodeId: string) => {
    selectedRef.current = nodeId;
    setSelectedNodeId(nodeId);
    setScreenUrl(null);
    setLastClick(null);
    void loadScreen(nodeId);
  };

  const handleCapture = async () => {
    if (!selectedDevice || capturing) return;
    setCapturing(true);
    setError(null);
    try {
      await window.ide.hubSendCommand(selectedDevice.capabilities.node_id, { action: "screenshot" });
      await loadScreen(selectedDevice.capabilities.node_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCapturing(false);
    }
  };

  const handleScreenClick = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!selectedDevice) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const sw = selectedDevice.capabilities.screen_width || 1280;
    const sh = selectedDevice.capabilities.screen_height || 720;
    const x = Math.round(((e.clientX - rect.left) / rect.width) * sw);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * sh);
    setLastClick(`(${x}, ${y})`);
    try {
      await window.ide.hubSendCommand(selectedDevice.capabilities.node_id, {
        action: "click",
        x,
        y,
        button: "left",
      });
      await window.ide.hubSendCommand(selectedDevice.capabilities.node_id, { action: "screenshot" });
      await loadScreen(selectedDevice.capabilities.node_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const msg = chatInput.trim();
    if (!msg || sendingChat) return;
    setSendingChat(true);
    setError(null);
    try {
      await window.ide.hubPostChat(selectedDevice?.capabilities.name, msg);
      setChatInput("");
      await refreshHub();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSendingChat(false);
    }
  };

  const visibleChat = selectedDevice
    ? chat.filter(
        (m) =>
          !m.device ||
          m.device === selectedDevice.capabilities.name ||
          m.device === selectedDevice.capabilities.node_id,
      )
    : chat;

  return (
    <div className="devices-pane">
      <form className="hub-bar" onSubmit={(e) => void handleConnect(e)}>
        <span
          className={`status-dot ${connected ? "live" : ""}`}
          title={connected ? "Connected" : "Offline"}
        />
        <input
          className="commit-input"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="http://127.0.0.1:7700"
        />
        <button
          type="button"
          className={`icon-btn ${showToken || token ? "hub-tok-on" : ""}`}
          title="Hub Bearer token"
          onClick={() => setShowToken((v) => !v)}
        >
          <KeyRound size={12} />
        </button>
        <button
          type="submit"
          className="preset-btn"
          style={{ padding: "4px 8px", fontSize: 11.5 }}
          disabled={loading}
          title="Connect to manta-hub"
        >
          <RefreshCw size={11} />
          <span>Sync</span>
        </button>
        <button
          type="button"
          className={`preset-btn ${localRunning ? "" : "primary"}`}
          style={{ padding: "4px 8px", fontSize: 11.5 }}
          disabled={loading}
          onClick={() => void handleToggleLocalHub()}
          title={localRunning ? "Stop local manta-hub" : "Start local manta-hub on :7700"}
        >
          {localRunning ? <Square size={10} /> : <Play size={10} />}
          <span>{localRunning ? "Stop" : "Local Hub"}</span>
        </button>
      </form>

      {showToken && (
        <div className="hub-token-row">
          <input
            className="commit-input"
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Optional Hub Bearer token..."
          />
        </div>
      )}

      {error && (
        <div className="git-toast err">
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {error}
          </span>
          <button
            style={{ border: "none", background: "transparent", color: "inherit" }}
            onClick={() => setError(null)}
          >
            ✕
          </button>
        </div>
      )}

      <div className="device-list">
        {devices.length === 0 ? (
          <div className="hub-empty">
            {connected
              ? "Hub connected — no remote nodes online yet. Run `manta-node` on a PC or Pi."
              : "Click `Local Hub` to start manta-hub, or enter your Tailscale Hub URL above."}
          </div>
        ) : (
          devices.map((d) => {
            const c = d.capabilities;
            const active = c.node_id === selectedNodeId;
            return (
              <div
                key={c.node_id}
                className={`device-card ${active ? "active" : ""}`}
                onClick={() => handleSelectDevice(c.node_id)}
              >
                <div className="device-card-top">
                  <span className="device-name">
                    <span className={`status-dot ${d.online ? "live" : ""}`} />
                    <Monitor size={12} color={active ? "#6e88ff" : "#8a8f98"} />
                    <span>{c.name}</span>
                  </span>
                  <div className="wt-badges">
                    <span className="pill pill-main">{c.os}</span>
                    {d.leased_by && <span className="pill pill-unread">{d.leased_by}</span>}
                  </div>
                </div>
                {d.needs_help && (
                  <div className="help-alert" onClick={(e) => e.stopPropagation()}>
                    <span className="help-alert-text">
                      <AlertTriangle size={11} />
                      <span>{d.needs_help}</span>
                    </span>
                    <button
                      className="preset-btn"
                      style={{ padding: "2px 6px", fontSize: 10.5 }}
                      onClick={() => {
                        void window.ide
                          .hubResolveHelp(c.node_id)
                          .then(() => refreshHub())
                          .catch((err) =>
                            setError(err instanceof Error ? err.message : String(err)),
                          );
                      }}
                    >
                      Resolve
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {selectedDevice && (
        <div className="device-stage">
          <DeviceScreen
            device={selectedDevice}
            screenUrl={screenUrl}
            capturing={capturing}
            lastClick={lastClick}
            onCapture={() => void handleCapture()}
            onClickScreen={(e) => void handleScreenClick(e)}
          />
          <DeviceChat
            deviceName={selectedDevice.capabilities.name}
            messages={visibleChat}
            input={chatInput}
            sending={sendingChat}
            onInputChange={setChatInput}
            onSend={(e) => void handleSendChat(e)}
          />
        </div>
      )}
    </div>
  );
}
