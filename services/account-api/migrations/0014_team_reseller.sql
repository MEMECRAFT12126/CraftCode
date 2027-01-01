-- Sistema de equipo (resellers): cuentas creadas por un administrador que pueden
-- emitir licencias canjeables y crear cuentas de CraftCode bajo su propio panel.

CREATE TABLE IF NOT EXISTS resellers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS reseller_sessions (
  token_hash TEXT PRIMARY KEY,
  reseller_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT,
  ip TEXT
);

CREATE INDEX IF NOT EXISTS reseller_sessions_reseller ON reseller_sessions(reseller_id);
CREATE INDEX IF NOT EXISTS reseller_sessions_expiry ON reseller_sessions(expires_at);

-- Licencias emitidas por un reseller. El código se canjea una vez por uso en
-- /licenses/redeem y aplica el plan indicado durante duration_days.
CREATE TABLE IF NOT EXISTS licenses (
  id TEXT PRIMARY KEY,
  reseller_id TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  max_uses INTEGER NOT NULL DEFAULT 1,
  uses INTEGER NOT NULL DEFAULT 0,
  duration_days INTEGER NOT NULL DEFAULT 30,
  expires_at INTEGER,
  note TEXT,
  redeemed_by TEXT,
  redeemed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS licenses_reseller ON licenses(reseller_id);
CREATE INDEX IF NOT EXISTS licenses_code ON licenses(code);

-- Cuentas de CraftCode creadas por un reseller. Las cuentas viven en users y
-- esta tabla solo guarda la atribución para que cada reseller vea las suyas.
CREATE TABLE IF NOT EXISTS reseller_users (
  reseller_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (reseller_id, user_id)
);

CREATE INDEX IF NOT EXISTS reseller_users_user ON reseller_users(user_id);
