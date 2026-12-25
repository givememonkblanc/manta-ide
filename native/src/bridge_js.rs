//! Injected browser shim implementing Manta IDE's `window.ide` contract over
//! the authenticated local Rust HTTP RPC + SSE server (zero Electron preload).

pub fn render_bridge_js(token: &str) -> String {
    format!(
        r#"(() => {{
  if (window.ide) return;
  const TOKEN = {token:?};
  const listeners = {{
    "terminal-data": new Set(),
    "terminal-exit": new Set(),
    "state-changed": new Set(),
    "preview-open": new Set(),
    "media-added": new Set(),
    "chat-event": new Set(),
  }};

  const es = new EventSource("/events?token=" + encodeURIComponent(TOKEN));
  for (const name of Object.keys(listeners)) {{
    es.addEventListener(name, (ev) => {{
      let payload;
      try {{ payload = JSON.parse(ev.data); }} catch {{ payload = ev.data; }}
      for (const cb of listeners[name]) {{
        try {{ cb(payload); }} catch {{}}
      }}
    }});
  }}

  async function call(method, args = []) {{
    const res = await fetch("/rpc/" + encodeURIComponent(method), {{
      method: "POST",
      headers: {{
        "Content-Type": "application/json",
        "Authorization": "Bearer " + TOKEN,
      }},
      body: JSON.stringify(args),
    }});
    const data = await res.json();
    if (!res.ok || data?.error) {{
      throw new Error(data?.error || ("RPC failed: " + method));
    }}
    return data.result;
  }}

  function sub(name, cb) {{
    listeners[name].add(cb);
    return () => listeners[name].delete(cb);
  }}

  window.ide = {{
    listRepos: () => call("listRepos"),
    pickRepoFolder: () => call("pickRepoFolder"),
    addRepo: (p) => call("addRepo", [p]),
    removeRepo: (p) => call("removeRepo", [p]),
    createWorktree: (params) => call("createWorktree", [params]),
    removeWorktree: (r, w, f, b) => call("removeWorktree", [r, w, Boolean(f), b || "none"]),
    listBranches: (r) => call("listBranches", [r]),
    detectSetupScript: (r) => call("detectSetupScript", [r]),
    listDir: (w, rel) => call("listDir", [w, rel || ""]),
    listAllFiles: (w) => call("listAllFiles", [w]),
    searchFiles: (w, q) => call("searchFiles", [w, q]),
    listTasks: (w) => call("listTasks", [w]),
    runTask: (w, t) => call("runTask", [w, t]),
    readFile: (w, rel) => call("readFile", [w, rel]),
    writeFile: (w, rel, c) => call("writeFile", [w, rel, c]),
    gitBranchSummary: (w, base) => call("gitBranchSummary", [w, base || ""]),
    gitBranchChanges: (w, base) => call("gitBranchChanges", [w, base || ""]),
    gitBranchDiff: (w, rel, base) => call("gitBranchDiff", [w, rel || "", base || ""]),
    mergeWorktree: (w, strategy, msg, cleanup) => call("mergeWorktree", [w, strategy, msg || "", Boolean(cleanup)]),
    gitStatus: (w) => call("gitStatus", [w]),
    gitDiff: (w, rel) => call("gitDiff", [w, rel || ""]),
    gitStage: (w, rel) => call("gitStage", [w, rel || ""]),
    gitUnstage: (w, rel) => call("gitUnstage", [w, rel || ""]),
    gitDiscard: (w, rel) => call("gitDiscard", [w, rel]),
    gitCommit: (w, msg) => call("gitCommit", [w, msg]),
    gitPush: (w) => call("gitPush", [w]),
    gitPull: (w) => call("gitPull", [w]),
    gitCreatePr: (w, t, b) => call("gitCreatePr", [w, t, b || ""]),
    getLayout: () => call("getLayout"),
    saveLayout: (l) => call("saveLayout", [l]),
    readClipboardText: async () => (navigator.clipboard ? navigator.clipboard.readText().catch(() => "") : ""),
    writeClipboardText: async (t) => {{ if (navigator.clipboard) await navigator.clipboard.writeText(t).catch(() => {{}}); }},
    listTerminals: () => call("listTerminals"),
    undoMerge: (p) => call("undoMerge", [p]),
    runCheck: (w, c, t) => call("runCheck", [w, c, t]),
    checkEnvironment: () => call("checkEnvironment", []),
    spawnTerminal: (w, p, c, r) => call("spawnTerminal", [w, p, c || 110, r || 32]),
    getTerminalBuffer: (id) => call("getTerminalBuffer", [id]),
    writeTerminal: (id, data) => {{ void call("writeTerminal", [id, data]); }},
    resizeTerminal: (id, c, r) => {{ void call("resizeTerminal", [id, c, r]); }},
    renameTerminal: (id, t) => call("renameTerminal", [id, t]),
    restartTerminal: (id) => call("restartTerminal", [id]),
    closeTerminal: (id) => call("closeTerminal", [id]),
    onTerminalData: (cb) => sub("terminal-data", cb),
    onTerminalExit: (cb) => sub("terminal-exit", cb),
    onStateChanged: (cb) => sub("state-changed", cb),
    onPreviewOpen: (cb) => sub("preview-open", cb),
    onMediaAdded: (cb) => sub("media-added", cb),
    capabilities: {{ remote: false, hub: false, embedded: false, imagePicker: false }},
    remoteStatus: async () => ({{ running: false, url: "", token: "", port: 0 }}),
    remoteStart: async () => ({{ running: false, url: "", token: "", port: 0 }}),
    remoteStop: async () => ({{ running: false, url: "", token: "", port: 0 }}),
    mediaList: async () => [],
    chatList: (w) => call("chatList", [w || ""]),
    chatCreate: (w, b, m) => call("chatCreate", [w, b || "manta-native", m || "build"]),
    chatSetMode: (id, m) => call("chatSetMode", [id, m]),
    chatSend: (id, t, imgs) => call("chatSend", [id, t, imgs || []]),
    chatCancel: (id) => call("chatCancel", [id]),
    chatDelete: (id) => call("chatDelete", [id]),
    chatPickImage: async () => null,
    onChatEvent: (cb) => sub("chat-event", cb),
    inspectEmbedded: async () => ({{ hasPlatformio: false, environments: [], ports: [] }}),
    createEmbedded: async () => {{}},
    runEmbedded: () => call("spawnTerminal", [".", "shell", 110, 32]),
    hubGetConfig: async () => ({{ url: "", token: "", localRunning: false }}),
    hubSetConfig: async (c) => ({{ ...c, localRunning: false }}),
    hubStartLocal: async () => ({{ url: "", token: "", localRunning: false }}),
    hubStopLocal: async () => ({{ url: "", token: "", localRunning: false }}),
    hubListDevices: async () => [],
    hubGetScreen: async () => null,
    hubSendCommand: async () => ({{ ok: false, output: "Hub not configured" }}),
    hubGetChat: async () => [],
    hubPostChat: async () => ({{ sender: "manta", device: "", text: "", tool_events: [] }}),
    hubResolveHelp: async () => {{}},
  }};
}})();"#
    )
}
