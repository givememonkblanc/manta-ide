/**
 * Self-contained Mobile-First Dark Manta Web App (Modern Web Chat + Terminal + Media + Devices).
 * Served directly by MantaRemoteServer over Tailscale/LAN with Bearer/session token auth.
 */
export function renderMobileAppHtml(): string {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover" />
<title>Manta Remote</title>
<style>
  :root {
    color-scheme: dark;
    --bg: #08090a; --s1: #0f1011; --s2: #141516; --s3: #1b1d20;
    --line: #23252a; --ink: #f7f8f8; --muted: #8a8f98; --pri: #4d6bfe; --pri-h: #6e88ff;
    --ok: #27a644; --warn: #e5a93c; --err: #e5534b;
  }
  * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
  html, body { margin: 0; padding: 0; height: 100%; background: var(--bg); color: var(--ink); font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; }
  body { display: flex; flex-direction: column; overflow: hidden; }
  header {
    height: 50px; flex-shrink: 0; padding: 0 14px;
    display: flex; align-items: center; justify-content: space-between;
    background: var(--s1); border-bottom: 1px solid var(--line);
  }
  .brand { display: flex; align-items: center; gap: 9px; font-weight: 600; font-size: 15px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); display: inline-block; flex-shrink: 0; }
  .dot.live { background: var(--ok); box-shadow: 0 0 8px rgba(39,166,68,.8); }
  .pill { font-size: 11px; padding: 2px 8px; border-radius: 999px; background: rgba(77,107,254,.18); color: #8ea4ff; }
  main { flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
  .panel { display: none; flex: 1; min-height: 0; flex-direction: column; }
  .panel.active { display: flex; }
  .tabs-bar {
    display: flex; gap: 6px; padding: 8px 10px; overflow-x: auto; flex-shrink: 0;
    background: var(--s1); border-bottom: 1px solid var(--line); scrollbar-width: none;
  }
  .tabs-bar::-webkit-scrollbar, .quick-keys::-webkit-scrollbar { display: none; }
  .chip {
    display: inline-flex; align-items: center; gap: 6px; padding: 6px 11px;
    border-radius: 999px; border: 1px solid var(--line); background: var(--s2);
    color: var(--muted); font-size: 12px; white-space: nowrap; cursor: pointer;
  }
  .chip.active { background: rgba(77,107,254,.2); border-color: rgba(77,107,254,.6); color: var(--ink); }
  .chat-feed {
    flex: 1; min-height: 0; overflow-y: auto; padding: 14px 12px;
    display: flex; flex-direction: column; gap: 12px;
  }
  .msg { display: flex; flex-direction: column; gap: 6px; max-width: 92%; }
  .msg.user { align-self: flex-end; align-items: flex-end; }
  .msg.assistant { align-self: flex-start; align-items: flex-start; width: 100%; max-width: 100%; }
  .bubble {
    padding: 10px 13px; border-radius: 14px; line-height: 1.55; font-size: 13.5px;
    white-space: pre-wrap; word-break: break-word;
  }
  .msg.user .bubble { background: var(--pri); color: #fff; border-bottom-right-radius: 4px; }
  .msg.assistant .bubble { background: var(--s1); border: 1px solid var(--line); color: #e2e6ef; border-bottom-left-radius: 4px; width: 100%; }
  .bubble code { font-family: ui-monospace, monospace; background: rgba(255,255,255,.08); padding: 1px 5px; border-radius: 4px; font-size: 12px; }
  .bubble pre { margin: 8px 0 0; padding: 10px; border-radius: 8px; background: var(--bg); border: 1px solid var(--line); overflow-x: auto; font-size: 12px; }
  .bubble pre code { background: transparent; padding: 0; }
  .tool-list { display: flex; flex-direction: column; gap: 5px; width: 100%; }
  details.tool-card {
    background: var(--s2); border: 1px solid var(--line); border-radius: 9px;
    padding: 6px 10px; font-size: 12px; color: var(--muted);
  }
  details.tool-card summary { cursor: pointer; display: flex; align-items: center; gap: 6px; font-family: ui-monospace, monospace; color: #c7d2fe; list-style: none; }
  details.tool-card pre { margin: 6px 0 0; padding: 8px; background: var(--bg); border-radius: 6px; font-size: 11px; overflow-x: auto; color: var(--muted); }
  .msg-imgs { display: flex; flex-wrap: wrap; gap: 8px; width: 100%; }
  .msg-imgs img { max-width: 100%; max-height: 220px; border-radius: 10px; border: 1px solid var(--line); display: block; }
  .term-out {
    flex: 1; min-height: 0; overflow-y: auto; padding: 12px;
    font-family: ui-monospace, "JetBrains Mono", monospace; font-size: 12.5px; line-height: 1.5;
    white-space: pre-wrap; word-break: break-word; color: #d6dbe6; background: var(--bg);
  }
  .quick-keys {
    display: flex; gap: 6px; padding: 6px 10px; overflow-x: auto; flex-shrink: 0;
    background: var(--s1); border-top: 1px solid var(--line); scrollbar-width: none;
  }
  .qbtn {
    border: 1px solid var(--line); background: var(--s2); color: var(--ink);
    border-radius: 7px; padding: 5px 10px; font-size: 12px; font-family: ui-monospace, monospace; white-space: nowrap;
  }
  .composer {
    display: flex; gap: 8px; padding: 9px 10px; flex-shrink: 0;
    background: var(--s1); border-top: 1px solid var(--line);
  }
  .composer input {
    flex: 1; min-width: 0; background: var(--bg); border: 1px solid var(--line);
    border-radius: 10px; padding: 10px 12px; color: var(--ink); font-size: 14px; outline: none;
  }
  .composer input:focus { border-color: var(--pri); }
  .btn {
    border: none; border-radius: 10px; padding: 9px 14px; font-weight: 600; font-size: 13px;
    background: var(--pri); color: #fff; cursor: pointer; flex-shrink: 0;
  }
  .btn.danger { background: var(--err); }
  .btn.sec { background: var(--s2); border: 1px solid var(--line); color: var(--ink); }
  .cards { padding: 12px; display: flex; flex-direction: column; gap: 12px; overflow-y: auto; flex: 1; }
  .card {
    background: var(--s1); border: 1px solid var(--line); border-radius: 12px; padding: 12px;
    display: flex; flex-direction: column; gap: 8px;
  }
  .card img { width: 100%; border-radius: 8px; border: 1px solid var(--line); display: block; cursor: crosshair; }
  .meta { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--muted); }
  nav.bottom {
    height: 58px; flex-shrink: 0; display: grid; grid-template-columns: repeat(4, 1fr);
    background: var(--s1); border-top: 1px solid var(--line); padding-bottom: env(safe-area-inset-bottom);
  }
  nav.bottom button {
    border: none; background: transparent; color: var(--muted);
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    font-size: 11px; font-weight: 600; cursor: pointer;
  }
  nav.bottom button.active { color: #8ea4ff; }
  .auth-gate {
    position: fixed; inset: 0; z-index: 50; background: var(--bg);
    display: flex; align-items: center; justify-content: center; padding: 20px;
  }
  .auth-box {
    width: 100%; max-width: 360px; background: var(--s1); border: 1px solid var(--line);
    border-radius: 14px; padding: 20px; display: flex; flex-direction: column; gap: 12px;
  }
  .auth-box h2 { margin: 0; font-size: 18px; }
  .auth-box p { margin: 0; font-size: 12.5px; color: var(--muted); }
  .err { color: #fecaca; font-size: 12px; }
  .empty { padding: 28px 16px; text-align: center; color: var(--muted); font-size: 13px; line-height: 1.55; }
</style>
</head>
<body>
  <div id="authGate" class="auth-gate" style="display:none">
    <form class="auth-box" id="authForm">
      <h2>Manta Remote</h2>
      <p>Manta IDE 상단 Mobile 버튼에 표시된 접속 토큰을 입력하세요.</p>
      <input id="tokInput" type="password" placeholder="Bearer token..." autocomplete="off" />
      <div id="authErr" class="err"></div>
      <button type="submit" class="btn">Connect</button>
    </form>
  </div>

  <header>
    <div class="brand">
      <span id="connDot" class="dot"></span>
      <span>Manta Remote</span>
    </div>
    <span id="statusPill" class="pill">connecting...</span>
  </header>

  <main>
    <section id="tab-chat" class="panel active">
      <div id="chatBar" class="tabs-bar"></div>
      <div id="chatFeed" class="chat-feed"></div>
      <form id="chatForm" class="composer">
        <input id="chatInput" placeholder="Ask Manta anything..." autocomplete="off" />
        <button id="chatSubmitBtn" type="submit" class="btn">Send</button>
      </form>
    </section>

    <section id="tab-terminal" class="panel">
      <div id="sessionBar" class="tabs-bar"></div>
      <div id="termOut" class="term-out">Select or spawn a terminal session above.</div>
      <div class="quick-keys">
        <button class="qbtn" data-key="\\n">↵ Enter</button>
        <button class="qbtn" data-key="y\\n">y</button>
        <button class="qbtn" data-key="n\\n">n</button>
        <button class="qbtn" data-key="\\x03">Ctrl+C</button>
        <button class="qbtn" id="spawnShellBtn">+ shell</button>
      </div>
      <form id="sendForm" class="composer">
        <input id="sendInput" placeholder="Send command to terminal..." autocomplete="off" />
        <button type="submit" class="btn">Run</button>
      </form>
    </section>

    <section id="tab-media" class="panel">
      <div id="mediaList" class="cards"></div>
    </section>

    <section id="tab-devices" class="panel">
      <div id="deviceList" class="cards"></div>
    </section>
  </main>

  <nav class="bottom">
    <button class="active" data-tab="chat">Chat <span id="chatCount"></span></button>
    <button data-tab="terminal">Terminal <span id="agentCount"></span></button>
    <button data-tab="media">Media <span id="mediaCount"></span></button>
    <button data-tab="devices">Devices <span id="deviceCount"></span></button>
  </nav>

<script>
(function() {
  const qs = new URLSearchParams(location.search);
  let token = qs.get("token") || sessionStorage.getItem("manta_remote_token") || "";
  if (qs.has("token")) {
    sessionStorage.setItem("manta_remote_token", token);
    history.replaceState({}, "", location.pathname);
  }

  let state = { repos: [], chats: [], terminals: [], media: [], devices: [] };
  let activeChatId = null;
  let activeSessionId = null;
  const buffers = new Map();
  let evtSource = null;

  const stripAnsi = (s) => s.replace(/\\x1b\\[[0-9;?]*[a-zA-Z]/g, "").replace(/\\r/g, "");
  const escapeHtml = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));

  function renderSimpleMd(raw) {
    const parts = String(raw || "").split(/(\`\`\`[\\s\\S]*?\`\`\`)/g);
    return parts.map((p) => {
      if (p.startsWith("\`\`\`") && p.endsWith("\`\`\`")) {
        const inner = p.slice(3, -3).replace(/^[^\\n]*\\n/, "");
        return "<pre><code>" + escapeHtml(inner) + "</code></pre>";
      }
      return escapeHtml(p)
        .replace(/\`([^\`]+)\`/g, "<code>$1</code>")
        .replace(/\\*\\*([^\\*]+)\\*\\*/g, "<strong>$1</strong>");
    }).join("");
  }

  async function api(method, path, body) {
    const res = await fetch(path, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) {
      document.getElementById("authGate").style.display = "flex";
      document.getElementById("authErr").textContent = "Invalid or expired token.";
      throw new Error("Unauthorized");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ("HTTP " + res.status));
    return data;
  }

  function renderChat() {
    const bar = document.getElementById("chatBar");
    const feed = document.getElementById("chatFeed");
    const chats = state.chats || [];
    document.getElementById("chatCount").textContent = chats.length ? "(" + chats.length + ")" : "";
    if (!activeChatId || !chats.some((c) => c.id === activeChatId)) {
      activeChatId = chats[0]?.id || null;
    }

    bar.innerHTML = "";
    const newBtn = document.createElement("button");
    newBtn.className = "chip";
    newBtn.textContent = "+ New Chat";
    newBtn.onclick = async () => {
      const res = await api("POST", "/api/chat/threads", { backend: "manta-native", mode: "build" });
      if (res.thread?.id) activeChatId = res.thread.id;
      await refreshState();
    };
    bar.appendChild(newBtn);

    for (const c of chats) {
      const btn = document.createElement("button");
      btn.className = "chip" + (c.id === activeChatId ? " active" : "");
      btn.innerHTML = '<span class="dot ' + (c.busy ? "live" : "") + '"></span>' + escapeHtml(c.title);
      btn.onclick = () => { activeChatId = c.id; renderChat(); };
      bar.appendChild(btn);
    }

    const active = chats.find((c) => c.id === activeChatId) || null;
    const submitBtn = document.getElementById("chatSubmitBtn");
    if (active?.busy) {
      submitBtn.textContent = "Stop";
      submitBtn.className = "btn danger";
    } else {
      submitBtn.textContent = "Send";
      submitBtn.className = "btn";
    }

    if (!active || active.messages.length === 0) {
      feed.innerHTML = '<div class="empty"><strong>Manta Web Chat</strong><br/>Send a message below to chat with your coding agent on this machine.</div>';
      return;
    }

    feed.innerHTML = active.messages.map((m) => {
      const toolsHtml = (m.toolCalls && m.toolCalls.length)
        ? '<div class="tool-list">' + m.toolCalls.map((tc) => {
            const icon = tc.status === "completed" ? "✓" : tc.status === "failed" ? "✗" : "⚙";
            const body = [tc.args ? "args: " + tc.args : "", tc.output || ""].filter(Boolean).join("\\n");
            return '<details class="tool-card"><summary>' + icon + ' ' + escapeHtml(tc.name) + '</summary>' + (body ? '<pre>' + escapeHtml(body.slice(0, 600)) + '</pre>' : '') + '</details>';
          }).join("") + '</div>'
        : "";
      const imgsHtml = (m.images && m.images.length)
        ? '<div class="msg-imgs">' + m.images.map((im) => '<img src="' + escapeHtml(im.dataUrl) + '" alt="' + escapeHtml(im.fileName) + '" />').join("") + '</div>'
        : "";
      const contentHtml = m.content ? '<div class="bubble">' + renderSimpleMd(m.content) + (m.streaming ? " ▍" : "") + '</div>' : (m.streaming ? '<div class="bubble" style="color:var(--muted)">Thinking...</div>' : "");
      return '<div class="msg ' + m.role + '">' + toolsHtml + contentHtml + imgsHtml + '</div>';
    }).join("");
    feed.scrollTop = feed.scrollHeight;
  }

  function renderTabs() {
    const bar = document.getElementById("sessionBar");
    bar.innerHTML = "";
    const terms = state.terminals || [];
    document.getElementById("agentCount").textContent = terms.length ? "(" + terms.length + ")" : "";
    if (!activeSessionId || !terms.some((t) => t.id === activeSessionId)) {
      activeSessionId = terms[0]?.id || null;
    }
    for (const t of terms) {
      const btn = document.createElement("button");
      btn.className = "chip" + (t.id === activeSessionId ? " active" : "");
      btn.innerHTML = '<span class="dot ' + (t.running ? "live" : "") + '"></span>' + escapeHtml(t.title);
      btn.onclick = () => selectSession(t.id);
      bar.appendChild(btn);
    }
    renderTerminalOutput();
  }

  async function selectSession(id) {
    activeSessionId = id;
    renderTabs();
    if (!buffers.has(id)) {
      try {
        const snap = await api("GET", "/api/terminals/" + encodeURIComponent(id) + "/buffer");
        buffers.set(id, stripAnsi(snap.buffer || ""));
      } catch {}
    }
    renderTerminalOutput();
  }

  function renderTerminalOutput() {
    const el = document.getElementById("termOut");
    if (!activeSessionId) {
      el.textContent = "No running terminal sessions yet. Tap '+ shell' below.";
      return;
    }
    el.textContent = buffers.get(activeSessionId) || "(Waiting for output...)";
    el.scrollTop = el.scrollHeight;
  }

  function renderMedia() {
    const box = document.getElementById("mediaList");
    const items = (state.media || []).slice().reverse();
    document.getElementById("mediaCount").textContent = items.length ? "(" + items.length + ")" : "";
    if (!items.length) {
      box.innerHTML = '<div class="empty">No inline images yet.<br/>Agents can push screenshots via <code>manta-ctl display-image &lt;path&gt;</code></div>';
      return;
    }
    box.innerHTML = items.map((m) =>
      '<div class="card"><div class="meta"><strong>' + escapeHtml(m.caption || m.fileName) + '</strong><span>' + new Date(m.createdAt).toLocaleTimeString() + '</span></div>'
      + '<a href="/api/media/' + encodeURIComponent(m.id) + '?token=' + encodeURIComponent(token) + '" target="_blank">'
      + '<img src="/api/media/' + encodeURIComponent(m.id) + '?token=' + encodeURIComponent(token) + '" alt="' + escapeHtml(m.fileName) + '" />'
      + '</a></div>'
    ).join("");
  }

  function renderDevices() {
    const box = document.getElementById("deviceList");
    const devs = state.devices || [];
    document.getElementById("deviceCount").textContent = devs.length ? "(" + devs.length + ")" : "";
    if (!devs.length) {
      box.innerHTML = '<div class="empty">No remote devices connected to manta-hub yet.</div>';
      return;
    }
    box.innerHTML = "";
    for (const d of devs) {
      const c = d.capabilities;
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = '<div class="meta"><strong><span class="dot ' + (d.online ? "live" : "") + '"></span> ' + escapeHtml(c.name) + ' (' + escapeHtml(c.os) + ')</strong><span>' + c.screen_width + '×' + c.screen_height + '</span></div>';
      if (c.has_screen) {
        const img = document.createElement("img");
        img.src = "/api/devices/" + encodeURIComponent(c.node_id) + "/screen?token=" + encodeURIComponent(token) + "&v=" + Date.now();
        img.onerror = () => { img.style.display = "none"; };
        img.onclick = async (e) => {
          const r = img.getBoundingClientRect();
          const x = Math.round(((e.clientX - r.left) / r.width) * (c.screen_width || 1280));
          const y = Math.round(((e.clientY - r.top) / r.height) * (c.screen_height || 720));
          await api("POST", "/api/devices/" + encodeURIComponent(c.node_id) + "/command", { action: "click", x, y, button: "left" });
          await api("POST", "/api/devices/" + encodeURIComponent(c.node_id) + "/command", { action: "screenshot" });
          img.src = "/api/devices/" + encodeURIComponent(c.node_id) + "/screen?token=" + encodeURIComponent(token) + "&v=" + Date.now();
        };
        card.appendChild(img);
      }
      box.appendChild(card);
    }
  }

  async function refreshState() {
    const data = await api("GET", "/api/state");
    state = data;
    document.getElementById("authGate").style.display = "none";
    document.getElementById("connDot").className = "dot live";
    document.getElementById("statusPill").textContent = "connected";
    renderChat();
    renderTabs();
    renderMedia();
    renderDevices();
  }

  function connectStream() {
    if (evtSource) evtSource.close();
    evtSource = new EventSource("/api/stream?token=" + encodeURIComponent(token));
    evtSource.addEventListener("chat", (e) => {
      const ev = JSON.parse(e.data);
      if (ev.type === "thread-updated" || ev.type === "turn-done") {
        const idx = (state.chats || []).findIndex((c) => c.id === ev.threadId);
        if (idx >= 0 && ev.thread) state.chats[idx] = ev.thread;
        else if (ev.thread) state.chats.push(ev.thread);
        renderChat();
      } else if (ev.type === "message-delta") {
        const t = (state.chats || []).find((c) => c.id === ev.threadId);
        const m = t?.messages.find((x) => x.id === ev.messageId);
        if (m && ev.delta) { m.content += ev.delta; renderChat(); }
      } else if (ev.type === "tool-call") {
        const t = (state.chats || []).find((c) => c.id === ev.threadId);
        const m = t?.messages.find((x) => x.id === ev.messageId);
        if (m && ev.toolCall) {
          m.toolCalls = m.toolCalls || [];
          const i = m.toolCalls.findIndex((x) => x.id === ev.toolCall.id);
          if (i >= 0) m.toolCalls[i] = { ...m.toolCalls[i], ...ev.toolCall };
          else m.toolCalls.push(ev.toolCall);
          renderChat();
        }
      }
    });
    evtSource.addEventListener("pty", (e) => {
      const ev = JSON.parse(e.data);
      buffers.set(ev.sessionId, ((buffers.get(ev.sessionId) || "") + stripAnsi(ev.data)).slice(-60000));
      if (ev.sessionId === activeSessionId) renderTerminalOutput();
    });
    evtSource.addEventListener("state", () => void refreshState());
    evtSource.addEventListener("media", () => void refreshState());
  }

  document.querySelectorAll("nav.bottom button").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll("nav.bottom button").forEach((b) => b.classList.remove("active"));
      document.querySelectorAll("section.panel").forEach((p) => p.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
    };
  });

  document.getElementById("chatForm").onsubmit = async (e) => {
    e.preventDefault();
    const active = (state.chats || []).find((c) => c.id === activeChatId);
    if (active?.busy) {
      await api("POST", "/api/chat/threads/" + encodeURIComponent(active.id) + "/cancel");
      return;
    }
    const inp = document.getElementById("chatInput");
    const val = inp.value.trim();
    if (!val) return;
    inp.value = "";
    let tid = activeChatId;
    if (!tid) {
      const res = await api("POST", "/api/chat/threads", { backend: "manta-native", mode: "build" });
      tid = res.thread.id;
      activeChatId = tid;
    }
    await api("POST", "/api/chat/threads/" + encodeURIComponent(tid) + "/send", { text: val });
  };

  document.querySelectorAll(".qbtn[data-key]").forEach((btn) => {
    btn.onclick = async () => {
      if (!activeSessionId) return;
      const raw = btn.dataset.key.replace(/\\\\n/g, "\\n").replace(/\\\\x03/g, "\\x03");
      await api("POST", "/api/terminals/" + encodeURIComponent(activeSessionId) + "/send", { text: raw });
    };
  });
  document.getElementById("spawnShellBtn").onclick = async () => {
    const wt = state.repos?.[0]?.worktrees?.[0]?.path;
    if (!wt) return;
    const res = await api("POST", "/api/terminals/spawn", { worktreePath: wt, preset: "shell" });
    await refreshState();
    if (res.session?.id) void selectSession(res.session.id);
  };
  document.getElementById("sendForm").onsubmit = async (e) => {
    e.preventDefault();
    const inp = document.getElementById("sendInput");
    const val = inp.value;
    if (!activeSessionId || !val.trim()) return;
    inp.value = "";
    await api("POST", "/api/terminals/" + encodeURIComponent(activeSessionId) + "/send", { text: val + "\\n" });
  };
  document.getElementById("authForm").onsubmit = async (e) => {
    e.preventDefault();
    token = document.getElementById("tokInput").value.trim();
    sessionStorage.setItem("manta_remote_token", token);
    try { await refreshState(); connectStream(); } catch {}
  };

  if (!token) document.getElementById("authGate").style.display = "flex";
  else refreshState().then(connectStream).catch(() => {});
})();
</script>
</body>
</html>`;
}
