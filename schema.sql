-- Cloudflare D1 schema for salt & pixels (optional — bind as DB in wrangler.jsonc)
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS reactions (
  post_id TEXT NOT NULL,
  key TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (post_id, key)
);

CREATE TABLE IF NOT EXISTS posts (
  id TEXT PRIMARY KEY,
  issue TEXT NOT NULL DEFAULT 'No. 01',
  category TEXT NOT NULL,
  date TEXT NOT NULL,
  read_time TEXT NOT NULL DEFAULT '3 min',
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  body_json TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
