-- Outbound messages from the web dashboard to the desktop session.
-- The dashboard enqueues a command; the PC gateway polls pending commands,
-- sends them to the local Craft Code server and acknowledges the result.
CREATE TABLE session_commands (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL,
  text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  error TEXT,
  created_at INTEGER NOT NULL,
  delivered_at INTEGER
);

CREATE INDEX session_commands_pending ON session_commands(device_id, status, created_at);
CREATE INDEX session_commands_user ON session_commands(user_id, created_at);
