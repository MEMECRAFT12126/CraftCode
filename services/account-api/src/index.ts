import { corsHeaders, fail, json, readJson, withCors } from "./http"
import { hashPassword, verifyPassword } from "./password"
import { generateToken, hashToken } from "./token"
import { handleOAuthStart, handleOAuthCallback, handleOAuthConfirm, listProviders } from "./oauth"
import { computeStreak, todayIn, type Streak } from "./streak"

export interface Env {
  readonly DB: D1Database
  readonly STAGE?: string
  readonly TOKEN_TTL_SECONDS?: string
  readonly APP_ORIGIN?: string
  readonly OAUTH_GOOGLE_CLIENT_ID?: string
  readonly OAUTH_GOOGLE_CLIENT_SECRET?: string
  readonly OAUTH_DISCORD_CLIENT_ID?: string
  readonly OAUTH_DISCORD_CLIENT_SECRET?: string
}

interface User {
  readonly id: string
  readonly email: string
}

interface Device {
  readonly id: string
  readonly user_id: string
  readonly name: string | null
  readonly hostname: string | null
  readonly platform: string | null
  readonly gateway_version: string | null
  readonly created_at: number
  readonly last_seen_at: number
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const DEFAULT_TTL_SECONDS = 90 * 24 * 60 * 60

function tokenTtlSeconds(env: Env): number {
  const parsed = Number(env.TOKEN_TTL_SECONDS)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TTL_SECONDS
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

function sessionUser(env: Env, request: Request): Promise<User | null> {
  return authenticate(env, request)
}

async function authenticate(env: Env, request: Request): Promise<User | null> {
  const header = request.headers.get("authorization")
  if (header === null) return null
  const match = /^Bearer (.+)$/.exec(header)
  if (match === null) return null
  const tokenHash = await hashToken(match[1] ?? "")
  const now = Date.now()
  return await env.DB.prepare(
    `SELECT users.id, users.email
     FROM auth_sessions
     JOIN users ON users.id = auth_sessions.user_id
     WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ?`,
  )
    .bind(tokenHash, now)
    .first<User>()
}

async function issueSession(env: Env, user: User): Promise<Response> {
  const token = generateToken()
  const tokenHash = await hashToken(token)
  const now = Date.now()
  const expiresAt = now + tokenTtlSeconds(env) * 1000
  await env.DB.prepare(
    "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
  )
    .bind(tokenHash, user.id, now, expiresAt)
    .run()
  return json({ token, token_type: "Bearer", user: { id: user.id, email: user.email } })
}

async function readStreak(env: Env, user: User, timezone: string | undefined): Promise<Streak> {
  const result = await env.DB.prepare("SELECT day FROM streak_days WHERE user_id = ? ORDER BY day")
    .bind(user.id)
    .all<{ day: string }>()
  return computeStreak(result.results.map((row) => row.day), todayIn(timezone))
}

async function checkInStreak(env: Env, user: User, timezone: string | undefined): Promise<Streak> {
  const today = todayIn(timezone)
  await env.DB.prepare("INSERT INTO streak_days (user_id, day, created_at) VALUES (?, ?, ?) ON CONFLICT(user_id, day) DO NOTHING")
    .bind(user.id, today, Date.now())
    .run()
  return readStreak(env, user, timezone)
}

async function register(env: Env, request: Request): Promise<Response> {
  const parsed = await readJson<{ email?: unknown; password?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const { email, password } = parsed.value
  if (typeof email !== "string" || typeof password !== "string") return fail(400, "email and password are required")
  const normalized = email.trim().toLowerCase()
  if (!EMAIL.test(normalized)) return fail(400, "invalid email")
  if (password.length < 8) return fail(400, "password must be at least 8 characters")

  const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(normalized).first()
  if (existing !== null) return fail(409, "email already registered")

  const user: User = { id: crypto.randomUUID(), email: normalized }
  const passwordHash = await hashPassword(password)
  try {
    await env.DB.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
      .bind(user.id, user.email, passwordHash, Date.now())
      .run()
  } catch {
    return fail(409, "email already registered")
  }
  return await issueSession(env, user)
}

async function login(env: Env, request: Request): Promise<Response> {
  const parsed = await readJson<{ email?: unknown; password?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const { email, password } = parsed.value
  if (typeof email !== "string" || typeof password !== "string") return fail(400, "email and password are required")

  const user = await env.DB.prepare("SELECT id, email, password_hash FROM users WHERE email = ?")
    .bind(email.trim().toLowerCase())
    .first<{ id: string; email: string; password_hash: string }>()
  if (user === null || !(await verifyPassword(password, user.password_hash))) {
    return fail(401, "invalid email or password")
  }
  return await issueSession(env, { id: user.id, email: user.email })
}

async function logout(env: Env, request: Request): Promise<Response> {
  const header = request.headers.get("authorization")
  const match = header === null ? null : /^Bearer (.+)$/.exec(header)
  if (match !== null) {
    try {
      await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(await hashToken(match[1] ?? "")).run()
    } catch {
      // Best effort: the client owns the token and it expires on its own.
    }
  }
  return new Response(null, { status: 204 })
}

async function listDevices(env: Env, user: User): Promise<Response> {
  const devices = await env.DB.prepare(
    "SELECT * FROM devices WHERE user_id = ? ORDER BY last_seen_at DESC",
  )
    .bind(user.id)
    .all<Device>()
  return json({ devices: devices.results })
}

async function registerDevice(env: Env, user: User, request: Request): Promise<Response> {
  const parsed = await readJson<{
    id?: unknown
    name?: unknown
    hostname?: unknown
    platform?: unknown
    gatewayVersion?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response
  const { id } = parsed.value
  if (typeof id !== "string" || id.length === 0) return fail(400, "device id is required")

  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO devices (id, user_id, name, hostname, platform, gateway_version, created_at, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
  )
    .bind(
      id,
      user.id,
      optionalString(parsed.value.name),
      optionalString(parsed.value.hostname),
      optionalString(parsed.value.platform),
      optionalString(parsed.value.gatewayVersion),
      now,
      now,
    )
    .run()

  const device = await env.DB.prepare("SELECT * FROM devices WHERE id = ? AND user_id = ?")
    .bind(id, user.id)
    .first<Device>()
  if (device === null) return fail(409, "device is registered to another account")
  return json({ device })
}

async function heartbeat(env: Env, user: User, deviceId: string): Promise<Response> {
  const now = Date.now()
  const result = await env.DB.prepare("UPDATE devices SET last_seen_at = ? WHERE id = ? AND user_id = ?")
    .bind(now, deviceId, user.id)
    .run()
  if (result.meta.changes === 0) return fail(404, "device not found")
  return json({ ok: true, last_seen_at: now })
}

interface SessionRow {
  readonly device_id: string
  readonly session_id: string
  readonly title: string | null
  readonly directory: string | null
  readonly time_created: number
  readonly time_updated: number
  readonly updated_at: number
  readonly device_name: string | null
}

async function listSessions(env: Env, user: User): Promise<Response> {
  const result = await env.DB.prepare(
    `SELECT s.device_id, s.session_id, s.title, s.directory, s.time_created, s.time_updated, s.updated_at,
            d.name AS device_name
     FROM sessions_snapshot s
     JOIN devices d ON d.id = s.device_id
     WHERE d.user_id = ?
     ORDER BY s.time_updated DESC`,
  )
    .bind(user.id)
    .all<SessionRow>()
  return json({ sessions: result.results })
}

interface MessageRow {
  readonly message_id: string
  readonly seq: number
  readonly role: string | null
  readonly data: string
  readonly parts: string
  readonly time_created: number
}

function parseParts(value: string): unknown[] {
  const parsed = safeParse(value)
  if (!Array.isArray(parsed)) return []
  return parsed.map((part) => {
    if (typeof part !== "object" || part === null) return part
    const record = part as Record<string, unknown>
    return { ...record, data: typeof record.data === "string" ? safeParse(record.data) : record.data }
  })
}

async function listMessages(env: Env, user: User, deviceId: string, sessionId: string): Promise<Response> {
  const ownership = await env.DB.prepare("SELECT 1 FROM devices WHERE id = ? AND user_id = ?")
    .bind(deviceId, user.id)
    .first()
  if (ownership === null) return fail(404, "session not found")

  const result = await env.DB.prepare(
    "SELECT message_id, seq, role, data, parts, time_created FROM session_messages WHERE device_id = ? AND session_id = ? ORDER BY seq",
  )
    .bind(deviceId, sessionId)
    .all<MessageRow>()

  return json({
    messages: result.results.map((row) => ({
      message_id: row.message_id,
      seq: row.seq,
      role: row.role,
      time_created: row.time_created,
      data: safeParse(row.data),
      parts: parseParts(row.parts),
    })),
  })
}

function safeParse(value: string): unknown {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

interface SyncSession {
  readonly session_id: string
  readonly title: string | null
  readonly directory: string | null
  readonly time_created: number
  readonly time_updated: number
}

interface SyncMessage {
  readonly session_id: string
  readonly message_id: string
  readonly seq: number
  readonly role: string | null
  readonly data: string
  readonly time_created: number
  readonly parts: string
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asText(value: unknown): string | null {
  return typeof value === "string" ? value : null
}

function asTime(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function parseSyncSessions(value: unknown): SyncSession[] | null {
  if (!Array.isArray(value) || value.length > 200) return null
  const sessions: SyncSession[] = []
  for (const item of value) {
    const row = asRecord(item)
    const sessionId = row === null ? null : asText(row.session_id)
    const timeCreated = row === null ? null : asTime(row.time_created)
    const timeUpdated = row === null ? null : asTime(row.time_updated)
    if (sessionId === null || sessionId.length === 0 || timeCreated === null || timeUpdated === null) return null
    sessions.push({
      session_id: sessionId,
      title: row === null ? null : asText(row.title),
      directory: row === null ? null : asText(row.directory),
      time_created: timeCreated,
      time_updated: timeUpdated,
    })
  }
  return sessions
}

function parseSyncMessages(value: unknown): SyncMessage[] | null {
  if (!Array.isArray(value) || value.length > 200) return null
  const messages: SyncMessage[] = []
  for (const item of value) {
    const row = asRecord(item)
    const sessionId = row === null ? null : asText(row.session_id)
    const messageId = row === null ? null : asText(row.message_id)
    const seq = row === null ? null : asTime(row.seq)
    const data = row === null ? null : asText(row.data)
    const timeCreated = row === null ? null : asTime(row.time_created)
    if (sessionId === null || sessionId.length === 0 || messageId === null || messageId.length === 0 || seq === null || data === null || timeCreated === null) return null
    messages.push({
      session_id: sessionId,
      message_id: messageId,
      seq,
      role: row === null ? null : asText(row.role),
      data,
      time_created: timeCreated,
      parts: row === null ? "[]" : asText(row.parts) ?? "[]",
    })
  }
  return messages
}

type Statement = ReturnType<Env["DB"]["prepare"]>

async function syncDevice(env: Env, user: User, deviceId: string, body: { sessions?: unknown; messages?: unknown }): Promise<Response> {
  const sessions = parseSyncSessions(body.sessions)
  const messages = parseSyncMessages(body.messages)
  if (sessions === null || messages === null) return fail(400, "invalid sync payload")

  const ownership = await env.DB.prepare("SELECT 1 FROM devices WHERE id = ? AND user_id = ?")
    .bind(deviceId, user.id)
    .first()
  if (ownership === null) return fail(404, "device not found")

  const statements: Statement[] = sessions.map((session) =>
    env.DB.prepare(
      `INSERT INTO sessions_snapshot (device_id, session_id, title, directory, time_created, time_updated, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(device_id, session_id) DO UPDATE SET
         title = excluded.title,
         directory = excluded.directory,
         time_created = excluded.time_created,
         time_updated = excluded.time_updated,
         updated_at = excluded.updated_at`,
    ).bind(deviceId, session.session_id, session.title, session.directory, session.time_created, session.time_updated, Date.now()),
  )

  for (const message of messages) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO session_messages (device_id, session_id, message_id, seq, role, data, time_created, parts)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(device_id, session_id, message_id, seq) DO UPDATE SET
           role = excluded.role,
           data = excluded.data,
           time_created = excluded.time_created,
           parts = excluded.parts`,
      ).bind(deviceId, message.session_id, message.message_id, message.seq, message.role, message.data, message.time_created, message.parts),
    )
  }

  if (statements.length > 0) await env.DB.batch(statements)
  return json({ ok: true, sessions: sessions.length, messages: messages.length })
}

async function route(request: Request, url: URL, env: Env): Promise<Response> {
  const path = url.pathname
  const method = request.method

  if (path === "/health" && method === "GET") return json({ ok: true })

  if (path === "/auth/register" && method === "POST") return await register(env, request)
  if (path === "/auth/login" && method === "POST") return await login(env, request)
  if (path === "/auth/providers" && method === "GET") return json({ providers: listProviders(env) })

  const oauthStartMatch = /^\/auth\/([^/]+)\/start$/.exec(path)
  if (oauthStartMatch && method === "GET") return await handleOAuthStart(request, env, oauthStartMatch[1]!)

  const oauthCallbackMatch = /^\/auth\/([^/]+)\/callback$/.exec(path)
  if (oauthCallbackMatch && method === "GET") return await handleOAuthCallback(request, env, oauthCallbackMatch[1]!)

  if (path === "/auth/confirm" && method === "POST") return await handleOAuthConfirm(request, env)

  if (path === "/auth/logout" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await logout(env, request)
  }
  if (path === "/auth/me" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return json({ user })
  }

  if (path === "/streak" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return json({ streak: await readStreak(env, user, url.searchParams.get("timezone") ?? undefined) })
  }

  if (path === "/streak/checkin" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    const parsed = await readJson<{ timezone?: unknown }>(request)
    if (!parsed.ok) return parsed.response
    const timezone = typeof parsed.value.timezone === "string" ? parsed.value.timezone : undefined
    return json({ streak: await checkInStreak(env, user, timezone) })
  }

  if (path === "/devices" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await listDevices(env, user)
  }
  if (path === "/devices" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await registerDevice(env, user, request)
  }

  const heartbeatMatch = /^\/devices\/([^/]+)\/heartbeat$/.exec(path)
  if (heartbeatMatch !== null && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await heartbeat(env, user, heartbeatMatch[1] ?? "")
  }

  if (path === "/sessions" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await listSessions(env, user)
  }

  const syncMatch = /^\/devices\/([^/]+)\/sync$/.exec(path)
  if (syncMatch !== null && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    const parsed = await readJson<{ sessions?: unknown; messages?: unknown }>(request)
    if (!parsed.ok) return parsed.response
    return await syncDevice(env, user, syncMatch[1] ?? "", parsed.value)
  }

  const messagesMatch = /^\/devices\/([^/]+)\/sessions\/([^/]+)\/messages$/.exec(path)
  if (messagesMatch !== null && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await listMessages(env, user, messagesMatch[1] ?? "", messagesMatch[2] ?? "")
  }

  return fail(404, "not found")
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders()
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors })
    try {
      const response = await route(request, new URL(request.url), env)
      return withCors(response, cors)
    } catch (error) {
      console.error("unhandled request error", error)
      return withCors(fail(500, "internal error"), cors)
    }
  },
} satisfies ExportedHandler<Env>