import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  email_canonical TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  verified INTEGER NOT NULL DEFAULT 0,
  free_granted INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS users_canonical ON users(email_canonical);

CREATE TABLE IF NOT EXISTS codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  device_key TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

-- one row per seen device key (hashed installation id or hashed device fingerprint)
CREATE TABLE IF NOT EXISTS devices (
  device_key TEXT PRIMARY KEY,
  free_grants INTEGER NOT NULL DEFAULT 0,
  first_user_id INTEGER,
  created_at INTEGER NOT NULL
);

-- every balance change: free grant (+), purchase (+), AI usage (-), admin credit (+/-)
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  delta INTEGER NOT NULL,
  reason TEXT NOT NULL,
  model TEXT,
  input_tokens INTEGER,
  output_tokens INTEGER,
  estimated INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ledger_user ON ledger(user_id);
`;

export function openDb(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

export function balanceOf(db, userId) {
  const row = db.prepare("SELECT COALESCE(SUM(delta), 0) AS b FROM ledger WHERE user_id = ?").get(userId);
  return Number(row.b);
}

export function addLedger(db, entry) {
  db.prepare(
    "INSERT INTO ledger (user_id, delta, reason, model, input_tokens, output_tokens, estimated) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(entry.userId, entry.delta, entry.reason, entry.model ?? null, entry.inputTokens ?? null, entry.outputTokens ?? null, entry.estimated ? 1 : 0);
}
