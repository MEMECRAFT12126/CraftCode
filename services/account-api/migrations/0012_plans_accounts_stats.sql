-- Gestor de planes y cuentas premium (solo administradores) y contadores de descargas y uso diario.

CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL DEFAULT 0,
  daily_seconds INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

-- daily_seconds = 0 significa sin límite diario con los modelos incluidos.
CREATE TABLE IF NOT EXISTS user_plans (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL,
  expires_at INTEGER,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS download_events (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS download_events_day ON download_events(day);

INSERT OR IGNORE INTO plans (id, name, price_cents, daily_seconds, description, active, created_at, updated_at) VALUES
  ('basico', 'Básico', 0, 18000, '5 horas al día con los modelos incluidos. Trae tu propio proveedor sin límite.', 1, 0, 0),
  ('pro', 'Pro', 999, 43200, 'Hasta 12 horas al día con los modelos incluidos.', 1, 0, 0),
  ('premium', 'Premium', 1999, 0, 'Modelos incluidos sin límite de horas y todas las funciones.', 1, 0, 0);
