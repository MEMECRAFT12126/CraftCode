-- Global app status: maintenance mode switch controlled from the web admin panel.
CREATE TABLE app_status (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  maintenance INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

INSERT INTO app_status (id, maintenance, message, updated_at) VALUES (1, 0, '', CAST(strftime('%s', 'now') AS INTEGER) * 1000);
