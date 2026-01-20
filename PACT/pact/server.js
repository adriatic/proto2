// pact/server.js
import http from "http";
import { URL } from "url";
import {
  createSession,
  forkSession,
  getContract,
  setContract,
  getState,
  setState,
  appendEvent,
  loadRecentEvents,
} from "./storage.js";
import { streamOpenAIResponseSSE } from "./openai_stream.js";

import fs from "node:fs/promises";

async function serveFile(res, fileUrl, contentType) {
  const buf = await fs.readFile(fileUrl);
  res.writeHead(200, { "content-type": contentType });
  res.end(buf);
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json" });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(e);
      }
    });
  });
}

export function startPactServer({ port = 8787 } = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host}`);
      const path = url.pathname;

      // CORS for renderer fetches (local only)
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "content-type");
      if (req.method === "OPTIONS") return res.end();

      if (req.method === "GET" && path === "/health") {
        return json(res, 200, { ok: true, app: "PACT" });
      }

      if (req.method === "POST" && path === "/session/new") {
        const sid = createSession();
        return json(res, 200, { session_id: sid });
      }

      if (req.method === "POST" && path === "/fork") {
        const body = await readBody(req);
        const sid = body.session_id;
        const newId = forkSession(sid);
        return json(res, 200, { from: sid, session_id: newId });
      }

      if (req.method === "GET" && path === "/contract") {
        const sid = url.searchParams.get("session_id");
        return json(res, 200, { session_id: sid, contract: getContract(sid) });
      }

      if (req.method === "POST" && path === "/contract") {
        const body = await readBody(req);
        setContract(body.session_id, body.contract);
        return json(res, 200, { ok: true });
      }

      if (req.method === "GET" && path === "/state") {
        const sid = url.searchParams.get("session_id");
        return json(res, 200, { session_id: sid, state: getState(sid) });
      }

      if (req.method === "POST" && path === "/state") {
        const body = await readBody(req);
        setState(body.session_id, body.state);
        return json(res, 200, { ok: true });
      }

      // GET /history?session_id=...&limit=...
      if (req.method === "GET" && path === "/history") {
        const sid = url.searchParams.get("session_id");
        const limit = Number(url.searchParams.get("limit") || "100");
        const events = loadRecentEvents(sid, Math.min(Math.max(limit, 1), 500));
        return json(res, 200, { session_id: sid, events });
      }

      // SSE streaming chat
      if (req.method === "POST" && path === "/chat") {
        const body = await readBody(req);
        const { session_id, message, model } = body;

        appendEvent(session_id, "user", message);

        const contract = getContract(session_id);
        const state = getState(session_id);
        const recent = loadRecentEvents(session_id, 30);

        // Build a readable “collaboration prompt”
        const transcript = [
          `CONTRACT:\n${contract}\n\n`,
          `STATE:\n${state}\n\n`,
          ...recent.map((e) => `${e.role.toUpperCase()}: ${e.content}\n`),
          `USER: ${message}\nASSISTANT:`,
        ].join("");

        // SSE headers
        res.writeHead(200, {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
          connection: "keep-alive",
        });

        res.write(`event: meta\ndata: ${JSON.stringify({ session_id })}\n\n`);

        let full = "";
        await streamOpenAIResponseSSE({
          res,
          model: model || "gpt-4.1-mini",
          input: transcript,
          onDelta: (d) => {
            full += d;
          },
        });

        appendEvent(session_id, "assistant", full.trim());

        // (Next meaningful increment: auto-update STATE via a second call. We’ll add that next.)
        res.write(`event: done\ndata: ${JSON.stringify({ ok: true })}\n\n`);
        res.end();
        return;
      }

      // GET /static/marked.min.js
      if (req.method === "GET" && path === "/static/marked.js") {
        const fs = await import("node:fs/promises");
        const base = new URL("../", import.meta.url); // project root (PACT/)
        const fileUrl = new URL("node_modules/marked/lib/marked.umd.js", base);
        const js = await fs.readFile(fileUrl, "utf8");
        res.writeHead(200, {
          "content-type": "application/javascript; charset=utf-8",
        });
        res.end(js);
        return;
      }

      json(res, 404, { error: "Not found" });
    } catch (e) {
      if (res.headersSent) {
        // We might be mid-SSE (/chat). Send an SSE error event instead of JSON.
        try {
          res.write(
            `event: error\ndata: ${JSON.stringify({ error: String(e?.message || e) })}\n\n`,
          );
          res.end();
        } catch {}
        return;
      }
      json(res, 500, { error: String(e?.message || e) });
    }
  });

  server.listen(port, "127.0.0.1");
  return server;
}
