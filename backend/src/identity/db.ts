import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';

/**
 * User-account storage (separate from the candles database).
 * Local SQLite file today; the table shapes are plain SQL so moving to Postgres later is a driver swap.
 */
const DATA_DIR = path.join(__dirname, '..', '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'identity.db');

let db: Database.Database | null = null;

export function getIdentityDb(): Database.Database {
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id             INTEGER PRIMARY KEY AUTOINCREMENT,
      email          TEXT    NOT NULL UNIQUE,
      password_hash  TEXT,                       -- null for Google-only accounts
      google_sub     TEXT    UNIQUE,             -- Google's stable user id
      email_verified INTEGER NOT NULL DEFAULT 0,
      created_at     INTEGER NOT NULL
    );

    -- Only a hash of each token is stored, so a leaked database can't be used to log in.
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT    PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions (user_id);

    CREATE TABLE IF NOT EXISTS email_tokens (
      token_hash TEXT    PRIMARY KEY,
      user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind       TEXT    NOT NULL CHECK (kind IN ('verify', 'reset')),
      expires_at INTEGER NOT NULL
    );

    -- One row per account: that user's saved settings, drawings and watchlist (a JSON document).
    CREATE TABLE IF NOT EXISTS user_settings (
      user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      data       TEXT    NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  console.log('[identity] SQLite initialised →', DB_PATH);
  return db;
}
