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

  // Terminal input goes out one request at a time per terminal, with everything typed in the
  // meantime merged into the next request. One request per keystroke could arrive out of order
  // (each is handled on its own connection) and competes with other requests for the WebView's
  // small per-host connection limit, which shows up as scrambled or late input.
  const termWrites = new Map();
  function writeTerminalQueued(id, data) {{
    let q = termWrites.get(id);
    if (!q) {{ q = {{ buf: "", busy: false }}; termWrites.set(id, q); }}
    q.buf += data;
    if (q.busy) return;
    q.busy = true;
    (async () => {{
      try {{
        while (q.buf) {{
          const chunk = q.buf;
          q.buf = "";
          try {{ await call("writeTerminal", [id, chunk]); }} catch {{}}
        }}
      }} finally {{
        q.busy = false;
        if (!q.buf) termWrites.delete(id);
      }}
    }})();
  }}

  function sub(name, cb) {{
    listeners[name].add(cb);
    return () => listeners[name].delete(cb);
  }}

  window.ide = {{
    computer: (request) => call("computer", [request]),
    listRepos: () => call("listRepos"),
    createFolderTeam: root => call("createFolderTeam", [root]),
    reviewFolderFile: (root, path, rel, expected) => call("reviewFolderFile", [root,path,rel,expected]),
    pickRepoFolder: (title) => call("pickRepoFolder", [title || ""]),
    addRepo: (p) => call("addRepo", [p]),
    removeRepo: (p) => call("removeRepo", [p]),
    createWorktree: (params) => call("createWorktree", [params]),
    removeWorktree: (r, w, f, b) => call("removeWorktree", [r, w, Boolean(f), b || "none"]),
    listBranches: (r) => call("listBranches", [r]),
    detectSetupScript: (r) => call("detectSetupScript", [r]),
    listDir: (w, rel) => call("listDir", [w, rel || ""]),
    listAllFiles: (w, q = "") => call("listAllFiles", [w, q]),
    readImage: (w, p) => call("readImage", [w, p]),
    searchFiles: (w, q) => call("searchFiles", [w, q]),
    share: (w, op, target) => call("share", [w, op, target]),
    aws: (w, op, target) => call("aws", [w, op, target]),
    cloudHosts: () => call("cloudHosts", []),
    cloud: (w, op, target) => call("cloud", [w, op, target]),
    deliveryPlan: (w) => call("deliveryPlan", [w]),
    listTasks: (w) => call("listTasks", [w]),
    runTask: (w, t) => call("runTask", [w, t]),
    readFile: (w, rel) => call("readFile", [w, rel]),
    writeFile: (w, rel, c) => call("writeFile", [w, rel, c]),
    docsList: (w, rel) => call("docsList", [w, rel || ""]),
    docsRead: (w, rel) => call("docsRead", [w, rel]),
    docsWrite: (w, rel, c) => call("docsWrite", [w, rel, c]),
    rulesStatus: (w) => call("rulesStatus", [w]),
    rulesApprove: (w, scope, file) => call("rulesApprove", [w, scope, file]),
    rulesReject: (w, scope, file) => call("rulesReject", [w, scope, file]),
    gitMergeBaseFile: (source, target, path) => call("gitMergeBaseFile", [source, target, path]),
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
    // Through the shell, not navigator.clipboard: the WebView would show a permission prompt.
    // navigator.clipboard is only the fallback (e.g. Linux without wl-clipboard/xclip).
    readClipboardText: () => call("readClipboardText", []).catch(() =>
      navigator.clipboard ? navigator.clipboard.readText().catch(() => "") : ""),
    writeClipboardText: async (t) => {{
      await call("writeClipboardText", [t]).catch(async () => {{
        if (navigator.clipboard) await navigator.clipboard.writeText(t).catch(() => {{}});
      }});
    }},
    listTerminals: () => call("listTerminals"),
    undoMerge: (p) => call("undoMerge", [p]),
    runCheck: (w, c, t) => call("runCheck", [w, c, t]),
    checkEnvironment: () => call("checkEnvironment", []),
    checkModelConnection: () => call("checkModelConnection", []),
    spawnTerminal: (w, p, c, r) => call("spawnTerminal", [w, p, c || 110, r || 32]),
    getTerminalBuffer: (id) => call("getTerminalBuffer", [id]),
    writeTerminal: (id, data) => writeTerminalQueued(id, data),
    resizeTerminal: (id, c, r) => {{ void call("resizeTerminal", [id, c, r]); }},
    renameTerminal: (id, t) => call("renameTerminal", [id, t]),
    restartTerminal: (id) => call("restartTerminal", [id]),
    closeTerminal: (id) => call("closeTerminal", [id]),
    onTerminalData: (cb) => sub("terminal-data", cb),
    onTerminalExit: (cb) => sub("terminal-exit", cb),
    onStateChanged: (cb) => sub("state-changed", cb),
    onPreviewOpen: (cb) => sub("preview-open", cb),
    capabilities: {{ imagePicker: false, directAgents: true }},
    chatList: (w) => call("chatList", [w || ""]),
    padoForeground: (...args) => call("padoForeground", args),
    padoCommands: name => call("padoCommands", [name || ""]),
    teamSources: w => call("teamSources", [w]),
    chatCreate: (w, b, m, link) => call("chatCreate", [w, b || "manta-native", m || "build", link || ""]),
    chatSetMode: (id, m) => call("chatSetMode", [id, m]),
    chatSend: (id, t, imgs, ctx) => call("chatSend", [id, t, imgs || [], ctx || ""]),
    gitLog: (w, since, limit) => call("gitLog", [w, since || "", limit || 50]),
    chatCancel: (id) => call("chatCancel", [id]),
    chatDelete: (id) => call("chatDelete", [id]),
    chatPickImage: async () => null,
    onChatEvent: (cb) => sub("chat-event", cb),
    checkUpdate: () => call("checkUpdate", []),
    pado: (path, query, body) => call("pado", [path, Object.entries(query || {{}}).map(([k, v]) => k + "=" + v).join("\n"), body === undefined ? "" : JSON.stringify(body)]),
    padoAttach: (name, cwd, c, r) => call("padoAttach", [name, cwd || "", c || 110, r || 32]),
  }};
}})();"#
    )
}
