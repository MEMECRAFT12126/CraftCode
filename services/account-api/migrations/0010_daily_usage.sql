-- Tiempo de trabajo diario con los modelos incluidos de CraftCode (5 h por defecto).
-- Los modelos del proveedor propio del usuario no pasan por esta tabla.
CREATE TABLE IF NOT EXISTS daily_usage (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  seconds INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
);

CREATE INDEX IF NOT EXISTS daily_usage_day ON daily_usage(day);
