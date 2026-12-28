-- CraftCode account API: session metadata for device management and auth rate limiting.

ALTER TABLE auth_sessions ADD COLUMN session_id TEXT;
ALTER TABLE auth_sessions ADD COLUMN user_agent TEXT;
ALTER TABLE auth_sessions ADD COLUMN ip TEXT;
ALTER TABLE auth_sessions ADD COLUMN last_seen_at INTEGER;

CREATE UNIQUE INDEX auth_sessions_session_id ON auth_sessions(session_id);
CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);

CREATE TABLE auth_rate_limits (
  key TEXT PRIMARY KEY,
  attempts INTEGER NOT NULL,
  window_start INTEGER NOT NULL,
  blocked_until INTEGER NOT NULL
);

CREATE INDEX auth_rate_limits_blocked ON auth_rate_limits(blocked_until);
