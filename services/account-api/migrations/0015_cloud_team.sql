-- Nube de CraftCode (limitada y gratuita) y equipos de hasta 4 personas.
-- Cada usuario puede crear un equipo y compartir sesiones de su nube con el equipo.
-- El espacio de la nube se mide con los bytes de las sesiones sincronizadas.

CREATE TABLE IF NOT EXISTS teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS teams_owner ON teams(owner_id);

CREATE TABLE IF NOT EXISTS team_members (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (team_id, user_id)
);

CREATE INDEX IF NOT EXISTS team_members_user ON team_members(user_id);

-- Sesiones de la nube compartidas con un equipo. La sesión sigue viviendo en
-- sessions_snapshot; esta tabla solo da acceso de lectura y escritura al equipo.
CREATE TABLE IF NOT EXISTS team_sessions (
  team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  shared_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (team_id, device_id, session_id)
);

CREATE INDEX IF NOT EXISTS team_sessions_session ON team_sessions(device_id, session_id);
