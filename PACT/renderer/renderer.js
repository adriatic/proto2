
// ---- config ----
const SERVER = "http://127.0.0.1:8787";
import { renderMarkdown } from "./markdown.js";

// ---- sanity: prove the renderer loaded ----
window.addEventListener("error", (e) => alert(`[PACT renderer error]\n${e.message}`));
window.addEventListener("unhandledrejection", (e) => alert(`[PACT promise rejection]\n${e.reason}`));

console.log("[PACT] renderer loaded");
window.__PACT_LOADED = true;

// ---- DOM refs ----
const els = {
  status: document.getElementById("status"),
  sessionId: document.getElementById("sessionId"),

  newBtn: document.getElementById("newSessionBtn"),
  forkBtn: document.getElementById("forkBtn"),
  stateBtn: document.getElementById("stateBtn"),
  contractBtn: document.getElementById("contractBtn"),

  // Views
  chatView: document.getElementById("chatView"),
  panelView: document.getElementById("panelView"),

  // Chat
  chatLog: document.getElementById("chatLog"),
  chatInput: document.getElementById("chatInput"),
  stopBtn: document.getElementById("stopBtn"),
  sendBtn: document.getElementById("sendBtn"),

  // Panel
  panelTitle: document.getElementById("panelTitle"),
  panelBody: document.getElementById("panelBody"),
  panelRefreshBtn: document.getElementById("panelRefreshBtn"),
  panelCloseBtn: document.getElementById("panelCloseBtn"),
};

// Warn early if anything is missing
for (const [k, v] of Object.entries(els)) {
  if (!v) console.warn("[PACT] missing element:", k);
}

// ---- state ----
let sessionId = null;
const LS_LAST_SESSION = "pact:lastSessionId";

let isStreaming = false;
let currentAbort = null;

let panelMode = "chat"; // chat | state | contract

// ---- helpers ----
function setStatus(text) {
  if (els.status) els.status.textContent = text;
}

function setStreaming(on) {
  isStreaming = on;
  if (els.sendBtn) els.sendBtn.disabled = on;
  if (els.stopBtn) els.stopBtn.disabled = !on;
  if (els.chatInput) els.chatInput.disabled = on;
}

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

function clearChat() {
  if (els.chatLog) els.chatLog.innerHTML = "";
}

function appendMessage(role, initialText = "") {
  const wrap = document.createElement("div");
  wrap.className = `msg ${role}`;

  const bubble = document.createElement("div");
  bubble.className = "bubble";

  if (role === "ai") {
    bubble.innerHTML = renderMarkdown(initialText);
    enhanceCodeBlocks(bubble);
  } else {
    bubble.textContent = initialText;
  }

  wrap.appendChild(bubble);
  els.chatLog.appendChild(wrap);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;

  return { wrap, bubble };
}

function enhanceCodeBlocks(container) {
  const blocks = container.querySelectorAll("pre > code");

  blocks.forEach((codeEl) => {
    const pre = codeEl.parentElement;
    if (pre.dataset.enhanced) return;

    pre.dataset.enhanced = "true";

    const wrapper = document.createElement("div");
    wrapper.className = "codeBlock";

    const header = document.createElement("div");
    header.className = "codeHeader";

    const lang =
      (codeEl.className || "").replace("language-", "").trim() || "code";

    const label = document.createElement("span");
    label.textContent = lang;

    const copyBtn = document.createElement("button");
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(codeEl.textContent);
        copyBtn.textContent = "Copied";
        setTimeout(() => (copyBtn.textContent = "Copy"), 1200);
      } catch {
        copyBtn.textContent = "Failed";
      }
    });

    header.appendChild(label);
    header.appendChild(copyBtn);

    pre.replaceWith(wrapper);
    wrapper.appendChild(header);
    wrapper.appendChild(pre);
  });
}

function setSession(sid) {
  sessionId = sid;
  if (els.sessionId) els.sessionId.textContent = sid;
  saveLastSessionId(sid);
}

function showChatView() {
  panelMode = "chat";
  if (els.chatView) els.chatView.classList.add("active");
  if (els.panelView) els.panelView.classList.remove("active");
}

async function showPanel(mode) {
  panelMode = mode;

  if (els.chatView) els.chatView.classList.remove("active");
  if (els.panelView) els.panelView.classList.add("active");

  const sid = await ensureSession();

  if (mode === "state") {
    if (els.panelTitle) els.panelTitle.textContent = "STATE";
    if (els.panelBody) els.panelBody.textContent = await apiGetState(sid);
  } else if (mode === "contract") {
    if (els.panelTitle) els.panelTitle.textContent = "CONTRACT";
    if (els.panelBody) els.panelBody.textContent = await apiGetContract(sid);
  }
}

async function refreshPanel() {
  const sid = await ensureSession();
  if (panelMode === "state") {
    if (els.panelBody) els.panelBody.textContent = await apiGetState(sid);
  } else if (panelMode === "contract") {
    if (els.panelBody) els.panelBody.textContent = await apiGetContract(sid);
  }
}

// ---- API calls ----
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

async function apiGetHistory(sid, limit = 200) {
  const r = await fetch(
    `${SERVER}/history?session_id=${encodeURIComponent(sid)}&limit=${limit}`,
  );
  if (!r.ok) throw new Error(`history ${r.status}`);
  return (await r.json()).events;
}

// ---- SSE streaming chat (POST /chat) ----
async function streamChat(
  sid,
  message,
  { signal, onDelta, onMeta, onDone, onError } = {},
) {
  const r = await fetch(`${SERVER}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ session_id: sid, message }),
    signal,
  });

  if (!r.ok) {
    const t = await r.text().catch(() => "");
    throw new Error(`chat ${r.status}: ${t}`);
  }

  const reader = r.body.getReader();
  const decoder = new TextDecoder("utf-8");

  let buffer = "";
  let eventType = null;
  let eventData = "";

  const flush = () => {
    if (!eventType) return;

    let payload = {};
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

    buffer += decoder.decode(value, { stream: true });

    let idx;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);

      const lines = frame.split("\n");
      for (const line of lines) {
        if (line.startsWith("event:")) {
          eventType = line.slice(6).trim();
        } else if (line.startsWith("data:")) {
          eventData += line.slice(5).trim();
        }
      }
      flush();
    }
  }
}

// ---- flow helpers ----
async function ensureSession() {
  if (sessionId) return sessionId;
  const sid = await apiNewSession();
  setSession(sid);
  return sid;
}

async function loadAndRenderHistory(sid) {
  clearChat();
  const events = await apiGetHistory(sid, 300);

  for (const ev of events) {
    if (ev.role === "user") appendMessage("you", ev.content);
    else if (ev.role === "assistant") appendMessage("ai", ev.content);
    else if (ev.role === "system") appendMessage("system", ev.content);
    else appendMessage(ev.role, ev.content);
  }
}

// ---- UI handlers ----
async function onSend() {
  const text = els.chatInput.value.trim();
  if (!text) return;

  const sid = await ensureSession();
  els.chatInput.value = "";

  appendMessage("you", text);
  const ai = appendMessage("ai", "");

  // Abort setup
  if (currentAbort) {
    try {
      currentAbort.abort();
    } catch {}
  }
  currentAbort = new AbortController();

  setStatus("streaming…");
  setStreaming(true);

  try {
    await streamChat(sid, text, {
      signal: currentAbort.signal,
      onDelta: (d) => {
        ai.bubble.innerHTML = renderMarkdown((ai.bubble.dataset.raw || "") + d);
        ai.bubble.dataset.raw = (ai.bubble.dataset.raw || "") + d;
        enhanceCodeBlocks(ai.bubble);
        els.chatLog.scrollTop = els.chatLog.scrollHeight;
      },
      onDone: () => setStatus("connected"),
      onError: (e) => {
        setStatus("error");
        ai.bubble.textContent += `\n\n[error] ${e.error || JSON.stringify(e)}`;
      },
    });
  } catch (e) {
    if (e?.name === "AbortError") {
      setStatus("stopped");
      ai.bubble.textContent += `\n\n[stopped]`;
    } else {
      setStatus("error");
      ai.bubble.textContent += `\n\n[error] ${e.message}`;
    }
  } finally {
    setStreaming(false);
    currentAbort = null;
  }
}

// ---- init ----
async function init() {
  setStatus("connecting…");

  try {
    const h = await apiHealth();
    setStatus(h.ok ? "connected" : "unknown");
  } catch {
    setStatus("server not reachable");
  }

  // auto-resume last session
  const last = loadLastSessionId();
  if (last) {
    try {
      setSession(last);
      await loadAndRenderHistory(last);
    } catch {
      // if it fails, we'll just create a new one on demand
    }
  }

  // Chat listeners
  els.sendBtn.addEventListener("click", onSend);
  els.chatInput.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && !ev.shiftKey) {
      ev.preventDefault();
      onSend();
    }
  });

  els.stopBtn.addEventListener("click", () => {
    if (currentAbort) {
      try {
        currentAbort.abort();
      } catch {}
    }
  });

  // Session controls
  els.newBtn.addEventListener("click", async () => {
    const sid = await apiNewSession();
    setSession(sid);
    await loadAndRenderHistory(sid);
  });

  els.forkBtn.addEventListener("click", async () => {
    if (!sessionId) await ensureSession();
    const newId = await apiFork(sessionId);
    setSession(newId);
    await loadAndRenderHistory(newId);
  });

  // Panel controls (header buttons)
  els.stateBtn.addEventListener("click", async () => {
    await showPanel("state");
  });

  els.contractBtn.addEventListener("click", async () => {
    await showPanel("contract");
  });

  // Panel buttons
  els.panelCloseBtn.addEventListener("click", () => {
    showChatView();
  });

  els.panelRefreshBtn.addEventListener("click", async () => {
    await refreshPanel();
  });

  // initial UI state
  setStreaming(false);
  showChatView();
}

// ---- go ----
init();
