const SERVER = "http://127.0.0.1:8787";

const els = {
  status: document.getElementById("status"),
  sessionId: document.getElementById("sessionId"),
  newBtn: document.getElementById("newSessionBtn"),
  forkBtn: document.getElementById("forkBtn"),
  stateBtn: document.getElementById("stateBtn"),
  contractBtn: document.getElementById("contractBtn"),
  chatLog: document.getElementById("chatLog"),
  chatInput: document.getElementById("chatInput"),
  sendBtn: document.getElementById("sendBtn"),
};

let sessionId = null;

function setStatus(text) {
  els.status.textContent = text;
}

function clearChat() {
  els.chatLog.innerHTML = "";
}

function setSession(sid) {
  sessionId = sid;
  els.sessionId.textContent = sid;
  saveLastSessionId(sid);
}

async function loadAndRenderHistory(sid) {
  clearChat();
  const events = await apiGetHistory(sid);

  for (const ev of events) {
    if (ev.role === "user") appendMessage("you", ev.content);
    else if (ev.role === "assistant") appendMessage("ai", ev.content);
    else appendMessage(ev.role, ev.content);
  }
}

function appendMessage(role, initialText = "") {
  const wrap = document.createElement("div");
  wrap.className = `msg ${role}`;

  const bubble = document.createElement("div");
  bubble.className = "bubble";
  bubble.textContent = initialText;

  wrap.appendChild(bubble);
  els.chatLog.appendChild(wrap);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;

  return { wrap, bubble };
}

async function apiHealth() {
  const r = await fetch(`${SERVER}/health`);
  if (!r.ok) throw new Error(`health ${r.status}`);
  return r.json();
}

async function apiNewSession() {
  const r = await fetch(`${SERVER}/session/new`, { method: "POST" });
  if (!r.ok) throw new Error(`session/new ${r.status}`);
  const j = await r.json();
  return j.session_id;
}

async function apiFork(sid) {
  const r = await fetch(`${SERVER}/fork`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: sid }),
  });
  if (!r.ok) throw new Error(`fork ${r.status}`);
  const j = await r.json();
  return j.session_id;
}

async function apiGetState(sid) {
  const r = await fetch(
    `${SERVER}/state?session_id=${encodeURIComponent(sid)}`,
  );
  if (!r.ok) throw new Error(`state ${r.status}`);
  return (await r.json()).state;
}

async function apiGetContract(sid) {
  const r = await fetch(
    `${SERVER}/contract?session_id=${encodeURIComponent(sid)}`,
  );
  if (!r.ok) throw new Error(`contract ${r.status}`);
  return (await r.json()).contract;
}

/**
 * Streams SSE from POST /chat by parsing the text/event-stream response.
 * We avoid EventSource because it cannot POST.
 */
async function streamChat(
  sid,
  message,
  { onDelta, onMeta, onDone, onError } = {},
) {
  const r = await fetch(`${SERVER}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: sid, message }),
  });

  if (!r.ok) {
    const text = await r.text().catch(() => "");
    throw new Error(`chat ${r.status}: ${text}`);
  }

  const reader = r.body.getReader();
  const decoder = new TextDecoder("utf-8");

  let buf = "";
  let eventType = null;
  let eventData = "";

  const flushEvent = () => {
    if (!eventType) return;
    let payload = null;
    try {
      payload = eventData ? JSON.parse(eventData) : {};
    } catch {
      payload = { raw: eventData };
    }

    if (eventType === "delta") onDelta?.(payload.text || "");
    else if (eventType === "meta") onMeta?.(payload);
    else if (eventType === "done") onDone?.(payload);
    else if (eventType === "error") onError?.(payload);

    eventType = null;
    eventData = "";
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buf += decoder.decode(value, { stream: true });

    // SSE frames are separated by a blank line
    let idx;
    while ((idx = buf.indexOf("\n\n")) !== -1) {
      const frame = buf.slice(0, idx);
      buf = buf.slice(idx + 2);

      // parse frame lines
      const lines = frame.split("\n").map((l) => l.trimEnd());
      for (const line of lines) {
        if (line.startsWith("event:")) {
          eventType = line.slice("event:".length).trim();
        } else if (line.startsWith("data:")) {
          // data can appear multiple times; concatenate
          const chunk = line.slice("data:".length).trim();
          eventData += chunk;
        }
      }
      flushEvent();
    }
  }
}

async function ensureSession() {
  if (sessionId) return sessionId;
  const sid = await apiNewSession();
  setSession(sid);
  return sid;
}


async function onSend() {
  const text = els.chatInput.value.trim();
  if (!text) return;

  const sid = await ensureSession();
  els.chatInput.value = "";

  appendMessage("you", text);
  const ai = appendMessage("ai", "");

  setStatus("streaming…");

  try {
    await streamChat(sid, text, {
      onDelta: (d) => {
        ai.bubble.textContent += d;
        els.chatLog.scrollTop = els.chatLog.scrollHeight;
      },
      onDone: () => setStatus("connected"),
      onError: (e) => {
        setStatus("error");
        ai.bubble.textContent += `\n\n[error] ${e.error || JSON.stringify(e)}`;
      },
    });
  } catch (e) {
    setStatus("error");
    ai.bubble.textContent += `\n\n[error] ${e.message}`;
  }
}

async function ensureSession() {
  if (sessionId) return sessionId;
  const sid = await apiNewSession();
  setSession(sid);
  return sid;
}

  els.sendBtn.addEventListener("click", onSend);
  els.chatInput.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") onSend();
  });

  els.newBtn.addEventListener("click", async () => {
    sessionId = await apiNewSession();
    els.sessionId.textContent = sessionId;
    appendMessage("system", `New session: ${sessionId}`);
  });

  els.newBtn.addEventListener("click", async () => {
    const sid = await apiNewSession();
    setSession(sid);
    await loadAndRenderHistory(sid);
    appendMessage("system", `New session: ${sid}`);
  });

  els.forkBtn.addEventListener("click", async () => {
    if (!sessionId) await ensureSession();
    const newId = await apiFork(sessionId);
    appendMessage("system", `Forked ${sessionId} → ${newId}`);
    sessionId = newId;
    els.sessionId.textContent = sessionId;
  });

  els.newBtn.addEventListener("click", async () => {
    const sid = await apiNewSession();
    setSession(sid);
    await loadAndRenderHistory(sid);
    appendMessage("system", `New session: ${sid}`);
  });

  els.stateBtn.addEventListener("click", async () => {
    if (!sessionId) await ensureSession();
    const st = await apiGetState(sessionId);
    appendMessage("state", st);
  });

  els.contractBtn.addEventListener("click", async () => {
    if (!sessionId) await ensureSession();
    const c = await apiGetContract(sessionId);
    appendMessage("contract", c);
  });
}

const LS_LAST_SESSION = "pact:lastSessionId";

function saveLastSessionId(sid) {
  try {
    localStorage.setItem(LS_LAST_SESSION, sid);
  } catch {}
}

function loadLastSessionId() {
  try {
    return localStorage.getItem(LS_LAST_SESSION);
  } catch {
    return null;
  }
}

async function init() {
  setStatus("connecting…");
  try {
    const h = await apiHealth();
    setStatus(h.ok ? "connected" : "unknown");
  } catch {
    setStatus("server not reachable");
  }

  // Auto-resume
  const last = loadLastSessionId();
  if (last) {
    setSession(last);
    try { await loadAndRenderHistory(last); }
    catch { /* if missing, we'll just create later */ }
  }

  setupEventListeners();
}

init();
