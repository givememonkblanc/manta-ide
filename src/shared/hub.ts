export interface HubConfig {
  url: string;
  token: string;
}

export interface HubDeviceCapabilities {
  node_id: string;
  name: string;
  kind: string;
  os: string;
  arch: string;
  tags: string[];
  screen_width: number;
  screen_height: number;
  has_screen: boolean;
  has_shell: boolean;
}

export interface HubDeviceView {
  capabilities: HubDeviceCapabilities;
  online: boolean;
  leased_by: string | null;
  screen_version: number;
  needs_help?: string | null;
  last_screenshot_mime?: string | null;
}

export type HubNodeCommand =
  | { action: "screenshot" }
  | { action: "click"; x: number; y: number; button: string }
  | { action: "type_text"; text: string }
  | { action: "key_press"; key: string }
  | { action: "shell"; command: string; timeout_secs: number };

export interface HubChatEntry {
  sender: string;
  device: string;
  text: string;
  tool_events: string[];
}
