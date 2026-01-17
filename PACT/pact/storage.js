// pact/storage.js
import fs from "fs";
import path from "path";
import crypto from "crypto";

const BASE = path.resolve(process.cwd(), "pact", "storage");
const SESS = path.join(BASE, "sessions");
const CONT = path.join(BASE, "contracts");
const STAT = path.join(BASE, "states");

for (const d of [BASE, SESS, CONT, STAT]) fs.mkdirSync(d, { recursive: true });

const DEFAULT_CONTRACT = `# PACT Collaboration Contract (v0)
- You are my equal pair-developer.
- Prioritize correctness over speed.
- If uncertain, ask ONE precise question OR state assumptions.
- Keep changes minimal and reversible.
- Maintain a concise session "STATE" for resuming work.
`;

const DEFAULT_STATE = `# STATE
- Goal:
- Current status:
- Decisions:
- Open questions:
- Next steps:
`;

function sid() {
  return crypto.randomBytes(6).toString("hex"); // 12 chars
}

function pSession(id) { return path.join(SESS, `${id}.jsonl`); }
function pContract(id) { return path.join(CONT, `${id}.md`); }
function pState(id) { return path.join(STAT, `${id}.md`); }

function ensure(id) {
  if (!fs.existsSync(pContract(id))) fs.writeFileSync(pContract(id), DEFAULT_CONTRACT, "utf-8");
  if (!fs.existsSync(pState(id))) fs.writeFileSync(pState(id), DEFAULT_STATE, "utf-8");
  if (!fs.existsSync(pSession(id))) fs.writeFileSync(pSession(id), "", "utf-8");
}

export function createSession() {
  const id = sid();
  ensure(id);
  return id;
}

export function forkSession(fromId) {
  ensure(fromId);
  const id = sid();
  fs.copyFileSync(pContract(fromId), pContract(id));
  fs.copyFileSync(pState(fromId), pState(id));
  fs.copyFileSync(pSession(fromId), pSession(id));
  return id;
}

export function getContract(id) { ensure(id); return fs.readFileSync(pContract(id), "utf-8"); }
export function setContract(id, contract) { ensure(id); fs.writeFileSync(pContract(id), contract.trim() + "\n", "utf-8"); }

export function getState(id) { ensure(id); return fs.readFileSync(pState(id), "utf-8"); }
export function setState(id, state) { ensure(id); fs.writeFileSync(pState(id), state.trim() + "\n", "utf-8"); }

export function appendEvent(id, role, content) {
  ensure(id);
  const rec = { ts: Math.floor(Date.now() / 1000), role, content };
  fs.appendFileSync(pSession(id), JSON.stringify(rec) + "\n", "utf-8");
}

export function loadRecentEvents(id, limit = 30) {
  ensure(id);
  const lines = fs.readFileSync(pSession(id), "utf-8").trim().split("\n").filter(Boolean);
  const tail = lines.slice(Math.max(0, lines.length - limit));
  return tail.map((l) => JSON.parse(l));
}
