-- The admin "Actualizar" button stores its signal in row id = 2, but 0007 created app_status with
-- CHECK (id = 1), so every update request failed with SQLITE_CONSTRAINT_CHECK. Rebuild the table
-- without the check and keep both rows.
CREATE TABLE app_status_next (
  id INTEGER PRIMARY KEY,
  maintenance INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
);

INSERT INTO app_status_next (id, maintenance, message, updated_at)
  SELECT id, maintenance, message, updated_at FROM app_status;

DROP TABLE app_status;

ALTER TABLE app_status_next RENAME TO app_status;

INSERT OR IGNORE INTO app_status (id, maintenance, message, updated_at) VALUES (2, 0, '', 0);
