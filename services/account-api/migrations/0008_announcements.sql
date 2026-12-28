-- Real-time messages sent from the admin panel to every CraftCode app.
-- The admin panel inserts one row per message; /status returns the latest row.
CREATE TABLE IF NOT EXISTS announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
