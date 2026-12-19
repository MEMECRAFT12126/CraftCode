-- CraftCode account API: initial schema.
--
-- Identities, login sessions, registered PCs (devices) and the read-only sync
-- tables. Timestamps are Unix milliseconds. Passwords are stored as a salted
-- PBKDF2-SHA256 hash; tokens are stored only as SHA-256 hashes so a leaked
-- database cannot be replayed.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE auth_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX auth_sessions_user ON auth_sessions(user_id);

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT,
  hostname TEXT,
  platform TEXT,
  gateway_version TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL
);

CREATE INDEX devices_user ON devices(user_id);

-- One row per session the PC reports. Upserted per (device, session); the
-- transcript lives in session_messages so we never rewrite history.
CREATE TABLE sessions_snapshot (
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  title TEXT,
  directory TEXT,
  time_created INTEGER NOT NULL,
  time_updated INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (device_id, session_id)
);

CREATE INDEX sessions_device_updated ON sessions_snapshot(device_id, time_updated DESC);

-- Incremental transcript. Append-only: the gateway inserts new messages/parts
-- with a monotonic seq per (session, message). Read-only consumers query here.
CREATE TABLE session_messages (
  device_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  role TEXT,
  data TEXT NOT NULL,
  time_created INTEGER NOT NULL,
  PRIMARY KEY (device_id, session_id, message_id, seq),
  FOREIGN KEY (device_id, session_id)
    REFERENCES sessions_snapshot(device_id, session_id) ON DELETE CASCADE
);

CREATE INDEX session_messages_session ON session_messages(device_id, session_id, seq);