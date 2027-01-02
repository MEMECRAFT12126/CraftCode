import { fail, json, readJson } from "./http"

export interface CloudEnv {
  readonly DB: D1Database
  readonly FREE_CLOUD_BYTES?: string
  readonly TEAM_CLOUD_BYTES?: string
  readonly TEAM_MAX_MEMBERS?: string
  readonly ADMIN_EMAILS?: string
}

export interface CloudUser {
  readonly id: string
  readonly email: string
}

const DEFAULT_FREE_CLOUD_BYTES = 100 * 1024 * 1024
const DEFAULT_TEAM_CLOUD_BYTES = 200 * 1024 * 1024
const DEFAULT_TEAM_MAX_MEMBERS = 4
const D1_FREE_BYTES = 5 * 1024 * 1024 * 1024

function numberSetting(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

export function freeCloudBytes(env: CloudEnv): number {
  return numberSetting(env.FREE_CLOUD_BYTES, DEFAULT_FREE_CLOUD_BYTES)
}

function teamCloudBytes(env: CloudEnv): number {
  return numberSetting(env.TEAM_CLOUD_BYTES, DEFAULT_TEAM_CLOUD_BYTES)
}

function teamMaxMembers(env: CloudEnv): number {
  return numberSetting(env.TEAM_MAX_MEMBERS, DEFAULT_TEAM_MAX_MEMBERS)
}

let cloudTablesReady = false

export async function ensureCloudTables(env: CloudEnv): Promise<void> {
  if (cloudTablesReady) return
  await env.DB.batch([
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS teams (id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)",
    ),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS teams_owner ON teams(owner_id)"),
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS team_members (team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, role TEXT NOT NULL DEFAULT 'member', created_at INTEGER NOT NULL, PRIMARY KEY (team_id, user_id))",
    ),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS team_members_user ON team_members(user_id)"),
    env.DB.prepare(
      "CREATE TABLE IF NOT EXISTS team_sessions (team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE, device_id TEXT NOT NULL, session_id TEXT NOT NULL, shared_by TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (team_id, device_id, session_id))",
    ),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS team_sessions_session ON team_sessions(device_id, session_id)"),
  ])
  cloudTablesReady = true
}

interface UsageRow {
  readonly sessions: number
  readonly session_bytes: number
  readonly messages: number
  readonly message_bytes: number
}

export async function cloudUsageForUser(env: CloudEnv, userId: string): Promise<{
  used_bytes: number
  limit_bytes: number
  sessions: number
  messages: number
  percent: number
}> {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM sessions_snapshot s JOIN devices d ON d.id = s.device_id WHERE d.user_id = ?) AS sessions,
       (SELECT COALESCE(SUM(LENGTH(COALESCE(s.title, '')) + LENGTH(COALESCE(s.directory, ''))), 0)
          FROM sessions_snapshot s JOIN devices d ON d.id = s.device_id WHERE d.user_id = ?) AS session_bytes,
       (SELECT COUNT(*) FROM session_messages m JOIN devices d ON d.id = m.device_id WHERE d.user_id = ?) AS messages,
       (SELECT COALESCE(SUM(LENGTH(COALESCE(m.data, '')) + LENGTH(COALESCE(m.parts, ''))), 0)
          FROM session_messages m JOIN devices d ON d.id = m.device_id WHERE d.user_id = ?) AS message_bytes`,
  )
    .bind(userId, userId, userId, userId)
    .first<UsageRow>()
  const used = Number(row?.session_bytes ?? 0) + Number(row?.message_bytes ?? 0)
  const limit = freeCloudBytes(env)
  return {
    used_bytes: used,
    limit_bytes: limit,
    sessions: Number(row?.sessions ?? 0),
    messages: Number(row?.messages ?? 0),
    percent: limit > 0 ? Math.min(100, Math.round((used / limit) * 1000) / 10) : 0,
  }
}

export async function cloudBytesForUser(env: CloudEnv, userId: string): Promise<number> {
  const usage = await cloudUsageForUser(env, userId)
  return usage.used_bytes
}

interface TeamRow {
  readonly id: string
  readonly name: string
  readonly owner_id: string
  readonly created_at: number
  readonly updated_at: number
}

interface MemberRow {
  readonly team_id: string
  readonly user_id: string
  readonly role: string
  readonly email: string
  readonly created_at: number
}

async function teamMembership(env: CloudEnv, userId: string): Promise<{ team: TeamRow; role: string } | null> {
  await ensureCloudTables(env)
  const row = await env.DB.prepare(
    `SELECT t.id, t.name, t.owner_id, t.created_at, t.updated_at, m.role
       FROM team_members m JOIN teams t ON t.id = m.team_id
      WHERE m.user_id = ?
      LIMIT 1`,
  )
    .bind(userId)
    .first<TeamRow & { role: string }>()
  if (!row) return null
  return { team: { id: row.id, name: row.name, owner_id: row.owner_id, created_at: row.created_at, updated_at: row.updated_at }, role: row.role }
}

interface TeamSessionRow {
  readonly device_id: string
  readonly session_id: string
  readonly shared_by: string
  readonly created_at: number
  readonly title: string | null
  readonly directory: string | null
  readonly time_updated: number | null
  readonly owner_email: string | null
  readonly device_name: string | null
  readonly shared_by_email: string | null
  readonly message_count: number
  readonly bytes: number
}

async function teamSessionList(env: CloudEnv, teamId: string): Promise<TeamSessionRow[]> {
  const result = await env.DB.prepare(
    `SELECT ts.device_id, ts.session_id, ts.shared_by, ts.created_at,
            s.title, s.directory, s.time_updated,
            owner.email AS owner_email, d.name AS device_name, sharer.email AS shared_by_email,
            (SELECT COUNT(*) FROM session_messages m WHERE m.device_id = ts.device_id AND m.session_id = ts.session_id) AS message_count,
            (SELECT COALESCE(SUM(LENGTH(COALESCE(m.data, '')) + LENGTH(COALESCE(m.parts, ''))), 0)
               FROM session_messages m WHERE m.device_id = ts.device_id AND m.session_id = ts.session_id) AS bytes
       FROM team_sessions ts
       LEFT JOIN sessions_snapshot s ON s.device_id = ts.device_id AND s.session_id = ts.session_id
       LEFT JOIN devices d ON d.id = ts.device_id
       LEFT JOIN users owner ON owner.id = d.user_id
       LEFT JOIN users sharer ON sharer.id = ts.shared_by
      WHERE ts.team_id = ?
      ORDER BY COALESCE(s.time_updated, ts.created_at) DESC
      LIMIT 200`,
  )
    .bind(teamId)
    .all<TeamSessionRow>()
  return result.results
}

async function teamPayload(env: CloudEnv, team: TeamRow, viewerId: string) {
  const [membersResult, sessions] = await Promise.all([
    env.DB.prepare(
      `SELECT m.team_id, m.user_id, m.role, m.created_at, u.email
         FROM team_members m JOIN users u ON u.id = m.user_id
        WHERE m.team_id = ?
        ORDER BY CASE WHEN m.role = 'owner' THEN 0 ELSE 1 END, m.created_at`,
    )
      .bind(team.id)
      .all<MemberRow>(),
    teamSessionList(env, team.id),
  ])
  const members = membersResult.results.map((row) => ({
    user_id: row.user_id,
    email: row.email,
    role: row.role,
    created_at: row.created_at,
  }))
  const used = sessions.reduce((total, row) => total + Number(row.bytes ?? 0), 0)
  const limit = teamCloudBytes(env)
  return {
    id: team.id,
    name: team.name,
    owner_id: team.owner_id,
    viewer_role: members.find((member) => member.user_id === viewerId)?.role ?? "member",
    created_at: team.created_at,
    updated_at: team.updated_at,
    max_members: teamMaxMembers(env),
    members,
    sessions: sessions.map((row) => ({
      device_id: row.device_id,
      session_id: row.session_id,
      title: row.title,
      directory: row.directory,
      time_updated: row.time_updated ?? row.created_at,
      shared_by: row.shared_by,
      shared_by_email: row.shared_by_email,
      owner_email: row.owner_email,
      device_name: row.device_name,
      message_count: Number(row.message_count ?? 0),
      bytes: Number(row.bytes ?? 0),
    })),
    cloud: {
      used_bytes: used,
      limit_bytes: limit,
      percent: limit > 0 ? Math.min(100, Math.round((used / limit) * 1000) / 10) : 0,
    },
  }
}

function readName(value: unknown): string | null {
  if (typeof value !== "string") return null
  const name = value.trim().replace(/\s+/g, " ")
  return name.length >= 1 && name.length <= 60 ? name : null
}

function readEmail(value: unknown): string | null {
  if (typeof value !== "string") return null
  const email = value.trim().toLowerCase()
  return email.length >= 3 && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null
}

export async function teamSessionAccess(env: CloudEnv, userId: string, deviceId: string, sessionId: string): Promise<boolean> {
  await ensureCloudTables(env)
  const row = await env.DB.prepare(
    `SELECT 1 FROM team_sessions ts
       JOIN team_members tm ON tm.team_id = ts.team_id
      WHERE tm.user_id = ? AND ts.device_id = ? AND ts.session_id = ?
      LIMIT 1`,
  )
    .bind(userId, deviceId, sessionId)
    .first()
  return row !== null
}

/** Rutas de nube y equipo de un usuario con sesión iniciada. Devuelve null si la ruta no es suya. */
export async function handleCloudRoute(
  env: CloudEnv,
  user: CloudUser,
  path: string,
  method: string,
  request: Request,
): Promise<Response | null> {
  await ensureCloudTables(env)

  if (path === "/cloud" && method === "GET") {
    const [usage, membership] = await Promise.all([cloudUsageForUser(env, user.id), teamMembership(env, user.id)])
    return json({ cloud: usage, team: membership ? { id: membership.team.id, name: membership.team.name, role: membership.role } : null })
  }

  if (path === "/team" && method === "GET") {
    const membership = await teamMembership(env, user.id)
    if (!membership) return json({ team: null })
    return json({ team: await teamPayload(env, membership.team, user.id) })
  }

  if (path === "/team" && method === "POST") {
    const existing = await teamMembership(env, user.id)
    if (existing) return fail(409, "ya perteneces a un equipo", { code: "team_exists" })
    const parsed = await readJson<{ name?: unknown }>(request)
    if (!parsed.ok) return parsed.response
    const name = readName(parsed.value.name)
    if (!name) return fail(400, "el nombre del equipo es obligatorio", { code: "invalid_name" })
    const id = `team_${crypto.randomUUID()}`
    const now = Date.now()
    await env.DB.batch([
      env.DB.prepare("INSERT INTO teams (id, name, owner_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").bind(id, name, user.id, now, now),
      env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, created_at) VALUES (?, ?, 'owner', ?)").bind(id, user.id, now),
    ])
    return json({ team: await teamPayload(env, { id, name, owner_id: user.id, created_at: now, updated_at: now }, user.id) }, 201)
  }

  if (path === "/team" && method === "PATCH") {
    const membership = await teamMembership(env, user.id)
    if (!membership) return fail(404, "no perteneces a ningún equipo", { code: "team_not_found" })
    if (membership.role !== "owner") return fail(403, "solo el dueño puede cambiar el equipo", { code: "not_team_owner" })
    const parsed = await readJson<{ name?: unknown }>(request)
    if (!parsed.ok) return parsed.response
    const name = readName(parsed.value.name)
    if (!name) return fail(400, "el nombre del equipo es obligatorio", { code: "invalid_name" })
    const now = Date.now()
    await env.DB.prepare("UPDATE teams SET name = ?, updated_at = ? WHERE id = ?").bind(name, now, membership.team.id).run()
    return json({ team: await teamPayload(env, { ...membership.team, name, updated_at: now }, user.id) })
  }

  if (path === "/team" && method === "DELETE") {
    const membership = await teamMembership(env, user.id)
    if (!membership) return fail(404, "no perteneces a ningún equipo", { code: "team_not_found" })
    if (membership.role !== "owner") return fail(403, "solo el dueño puede eliminar el equipo", { code: "not_team_owner" })
    await env.DB.batch([
      env.DB.prepare("DELETE FROM team_sessions WHERE team_id = ?").bind(membership.team.id),
      env.DB.prepare("DELETE FROM team_members WHERE team_id = ?").bind(membership.team.id),
      env.DB.prepare("DELETE FROM teams WHERE id = ?").bind(membership.team.id),
    ])
    return json({ ok: true })
  }

  if (path === "/team/members" && method === "POST") {
    const membership = await teamMembership(env, user.id)
    if (!membership) return fail(404, "crea primero un equipo", { code: "team_not_found" })
    if (membership.role !== "owner") return fail(403, "solo el dueño puede añadir miembros", { code: "not_team_owner" })
    const parsed = await readJson<{ email?: unknown }>(request)
    if (!parsed.ok) return parsed.response
    const email = readEmail(parsed.value.email)
    if (!email) return fail(400, "escribe un correo válido", { code: "invalid_email" })
    const member = await env.DB.prepare("SELECT id FROM users WHERE lower(email) = ?").bind(email).first<{ id: string }>()
    if (!member) return fail(404, "no existe una cuenta de CraftCode con ese correo", { code: "account_not_found" })
    if (member.id === user.id) return fail(400, "ya eres parte del equipo", { code: "already_member" })
    const other = await teamMembership(env, member.id)
    if (other) return fail(409, "esa cuenta ya está en otro equipo", { code: "account_in_team" })
    const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM team_members WHERE team_id = ?")
      .bind(membership.team.id)
      .first<{ n: number }>()
    if (Number(count?.n ?? 0) >= teamMaxMembers(env))
      return fail(403, "el equipo ya está completo", { code: "team_full", max_members: teamMaxMembers(env) })
    await env.DB.prepare("INSERT INTO team_members (team_id, user_id, role, created_at) VALUES (?, ?, 'member', ?)")
      .bind(membership.team.id, member.id, Date.now())
      .run()
    return json({ team: await teamPayload(env, membership.team, user.id) }, 201)
  }

  const memberMatch = /^\/team\/members\/([^/]+)$/.exec(path)
  if (memberMatch !== null && method === "DELETE") {
    const membership = await teamMembership(env, user.id)
    if (!membership) return fail(404, "no perteneces a ningún equipo", { code: "team_not_found" })
    const targetId = decodeURIComponent(memberMatch[1] ?? "")
    if (targetId !== user.id && membership.role !== "owner")
      return fail(403, "solo el dueño puede quitar miembros", { code: "not_team_owner" })
    const target = await env.DB.prepare("SELECT role FROM team_members WHERE team_id = ? AND user_id = ?")
      .bind(membership.team.id, targetId)
      .first<{ role: string }>()
    if (!target) return fail(404, "miembro no encontrado", { code: "member_not_found" })
    if (target.role === "owner" && targetId !== user.id)
      return fail(403, "el dueño no se puede quitar a sí mismo", { code: "not_team_owner" })
    await env.DB.prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ?").bind(membership.team.id, targetId).run()
    if (target.role === "owner") {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM team_sessions WHERE team_id = ?").bind(membership.team.id),
        env.DB.prepare("DELETE FROM team_members WHERE team_id = ?").bind(membership.team.id),
        env.DB.prepare("DELETE FROM teams WHERE id = ?").bind(membership.team.id),
      ])
      return json({ ok: true, team: null })
    }
    return json({ ok: true, team: await teamPayload(env, membership.team, user.id) })
  }

  if (path === "/team/sessions" && method === "POST") {
    const membership = await teamMembership(env, user.id)
    if (!membership) return fail(404, "crea primero un equipo", { code: "team_not_found" })
    const parsed = await readJson<{ device_id?: unknown; session_id?: unknown }>(request)
    if (!parsed.ok) return parsed.response
    const deviceId = typeof parsed.value.device_id === "string" ? parsed.value.device_id : ""
    const sessionId = typeof parsed.value.session_id === "string" ? parsed.value.session_id : ""
    if (!deviceId || !sessionId) return fail(400, "faltan device_id y session_id", { code: "invalid_session" })
    const owned = await env.DB.prepare(
      `SELECT 1 FROM sessions_snapshot s JOIN devices d ON d.id = s.device_id
        WHERE s.device_id = ? AND s.session_id = ? AND d.user_id = ?`,
    )
      .bind(deviceId, sessionId, user.id)
      .first()
    if (!owned) return fail(404, "sesión no encontrada en tu nube", { code: "session_not_found" })
    const existing = await env.DB.prepare("SELECT 1 FROM team_sessions WHERE team_id = ? AND device_id = ? AND session_id = ?")
      .bind(membership.team.id, deviceId, sessionId)
      .first()
    if (!existing) {
      const size = await env.DB.prepare(
        "SELECT COALESCE(SUM(LENGTH(COALESCE(data, '')) + LENGTH(COALESCE(parts, ''))), 0) AS bytes FROM session_messages WHERE device_id = ? AND session_id = ?",
      )
        .bind(deviceId, sessionId)
        .first<{ bytes: number }>()
      const current = await env.DB.prepare(
        `SELECT COALESCE(SUM((SELECT COALESCE(SUM(LENGTH(COALESCE(m.data, '')) + LENGTH(COALESCE(m.parts, ''))), 0)
           FROM session_messages m WHERE m.device_id = ts.device_id AND m.session_id = ts.session_id)), 0) AS bytes
         FROM team_sessions ts WHERE ts.team_id = ?`,
      )
        .bind(membership.team.id)
        .first<{ bytes: number }>()
      const next = Number(current?.bytes ?? 0) + Number(size?.bytes ?? 0)
      if (next > teamCloudBytes(env))
        return fail(413, "la nube del equipo está llena", {
          code: "team_cloud_full",
          used_bytes: Number(current?.bytes ?? 0),
          limit_bytes: teamCloudBytes(env),
        })
      await env.DB.prepare("INSERT INTO team_sessions (team_id, device_id, session_id, shared_by, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(membership.team.id, deviceId, sessionId, user.id, Date.now())
        .run()
    }
    return json({ team: await teamPayload(env, membership.team, user.id) }, 201)
  }

  const sessionMatch = /^\/team\/sessions\/([^/]+)\/([^/]+)$/.exec(path)
  if (sessionMatch !== null && method === "DELETE") {
    const membership = await teamMembership(env, user.id)
    if (!membership) return fail(404, "no perteneces a ningún equipo", { code: "team_not_found" })
    const deviceId = decodeURIComponent(sessionMatch[1] ?? "")
    const sessionId = decodeURIComponent(sessionMatch[2] ?? "")
    await env.DB.prepare("DELETE FROM team_sessions WHERE team_id = ? AND device_id = ? AND session_id = ?")
      .bind(membership.team.id, deviceId, sessionId)
      .run()
    return json({ ok: true, team: await teamPayload(env, membership.team, user.id) })
  }

  const sharedMessagesMatch = /^\/team\/sessions\/([^/]+)\/([^/]+)\/messages$/.exec(path)
  if (sharedMessagesMatch !== null && method === "GET") {
    const deviceId = decodeURIComponent(sharedMessagesMatch[1] ?? "")
    const sessionId = decodeURIComponent(sharedMessagesMatch[2] ?? "")
    if (!(await teamSessionAccess(env, user.id, deviceId, sessionId))) return fail(404, "sesión no encontrada", { code: "session_not_found" })
    const result = await env.DB.prepare(
      "SELECT message_id, seq, role, data, parts, time_created FROM session_messages WHERE device_id = ? AND session_id = ? ORDER BY seq",
    )
      .bind(deviceId, sessionId)
      .all<{ message_id: string; seq: number; role: string | null; data: string; parts: string; time_created: number }>()
    return json({
      messages: result.results.map((row) => ({
        message_id: row.message_id,
        seq: row.seq,
        role: row.role,
        time_created: row.time_created,
        data: safe(row.data),
        parts: parseParts(row.parts),
        text: messageText(safe(row.data), parseParts(row.parts)),
      })),
    })
  }

  if (path === "/cloud/sessions" && method === "GET") {
    const result = await env.DB.prepare(
      `SELECT s.device_id, s.session_id, s.title, s.directory, s.time_updated, d.name AS device_name,
              (SELECT COUNT(*) FROM session_messages m WHERE m.device_id = s.device_id AND m.session_id = s.session_id) AS messages,
              (SELECT COALESCE(SUM(LENGTH(COALESCE(m.data, '')) + LENGTH(COALESCE(m.parts, ''))), 0)
                 FROM session_messages m WHERE m.device_id = s.device_id AND m.session_id = s.session_id) AS bytes,
              (SELECT ts.team_id FROM team_sessions ts WHERE ts.device_id = s.device_id AND ts.session_id = s.session_id LIMIT 1) AS team_id
         FROM sessions_snapshot s JOIN devices d ON d.id = s.device_id
        WHERE d.user_id = ?
        ORDER BY s.time_updated DESC LIMIT 300`,
    )
      .bind(user.id)
      .all<{ device_id: string; session_id: string; title: string | null; directory: string | null; time_updated: number; device_name: string | null; messages: number; bytes: number; team_id: string | null }>()
    return json({
      sessions: result.results.map((row) => ({
        device_id: row.device_id,
        session_id: row.session_id,
        title: row.title,
        directory: row.directory,
        time_updated: row.time_updated,
        device_name: row.device_name,
        messages: Number(row.messages ?? 0),
        bytes: Number(row.bytes ?? 0),
        shared: row.team_id !== null,
      })),
    })
  }

  return null
}

function safe(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function collectText(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectText(item, out)
    return
  }
  if (value === null || typeof value !== "object") return
  const record = value as Record<string, unknown>
  if (typeof record.text === "string") out.push(record.text)
  else if (typeof record.content === "string" && (record.type === "text" || record.type === "output_text")) out.push(record.content)
  else if (record.data !== undefined) collectText(record.data, out)
}

function messageText(data: unknown, parts: unknown[]): string {
  const out: string[] = []
  if (data !== null && typeof data === "object") {
    const record = data as Record<string, unknown>
    if (typeof record.text === "string") out.push(record.text)
    collectText(parts, out)
    if (out.length === 0) {
      if (typeof record.content === "string") out.push(record.content)
      else collectText(record.parts, out)
    }
  } else {
    collectText(parts, out)
  }
  const seen = new Set<string>()
  return out
    .filter((line) => {
      if (seen.has(line)) return false
      seen.add(line)
      return line.trim().length > 0
    })
    .join(String.fromCharCode(10))
    .slice(0, 4000)
}

function parseParts(value: string): unknown[] {
  const parsed = safe(value)
  if (!Array.isArray(parsed)) return []
  return parsed.map((part) => {
    if (typeof part !== "object" || part === null) return part
    const record = part as Record<string, unknown>
    return { ...record, data: typeof record.data === "string" ? safe(record.data) : record.data }
  })
}

function adminEmails(env: CloudEnv): string[] {
  return (env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.length > 0)
}

export function isCloudAdmin(env: CloudEnv, user: CloudUser): boolean {
  return adminEmails(env).includes(user.email.trim().toLowerCase())
}

interface CloudSessionRow {
  readonly device_id: string
  readonly session_id: string
  readonly title: string | null
  readonly directory: string | null
  readonly time_updated: number
  readonly updated_at: number
  readonly device_name: string | null
  readonly owner_email: string | null
  readonly bytes: number
  readonly messages: number
  readonly team_id: string | null
}

/** Resumen de la nube para el panel de administrador. */
export async function adminCloud(env: CloudEnv, admin: CloudUser): Promise<Response> {
  if (!isCloudAdmin(env, admin)) return fail(403, "admin access required", { code: "not_admin" })
  await ensureCloudTables(env)

  let d1Bytes = 0
  try {
    const pages = await env.DB.prepare(
      "SELECT (SELECT page_count FROM pragma_page_count()) * (SELECT page_size FROM pragma_page_size()) AS bytes",
    ).first<{ bytes: number }>()
    d1Bytes = Number(pages?.bytes ?? 0)
  } catch {
    d1Bytes = 0
  }

  const totals = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM devices) AS devices,
       (SELECT COUNT(*) FROM sessions_snapshot) AS sessions,
       (SELECT COUNT(*) FROM session_messages) AS messages,
       (SELECT COALESCE(SUM(LENGTH(COALESCE(data, '')) + LENGTH(COALESCE(parts, ''))), 0) FROM session_messages) AS message_bytes`,
  ).first<{ users: number; devices: number; sessions: number; messages: number; message_bytes: number }>()

  const admins = adminEmails(env)
  let ownSessions = 0
  let ownBytes = 0
  if (admins.length > 0) {
    const placeholders = admins.map(() => "?").join(",")
    const own = await env.DB.prepare(
      `SELECT COUNT(DISTINCT s.device_id || ':' || s.session_id) AS sessions,
              COALESCE(SUM((SELECT COALESCE(SUM(LENGTH(COALESCE(m.data, '')) + LENGTH(COALESCE(m.parts, ''))), 0)
                              FROM session_messages m WHERE m.device_id = s.device_id AND m.session_id = s.session_id)), 0) AS bytes
         FROM sessions_snapshot s JOIN devices d ON d.id = s.device_id JOIN users u ON u.id = d.user_id
        WHERE lower(u.email) IN (${placeholders})`,
    )
      .bind(...admins)
      .first<{ sessions: number; bytes: number }>()
    ownSessions = Number(own?.sessions ?? 0)
    ownBytes = Number(own?.bytes ?? 0)
  }

  const teamSessionTotals = await env.DB.prepare(
    `SELECT COUNT(*) AS shared_sessions,
            COALESCE(SUM((SELECT COALESCE(SUM(LENGTH(COALESCE(m.data, '')) + LENGTH(COALESCE(m.parts, ''))), 0)
                            FROM session_messages m WHERE m.device_id = ts.device_id AND m.session_id = ts.session_id)), 0) AS bytes
       FROM team_sessions ts`,
  ).first<{ shared_sessions: number; bytes: number }>()

  const teamsResult = await env.DB.prepare(
    `SELECT t.id, t.name, t.owner_id, t.created_at, t.updated_at, u.email AS owner_email
       FROM teams t JOIN users u ON u.id = t.owner_id
      ORDER BY t.updated_at DESC LIMIT 200`,
  ).all<TeamRow & { owner_email: string }>()

  const teams = await Promise.all(
    teamsResult.results.map(async (row) => {
      const payload = await teamPayload(env, row, row.owner_id)
      return {
        id: payload.id,
        name: payload.name,
        owner_email: row.owner_email,
        created_at: payload.created_at,
        updated_at: payload.updated_at,
        max_members: payload.max_members,
        members: payload.members.map((member) => ({ email: member.email, role: member.role })),
        sessions: payload.sessions.length,
        used_bytes: payload.cloud.used_bytes,
        limit_bytes: payload.cloud.limit_bytes,
      }
    }),
  )

  const sessionsResult = await env.DB.prepare(
    `SELECT s.device_id, s.session_id, s.title, s.directory, s.time_updated, s.updated_at,
            d.name AS device_name, u.email AS owner_email,
            (SELECT COUNT(*) FROM session_messages m WHERE m.device_id = s.device_id AND m.session_id = s.session_id) AS messages,
            (SELECT COALESCE(SUM(LENGTH(COALESCE(m.data, '')) + LENGTH(COALESCE(m.parts, ''))), 0)
               FROM session_messages m WHERE m.device_id = s.device_id AND m.session_id = s.session_id) AS bytes,
            (SELECT ts.team_id FROM team_sessions ts WHERE ts.device_id = s.device_id AND ts.session_id = s.session_id LIMIT 1) AS team_id
       FROM sessions_snapshot s
       JOIN devices d ON d.id = s.device_id
       JOIN users u ON u.id = d.user_id
      ORDER BY s.time_updated DESC
      LIMIT 100`,
  ).all<CloudSessionRow>()

  return json({
    generated_at: Date.now(),
    storage: {
      d1_bytes: d1Bytes,
      d1_limit_bytes: D1_FREE_BYTES,
      d1_remaining_bytes: Math.max(0, D1_FREE_BYTES - d1Bytes),
      cloud_message_bytes: Number(totals?.message_bytes ?? 0),
      cloud_free_bytes: freeCloudBytes(env),
      team_free_bytes: teamCloudBytes(env),
      team_max_members: teamMaxMembers(env),
    },
    totals: {
      users: Number(totals?.users ?? 0),
      devices: Number(totals?.devices ?? 0),
      sessions: Number(totals?.sessions ?? 0),
      messages: Number(totals?.messages ?? 0),
      own_sessions: ownSessions,
      own_bytes: ownBytes,
      team_sessions: Number(teamSessionTotals?.shared_sessions ?? 0),
      team_bytes: Number(teamSessionTotals?.bytes ?? 0),
      teams: teams.length,
    },
    teams,
    sessions: sessionsResult.results.map((row) => ({
      ...row,
      bytes: Number(row.bytes ?? 0),
      messages: Number(row.messages ?? 0),
    })),
  })
}
