import { corsHeaders, fail, json, readJson, withCors } from "./http"
import { hashPassword, passwordProblem, verifyPassword } from "./password"
import { generateToken, hashToken } from "./token"
import { handleOAuthStart, handleOAuthCallback, handleOAuthConfirm, listProviders } from "./oauth"
import { computeStreak, todayIn, type Streak } from "./streak"

export interface Env {
  readonly DB: D1Database
  readonly STAGE?: string
  readonly TOKEN_TTL_SECONDS?: string
  readonly APP_ORIGIN?: string
  readonly ADMIN_EMAILS?: string
  readonly OAUTH_GOOGLE_CLIENT_ID?: string
  readonly OAUTH_GOOGLE_CLIENT_SECRET?: string
  readonly OAUTH_DISCORD_CLIENT_ID?: string
  readonly OAUTH_DISCORD_CLIENT_SECRET?: string
  readonly DISCORD_BOT_TOKEN?: string
  readonly DISCORD_GUILD_ID?: string
  readonly DISCORD_VERIFIED_ROLE_ID?: string
  readonly BOT_LEVELS_TOKEN?: string
  /** Optional Cloudflare Turnstile keys. When the secret is set, login and register require a valid token. */
  readonly TURNSTILE_SECRET_KEY?: string
  readonly TURNSTILE_SITE_KEY?: string
  /** Daily seconds allowed with the included models (default 5 hours). */
  readonly FREE_DAILY_SECONDS?: string
}

interface User {
  readonly id: string
  readonly email: string
  readonly session_id?: string | null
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
// Sessions last a year and renew on every /auth/me, so reopening the app stays signed in.
const DEFAULT_TTL_SECONDS = 365 * 24 * 60 * 60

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
    `SELECT users.id, users.email, COALESCE(auth_sessions.session_id, substr(auth_sessions.token_hash, 1, 16)) AS session_id
     FROM auth_sessions
     JOIN users ON users.id = auth_sessions.user_id
     WHERE auth_sessions.token_hash = ? AND auth_sessions.expires_at > ?`,
  )
    .bind(tokenHash, now)
    .first<User>()
}

function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"
}

async function issueSession(env: Env, user: User, request?: Request): Promise<Response> {
  const token = generateToken()
  const tokenHash = await hashToken(token)
  const now = Date.now()
  const expiresAt = now + tokenTtlSeconds(env) * 1000
  await env.DB.prepare(
    "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, session_id, user_agent, ip, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(
      tokenHash,
      user.id,
      now,
      expiresAt,
      crypto.randomUUID(),
      request?.headers.get("user-agent")?.slice(0, 200) ?? null,
      request ? clientIp(request) : null,
      now,
    )
    .run()
  return json({ token, token_type: "Bearer", user: { id: user.id, email: user.email } })
}

interface RateLimitState {
  readonly limited: boolean
  readonly retryAfter: number
}

// Sliding fixed-window limit persisted in D1 so it works across Worker isolates.
async function rateLimit(env: Env, key: string, limit: number, windowMs: number): Promise<RateLimitState> {
  const now = Date.now()
  const row = await env.DB.prepare(
    "SELECT attempts, window_start, blocked_until FROM auth_rate_limits WHERE key = ?",
  )
    .bind(key)
    .first<{ attempts: number; window_start: number; blocked_until: number }>()
  if (row && row.blocked_until > now) return { limited: true, retryAfter: Math.ceil((row.blocked_until - now) / 1000) }
  if (!row || now - row.window_start > windowMs) {
    await env.DB.prepare(
      "INSERT INTO auth_rate_limits (key, attempts, window_start, blocked_until) VALUES (?, 1, ?, 0) ON CONFLICT(key) DO UPDATE SET attempts = 1, window_start = excluded.window_start, blocked_until = 0",
    )
      .bind(key, now)
      .run()
    return { limited: false, retryAfter: 0 }
  }
  const attempts = row.attempts + 1
  const blockedUntil = attempts >= limit ? now + windowMs : 0
  await env.DB.prepare("UPDATE auth_rate_limits SET attempts = ?, blocked_until = ? WHERE key = ?")
    .bind(attempts, blockedUntil, key)
    .run()
  return blockedUntil > 0 ? { limited: true, retryAfter: Math.ceil((blockedUntil - now) / 1000) } : { limited: false, retryAfter: 0 }
}

async function clearRateLimit(env: Env, key: string): Promise<void> {
  await env.DB.prepare("DELETE FROM auth_rate_limits WHERE key = ?").bind(key).run()
}

function tooManyAttempts(retryAfter: number): Response {
  const response = json({ error: "too_many_attempts", code: "rate_limited", retry_after: retryAfter }, 429)
  response.headers.set("retry-after", String(retryAfter))
  return response
}

function passwordFail(problem: NonNullable<ReturnType<typeof passwordProblem>>): Response {
  if (problem === "too_short") return fail(400, "password must be at least 8 characters", { code: "password_too_short" })
  if (problem === "too_long") return fail(400, "password is too long", { code: "password_too_long" })
  if (problem === "needs_letter" || problem === "needs_number") {
    return fail(400, "password must contain a letter and a number", { code: "password_weak" })
  }
  return fail(400, "password is required", { code: "password_required" })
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

interface AppStatus {
  readonly maintenance: boolean
  readonly message: string
  readonly updated_at: number
  /** Timestamp of the last global "Actualizar" sent from the admin panel. Row id = 2 holds it. */
  readonly update_at: number
}

async function readAppStatus(env: Env): Promise<AppStatus> {
  const row = await env.DB.prepare("SELECT maintenance, message, updated_at FROM app_status WHERE id = 1")
    .first<{ maintenance: number; message: string; updated_at: number }>()
  const update = await env.DB.prepare("SELECT updated_at FROM app_status WHERE id = 2")
    .first<{ updated_at: number }>()
  if (row === null) return { maintenance: false, message: "", updated_at: 0, update_at: update?.updated_at ?? 0 }
  return {
    maintenance: row.maintenance === 1,
    message: row.message ?? "",
    updated_at: row.updated_at,
    update_at: update?.updated_at ?? 0,
  }
}

async function writeAppStatus(env: Env, next: { maintenance: boolean; message: string }): Promise<AppStatus> {
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO app_status (id, maintenance, message, updated_at) VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET maintenance = excluded.maintenance, message = excluded.message, updated_at = excluded.updated_at`,
  )
    .bind(next.maintenance ? 1 : 0, next.message, now)
    .run()
  return readAppStatus(env)
}

async function writeUpdate(env: Env): Promise<AppStatus> {
  const now = Date.now()
  await env.DB.prepare(
    `INSERT INTO app_status (id, maintenance, message, updated_at) VALUES (2, 0, '', ?)
     ON CONFLICT(id) DO UPDATE SET updated_at = excluded.updated_at`,
  )
    .bind(now)
    .run()
  return readAppStatus(env)
}

interface Announcement {
  readonly id: number
  readonly message: string
  readonly created_at: number
}

// Latest message sent from the admin panel; every CraftCode app shows it as a banner.
async function readLatestAnnouncement(env: Env): Promise<Announcement | null> {
  try {
    const row = await env.DB.prepare(
      "SELECT id, message, created_at FROM announcements ORDER BY id DESC LIMIT 1",
    ).first<Announcement>()
    return row ?? null
  } catch {
    // Migration 0008 creates the table; keep /status working if it has not been applied yet.
    return null
  }
}

async function writeAnnouncement(env: Env, message: string): Promise<Announcement> {
  const now = Date.now()
  const result = await env.DB.prepare("INSERT INTO announcements (message, created_at) VALUES (?, ?)")
    .bind(message, now)
    .run()
  return { id: Number(result.meta?.last_row_id ?? 0), message, created_at: now }
}

async function statusWithAnnouncement(env: Env): Promise<AppStatus & { announcement: Announcement | null }> {
  const [status, announcement] = await Promise.all([readAppStatus(env), readLatestAnnouncement(env)])
  return { ...status, announcement }
}

async function adminSendAnnouncement(env: Env, user: User, request: Request): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  const parsed = await readJson<{ message?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const raw = typeof parsed.value.message === "string" ? parsed.value.message.trim() : ""
  if (raw.length === 0) return fail(400, "message is required", { code: "invalid_message" })
  if (raw.length > 500) return fail(400, "message must be 500 characters or fewer", { code: "invalid_message" })
  return json({ announcement: await writeAnnouncement(env, raw) })
}

function isAdmin(user: User, env: Env): boolean {
  const admins = (env.ADMIN_EMAILS ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email.length > 0)
  return admins.includes(user.email.trim().toLowerCase())
}

const MAINTENANCE_MESSAGE = "CraftCode está en mantenimiento. Vuelve a intentarlo en unos minutos."

// Auth and admin routes stay open during maintenance so the owner can sign in, turn it off, and users can still see their account.
function maintenanceExempt(path: string): boolean {
  return (
    path === "/health" ||
    path === "/status" ||
    path === "/leaderboard" ||
    path === "/promotions" ||
    path.startsWith("/auth/") ||
    path.startsWith("/admin/") ||
    path.startsWith("/bot/")
  )
}

const LEVELS_TABLE = `CREATE TABLE IF NOT EXISTS levels (
  guild_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  xp INTEGER NOT NULL DEFAULT 0,
  level INTEGER NOT NULL DEFAULT 0,
  messages INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (guild_id, user_id)
)`

interface LevelRow {
  readonly id: string
  readonly name: string
  readonly xp: number
  readonly level: number
  readonly messages: number
}

async function readLeaderboard(env: Env): Promise<Response> {
  await env.DB.prepare(LEVELS_TABLE).run()
  const rows = await env.DB.prepare(
    "SELECT user_id AS id, name, xp, level, messages, updated_at FROM levels ORDER BY xp DESC, updated_at ASC LIMIT 50",
  ).all<LevelRow & { updated_at: number }>()
  return json({
    users: rows.results.map((row, index) => ({
      rank: index + 1,
      id: row.id,
      name: row.name,
      xp: row.xp,
      level: row.level,
      messages: row.messages,
    })),
    updated_at: rows.results[0]?.updated_at ?? 0,
  })
}

function botAuthorized(env: Env, request: Request): Response | null {
  const token = env.BOT_LEVELS_TOKEN ?? ""
  if (token.length === 0) return fail(503, "bot endpoint not configured", { code: "bot_not_configured" })
  const header = request.headers.get("authorization") ?? ""
  if (header !== `Bearer ${token}`) return fail(401, "unauthorized")
  return null
}

// Discord accounts linked to a web account. The bot gives those members the registered role
// as soon as they are in the server, even if they joined after signing in on the web.
async function handleBotDiscordMembers(env: Env, request: Request): Promise<Response> {
  const denied = botAuthorized(env, request)
  if (denied !== null) return denied
  const rows = await env.DB.prepare(
    `SELECT oauth_accounts.provider_user_id AS id, users.email AS email
     FROM oauth_accounts
     JOIN users ON users.id = oauth_accounts.user_id
     WHERE oauth_accounts.provider = 'discord'
     ORDER BY oauth_accounts.created_at DESC
     LIMIT 5000`,
  ).all<{ id: string; email: string }>()
  return json({ users: rows.results })
}

async function handleBotLevels(env: Env, request: Request): Promise<Response> {
  const denied = botAuthorized(env, request)
  if (denied !== null) return denied
  const parsed = await readJson<{ guild_id?: unknown; users?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const guildId = typeof parsed.value.guild_id === "string" ? parsed.value.guild_id.slice(0, 64) : ""
  if (!guildId) return fail(400, "guild_id is required")
  const users = Array.isArray(parsed.value.users) ? parsed.value.users.slice(0, 500) : []
  await env.DB.prepare(LEVELS_TABLE).run()
  const now = Date.now()
  const statements = users.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return []
    const row = entry as Record<string, unknown>
    const id = typeof row.id === "string" ? row.id.slice(0, 64) : ""
    if (!id) return []
    const name = typeof row.name === "string" ? row.name.slice(0, 80) : ""
    const xp = Number.isFinite(Number(row.xp)) ? Math.max(0, Math.floor(Number(row.xp))) : 0
    const level = Number.isFinite(Number(row.level)) ? Math.max(0, Math.floor(Number(row.level))) : 0
    const messages = Number.isFinite(Number(row.messages)) ? Math.max(0, Math.floor(Number(row.messages))) : 0
    return [
      env.DB.prepare(
        `INSERT INTO levels (guild_id, user_id, name, xp, level, messages, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(guild_id, user_id) DO UPDATE SET name = excluded.name, xp = excluded.xp, level = excluded.level, messages = excluded.messages, updated_at = excluded.updated_at`,
      ).bind(guildId, id, name, xp, level, messages, now),
    ]
  })
  if (statements.length > 0) await env.DB.batch(statements)
  return json({ ok: true, updated: statements.length })
}

async function adminStatus(env: Env, user: User): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  return json(await statusWithAnnouncement(env))
}

async function adminUpdateStatus(env: Env, user: User, request: Request): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  const parsed = await readJson<{ maintenance?: unknown; message?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const current = await readAppStatus(env)
  const maintenance = typeof parsed.value.maintenance === "boolean" ? parsed.value.maintenance : current.maintenance
  let message = current.message
  if (typeof parsed.value.message === "string") {
    message = parsed.value.message.trim().slice(0, 500)
  } else if (parsed.value.message === null) {
    message = ""
  }
  const saved = await writeAppStatus(env, { maintenance, message })
  return json({ ...saved, announcement: await readLatestAnnouncement(env) })
}

async function captchaOk(env: Env, request: Request, token: unknown): Promise<boolean> {
  const secret = env.TURNSTILE_SECRET_KEY ?? ""
  // Sin clave configurada el captcha queda desactivado y solo actúan los límites de peticiones.
  if (secret.length === 0) return true
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return false
  try {
    const body = new URLSearchParams({ secret, response: token, remoteip: clientIp(request) })
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body })
    if (!response.ok) return false
    const data = (await response.json()) as { success?: unknown }
    return data.success === true
  } catch {
    return false
  }
}

const USAGE_TABLE = `CREATE TABLE IF NOT EXISTS daily_usage (
  user_id TEXT NOT NULL,
  day TEXT NOT NULL,
  seconds INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, day)
)`

const DEFAULT_FREE_DAILY_SECONDS = 5 * 60 * 60
// A client reports every few seconds; this cap only stops a single request from adding a large jump.
const MAX_USAGE_REPORT_SECONDS = 300

function freeDailySeconds(env: Env): number {
  const value = Number(env.FREE_DAILY_SECONDS)
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : DEFAULT_FREE_DAILY_SECONDS
}

function utcDay(now: number): string {
  return new Date(now).toISOString().slice(0, 10)
}

function secondsUntilUtcMidnight(now: number): number {
  const next = new Date(now)
  next.setUTCHours(24, 0, 0, 0)
  return Math.max(0, Math.floor((next.getTime() - now) / 1000))
}

async function usageSnapshot(env: Env, user: User): Promise<Record<string, unknown>> {
  await env.DB.prepare(USAGE_TABLE).run()
  const now = Date.now()
  const day = utcDay(now)
  const row = await env.DB.prepare("SELECT seconds FROM daily_usage WHERE user_id = ? AND day = ?")
    .bind(user.id, day)
    .first<{ seconds: number }>()
  const limit = freeDailySeconds(env)
  const used = Math.max(0, Math.min(limit, Number(row?.seconds ?? 0)))
  return {
    day,
    limit_seconds: limit,
    used_seconds: used,
    remaining_seconds: Math.max(0, limit - used),
    resets_in_seconds: secondsUntilUtcMidnight(now),
  }
}

async function getUsage(env: Env, user: User): Promise<Response> {
  return json(await usageSnapshot(env, user))
}

async function reportUsage(env: Env, user: User, request: Request): Promise<Response> {
  const parsed = await readJson<{ seconds?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const raw = Number(parsed.value.seconds)
  const seconds = Number.isFinite(raw) ? Math.max(0, Math.min(MAX_USAGE_REPORT_SECONDS, Math.floor(raw))) : 0
  await env.DB.prepare(USAGE_TABLE).run()
  if (seconds > 0) {
    const now = Date.now()
    await env.DB.prepare(
      `INSERT INTO daily_usage (user_id, day, seconds, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, day) DO UPDATE SET seconds = daily_usage.seconds + excluded.seconds, updated_at = excluded.updated_at`,
    )
      .bind(user.id, utcDay(now), seconds, now)
      .run()
  }
  return json(await usageSnapshot(env, user))
}

async function register(env: Env, request: Request): Promise<Response> {
  const limit = await rateLimit(env, `register:ip:${clientIp(request)}`, 10, 60 * 60 * 1000)
  if (limit.limited) return tooManyAttempts(limit.retryAfter)

  const parsed = await readJson<{ email?: unknown; password?: unknown; turnstileToken?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const { email, password } = parsed.value
  if (typeof email !== "string" || typeof password !== "string") return fail(400, "email and password are required")
  const normalized = email.trim().toLowerCase()
  if (normalized.length > 320 || !EMAIL.test(normalized)) return fail(400, "invalid email", { code: "invalid_email" })
  const problem = passwordProblem(password)
  if (problem !== null) return passwordFail(problem)
  if (!(await captchaOk(env, request, parsed.value.turnstileToken))) return fail(400, "captcha required", { code: "captcha_required" })

  const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(normalized).first()
  if (existing !== null) return fail(409, "email already registered", { code: "email_taken" })

  const user: User = { id: crypto.randomUUID(), email: normalized }
  const passwordHash = await hashPassword(password)
  try {
    await env.DB.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
      .bind(user.id, user.email, passwordHash, Date.now())
      .run()
  } catch {
    return fail(409, "email already registered", { code: "email_taken" })
  }
  return await issueSession(env, user, request)
}

async function login(env: Env, request: Request): Promise<Response> {
  const parsed = await readJson<{ email?: unknown; password?: unknown; turnstileToken?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const { email, password } = parsed.value
  if (typeof email !== "string" || typeof password !== "string") return fail(400, "email and password are required")
  if (!(await captchaOk(env, request, parsed.value.turnstileToken))) return fail(400, "captcha required", { code: "captcha_required" })

  const normalized = email.trim().toLowerCase()
  const ipLimit = await rateLimit(env, `login:ip:${clientIp(request)}`, 30, 15 * 60 * 1000)
  if (ipLimit.limited) return tooManyAttempts(ipLimit.retryAfter)
  const emailKey = `login:email:${normalized}`
  const emailLimit = await rateLimit(env, emailKey, 8, 15 * 60 * 1000)
  if (emailLimit.limited) return tooManyAttempts(emailLimit.retryAfter)

  const user = await env.DB.prepare("SELECT id, email, password_hash FROM users WHERE email = ?")
    .bind(normalized)
    .first<{ id: string; email: string; password_hash: string }>()
  if (user === null || !(await verifyPassword(password, user.password_hash))) {
    return fail(401, "invalid email or password", { code: "invalid_credentials" })
  }
  await clearRateLimit(env, emailKey)
  return await issueSession(env, { id: user.id, email: user.email }, request)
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
  readonly last_role: string | null
  readonly last_message_at: number | null
}

// A session is busy while its last synced message is an active step. CraftCode
// writes an "idle" message when a turn ends, so the last role tells us whether
// the agent is still working without a separate status table. Old sessions that
// ended before the idle marker existed are treated as idle after a short window.
const WORKING_WINDOW_MS = 10 * 60 * 1000
function sessionWorking(role: string | null, lastMessageAt: number | null): boolean {
  const active = role === "user" || role === "assistant" || role === "compaction" || role === "synthetic"
  if (!active || typeof lastMessageAt !== "number") return false
  return Date.now() - lastMessageAt <= WORKING_WINDOW_MS
}

async function listSessions(env: Env, user: User): Promise<Response> {
  const result = await env.DB.prepare(
    `SELECT s.device_id, s.session_id, s.title, s.directory, s.time_created, s.time_updated, s.updated_at,
            d.name AS device_name,
            (SELECT m.role FROM session_messages m
             WHERE m.device_id = s.device_id AND m.session_id = s.session_id
             ORDER BY m.seq DESC, m.time_created DESC LIMIT 1) AS last_role,
            (SELECT m.time_created FROM session_messages m
             WHERE m.device_id = s.device_id AND m.session_id = s.session_id
             ORDER BY m.seq DESC, m.time_created DESC LIMIT 1) AS last_message_at
     FROM sessions_snapshot s
     JOIN devices d ON d.id = s.device_id
     WHERE d.user_id = ?
     ORDER BY s.time_updated DESC`,
  )
    .bind(user.id)
    .all<SessionRow>()
  return json({
    sessions: result.results.map((row) => ({
      device_id: row.device_id,
      session_id: row.session_id,
      title: row.title,
      directory: row.directory,
      time_created: row.time_created,
      time_updated: row.time_updated,
      updated_at: row.updated_at,
      device_name: row.device_name,
      working: sessionWorking(row.last_role, row.last_message_at),
      last_message_at: row.last_message_at,
    })),
  })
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

async function clearSessions(env: Env, user: User): Promise<Response> {
  const results = await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM session_messages WHERE device_id IN (SELECT id FROM devices WHERE user_id = ?)",
    ).bind(user.id),
    env.DB.prepare(
      "DELETE FROM sessions_snapshot WHERE device_id IN (SELECT id FROM devices WHERE user_id = ?)",
    ).bind(user.id),
    env.DB.prepare("DELETE FROM session_commands WHERE user_id = ?").bind(user.id),
  ])

  return json({
    ok: true,
    deleted: results[1]?.meta.changes ?? 0,
    messages: results[0]?.meta.changes ?? 0,
    commands: results[2]?.meta.changes ?? 0,
  })
}

interface CommandRow {
  readonly id: string
  readonly session_id: string
  readonly text: string
  readonly created_at: number
  readonly directory: string | null
}

const MAX_MESSAGE_LENGTH = 20_000

async function enqueueCommand(env: Env, user: User, deviceId: string, sessionId: string, request: Request): Promise<Response> {
  const parsed = await readJson<{ text?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  if (typeof parsed.value.text !== "string") return fail(400, "message text is required", { code: "empty_message" })
  const text = parsed.value.text.trim()
  if (text.length === 0) return fail(400, "message text is required", { code: "empty_message" })
  if (text.length > MAX_MESSAGE_LENGTH) return fail(400, "message is too long", { code: "message_too_long" })

  const ownership = await env.DB.prepare("SELECT 1 FROM devices WHERE id = ? AND user_id = ?")
    .bind(deviceId, user.id)
    .first()
  if (ownership === null) return fail(404, "session not found")

  const session = await env.DB.prepare("SELECT 1 FROM sessions_snapshot WHERE device_id = ? AND session_id = ?")
    .bind(deviceId, sessionId)
    .first()
  if (session === null) return fail(404, "session not found")

  // The id is also the durable message id on the local server, so a retried
  // delivery after a lost acknowledgement does not add a second message.
  const id = `msg_${crypto.randomUUID()}`
  const now = Date.now()
  await env.DB.prepare(
    "INSERT INTO session_commands (id, user_id, device_id, session_id, text, status, created_at) VALUES (?, ?, ?, ?, ?, 'pending', ?)",
  )
    .bind(id, user.id, deviceId, sessionId, text, now)
    .run()
  return json({ command: { id, status: "pending", created_at: now } }, 201)
}

async function listCommands(env: Env, user: User, deviceId: string): Promise<Response> {
  const ownership = await env.DB.prepare("SELECT 1 FROM devices WHERE id = ? AND user_id = ?")
    .bind(deviceId, user.id)
    .first()
  if (ownership === null) return fail(404, "device not found")

  const result = await env.DB.prepare(
    `SELECT c.id, c.session_id, c.text, c.created_at, s.directory
     FROM session_commands c
     LEFT JOIN sessions_snapshot s ON s.device_id = c.device_id AND s.session_id = c.session_id
     WHERE c.user_id = ? AND c.device_id = ? AND c.status = 'pending'
     ORDER BY c.created_at ASC
     LIMIT 20`,
  )
    .bind(user.id, deviceId)
    .all<CommandRow>()
  return json({ commands: result.results })
}

async function acknowledgeCommand(env: Env, user: User, deviceId: string, commandId: string, request: Request): Promise<Response> {
  const parsed = await readJson<{ status?: unknown; error?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const status = parsed.value.status === "failed" ? "failed" : "delivered"
  const error = status === "failed" ? (optionalString(parsed.value.error)?.slice(0, 500) ?? "delivery failed") : null
  await env.DB.prepare(
    "UPDATE session_commands SET status = ?, error = ?, delivered_at = ? WHERE id = ? AND user_id = ? AND device_id = ? AND status = 'pending'",
  )
    .bind(status, error, Date.now(), commandId, user.id, deviceId)
    .run()
  return json({ ok: true })
}

interface AccountSessionRow {
  readonly session_id: string
  readonly created_at: number
  readonly expires_at: number
  readonly last_seen_at: number | null
  readonly user_agent: string | null
  readonly ip: string | null
}

async function listAccountSessions(env: Env, user: User): Promise<Response> {
  const now = Date.now()
  const result = await env.DB.prepare(
    `SELECT COALESCE(session_id, substr(token_hash, 1, 16)) AS session_id, created_at, expires_at, last_seen_at, user_agent, ip
     FROM auth_sessions
     WHERE user_id = ? AND expires_at > ?
     ORDER BY COALESCE(last_seen_at, created_at) DESC
     LIMIT 50`,
  )
    .bind(user.id, now)
    .all<AccountSessionRow>()
  return json({
    sessions: result.results.map((row) => ({
      id: row.session_id,
      created_at: row.created_at,
      expires_at: row.expires_at,
      last_seen_at: row.last_seen_at ?? row.created_at,
      user_agent: row.user_agent,
      ip: row.ip,
      current: row.session_id === user.session_id,
    })),
  })
}

async function revokeAccountSession(env: Env, user: User, sessionId: string): Promise<Response> {
  if (!sessionId) return fail(400, "session id is required")
  const result = await env.DB.prepare(
    "DELETE FROM auth_sessions WHERE user_id = ? AND COALESCE(session_id, substr(token_hash, 1, 16)) = ?",
  )
    .bind(user.id, sessionId)
    .run()
  if (result.meta.changes === 0) return fail(404, "session not found")
  return new Response(null, { status: 204 })
}

async function logoutOtherSessions(env: Env, user: User, request: Request): Promise<Response> {
  let keepCurrent = true
  const text = await request.text()
  if (text.length > 0) {
    try {
      const body = JSON.parse(text) as { keepCurrent?: unknown }
      if (body.keepCurrent === false) keepCurrent = false
    } catch {
      return fail(400, "invalid JSON body")
    }
  }
  const result = keepCurrent
    ? await env.DB.prepare(
        "DELETE FROM auth_sessions WHERE user_id = ? AND COALESCE(session_id, substr(token_hash, 1, 16)) != ?",
      )
        .bind(user.id, user.session_id ?? "")
        .run()
    : await env.DB.prepare("DELETE FROM auth_sessions WHERE user_id = ?").bind(user.id).run()
  return json({ ok: true, revoked: result.meta.changes })
}

async function changePassword(env: Env, user: User, request: Request): Promise<Response> {
  const parsed = await readJson<{ currentPassword?: unknown; newPassword?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const { currentPassword, newPassword } = parsed.value
  if (typeof currentPassword !== "string" || typeof newPassword !== "string") {
    return fail(400, "currentPassword and newPassword are required")
  }
  const limit = await rateLimit(env, `password:user:${user.id}`, 5, 15 * 60 * 1000)
  if (limit.limited) return tooManyAttempts(limit.retryAfter)

  const row = await env.DB.prepare("SELECT password_hash FROM users WHERE id = ?")
    .bind(user.id)
    .first<{ password_hash: string }>()
  if (row === null || !(await verifyPassword(currentPassword, row.password_hash))) {
    return fail(400, "current password is incorrect", { code: "invalid_current_password" })
  }
  const problem = passwordProblem(newPassword)
  if (problem !== null) return passwordFail(problem)
  if (await verifyPassword(newPassword, row.password_hash)) {
    return fail(400, "new password must be different", { code: "password_unchanged" })
  }

  const passwordHash = await hashPassword(newPassword)
  await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(passwordHash, user.id).run()
  await env.DB.prepare(
    "DELETE FROM auth_sessions WHERE user_id = ? AND COALESCE(session_id, substr(token_hash, 1, 16)) != ?",
  )
    .bind(user.id, user.session_id ?? "")
    .run()
  await clearRateLimit(env, `password:user:${user.id}`)
  return json({ ok: true })
}

const PROMOTIONS_TABLE = `CREATE TABLE IF NOT EXISTS promotions (
  id TEXT PRIMARY KEY,
  advertiser TEXT NOT NULL,
  email TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  url TEXT NOT NULL,
  placement TEXT NOT NULL DEFAULT 'both',
  plan TEXT NOT NULL DEFAULT 'basico',
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  reviewed_at INTEGER
)`

interface PromotionRow {
  readonly id: string
  readonly advertiser: string
  readonly email?: string
  readonly title: string
  readonly description: string
  readonly url: string
  readonly placement: string
  readonly plan: string
  readonly status?: string
  readonly created_at: number
  readonly reviewed_at?: number | null
}

async function ensurePromotions(env: Env): Promise<void> {
  await env.DB.prepare(PROMOTIONS_TABLE).run()
  await env.DB.prepare("CREATE INDEX IF NOT EXISTS promotions_status ON promotions(status, created_at DESC)").run()
}

function cleanText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : ""
}

function isWebUrl(value: string): boolean {
  try {
    const parsed = new URL(value)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    return false
  }
}

function publicPromotion(row: PromotionRow) {
  return {
    id: row.id,
    advertiser: row.advertiser,
    title: row.title,
    description: row.description,
    url: row.url,
    placement: row.placement,
    plan: row.plan,
    created_at: row.created_at,
  }
}

async function listPromotions(env: Env, url: URL): Promise<Response> {
  await ensurePromotions(env)
  const placement = url.searchParams.get("placement")
  const columns = "id, advertiser, title, description, url, placement, plan, created_at"
  const rows =
    placement === "web" || placement === "app"
      ? await env.DB.prepare(
          `SELECT ${columns} FROM promotions WHERE status = 'approved' AND (placement = ? OR placement = 'both') ORDER BY created_at DESC LIMIT 30`,
        )
          .bind(placement)
          .all<PromotionRow>()
      : await env.DB.prepare(`SELECT ${columns} FROM promotions WHERE status = 'approved' ORDER BY created_at DESC LIMIT 30`).all<PromotionRow>()
  return json({ promotions: rows.results.map(publicPromotion) })
}

async function createPromotion(env: Env, request: Request): Promise<Response> {
  const limit = await rateLimit(env, `promotion:ip:${clientIp(request)}`, 5, 10 * 60 * 1000)
  if (limit.limited) return tooManyAttempts(limit.retryAfter)
  const parsed = await readJson<Record<string, unknown>>(request)
  if (!parsed.ok) return parsed.response
  const advertiser = cleanText(parsed.value.advertiser, 80)
  const email = cleanText(parsed.value.email, 320).toLowerCase()
  const title = cleanText(parsed.value.title, 100)
  const description = cleanText(parsed.value.description, 500)
  const link = cleanText(parsed.value.url, 500)
  const placement = cleanText(parsed.value.placement, 10)
  const plan = cleanText(parsed.value.plan, 10)
  if (!advertiser) return fail(400, "advertiser is required", { code: "invalid_advertiser" })
  if (!EMAIL.test(email)) return fail(400, "invalid email", { code: "invalid_email" })
  if (!title) return fail(400, "title is required", { code: "invalid_title" })
  if (!description) return fail(400, "description is required", { code: "invalid_description" })
  if (!isWebUrl(link)) return fail(400, "url must start with http:// or https://", { code: "invalid_url" })
  if (!["web", "app", "both"].includes(placement)) return fail(400, "placement must be web, app or both", { code: "invalid_placement" })
  if (!["basico", "pro", "premium"].includes(plan)) return fail(400, "plan must be basico, pro or premium", { code: "invalid_plan" })
  const id = crypto.randomUUID()
  const now = Date.now()
  await ensurePromotions(env)
  await env.DB.prepare(
    "INSERT INTO promotions (id, advertiser, email, title, description, url, placement, plan, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)",
  )
    .bind(id, advertiser, email, title, description, link, placement, plan, now)
    .run()
  return json({ ok: true, promotion: { id, status: "pending", created_at: now } }, 201)
}

async function adminListPromotions(env: Env, user: User): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  await ensurePromotions(env)
  const rows = await env.DB.prepare(
    "SELECT id, advertiser, email, title, description, url, placement, plan, status, created_at, reviewed_at FROM promotions ORDER BY created_at DESC LIMIT 200",
  ).all<PromotionRow>()
  return json({ promotions: rows.results })
}

async function adminReviewPromotion(env: Env, user: User, id: string, request: Request): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  const parsed = await readJson<{ status?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const status = cleanText(parsed.value.status, 12)
  if (!["approved", "rejected", "pending"].includes(status)) {
    return fail(400, "status must be approved, rejected or pending", { code: "invalid_status" })
  }
  await ensurePromotions(env)
  const result = await env.DB.prepare("UPDATE promotions SET status = ?, reviewed_at = ? WHERE id = ?")
    .bind(status, Date.now(), id)
    .run()
  if (result.meta.changes === 0) return fail(404, "promotion not found")
  return json({ ok: true, id, status })
}

async function route(request: Request, url: URL, env: Env): Promise<Response> {
  const path = url.pathname
  const method = request.method

  if (path === "/health" && method === "GET") return json({ ok: true })
  if (path === "/status" && method === "GET") return json(await statusWithAnnouncement(env))

  if (!maintenanceExempt(path)) {
    const status = await readAppStatus(env)
    if (status.maintenance) {
      return fail(503, status.message || MAINTENANCE_MESSAGE, { code: "maintenance", maintenance: true })
    }
  }

  if (path === "/admin/status" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminStatus(env, user)
  }
  if (path === "/admin/status" && method === "PUT") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminUpdateStatus(env, user, request)
  }
  if (path === "/admin/update" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
    return json(await writeUpdate(env))
  }
  if (path === "/admin/announce" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminSendAnnouncement(env, user, request)
  }

  if (path === "/leaderboard" && method === "GET") return await readLeaderboard(env)
  if (path === "/promotions" && method === "GET") return await listPromotions(env, url)
  if (path === "/promotions" && method === "POST") return await createPromotion(env, request)
  if (path === "/admin/promotions" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminListPromotions(env, user)
  }
  const promotionReviewMatch = /^\/admin\/promotions\/([^/]+)$/.exec(path)
  if (promotionReviewMatch !== null && method === "PUT") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminReviewPromotion(env, user, decodeURIComponent(promotionReviewMatch[1] ?? ""), request)
  }
  if (path === "/bot/levels" && method === "POST") return await handleBotLevels(env, request)
  if (path === "/bot/discord-members" && method === "GET") return await handleBotDiscordMembers(env, request)

  if (path === "/auth/register" && method === "POST") return await register(env, request)
  if (path === "/auth/login" && method === "POST") return await login(env, request)
  if (path === "/auth/providers" && method === "GET") {
    return json({ providers: listProviders(env), turnstileSiteKey: env.TURNSTILE_SITE_KEY ?? null })
  }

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
    const seen = Date.now()
    const renewed = seen + tokenTtlSeconds(env) * 1000
    await env.DB.prepare(
      "UPDATE auth_sessions SET last_seen_at = ?, expires_at = ? WHERE user_id = ? AND COALESCE(session_id, substr(token_hash, 1, 16)) = ?",
    )
      .bind(seen, renewed, user.id, user.session_id ?? "")
      .run()
      .catch(() => {})
    const linked = await env.DB.prepare("SELECT provider, provider_user_id FROM oauth_accounts WHERE user_id = ? ORDER BY provider")
      .bind(user.id)
      .all<{ provider: string; provider_user_id: string }>()
    return json({
      user: {
        id: user.id,
        email: user.email,
        providers: linked.results.map((row) => row.provider),
        discord_id: linked.results.find((row) => row.provider === "discord")?.provider_user_id ?? null,
      },
    })
  }
  if (path === "/auth/sessions" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await listAccountSessions(env, user)
  }
  const sessionRevokeMatch = /^\/auth\/sessions\/([^/]+)$/.exec(path)
  if (sessionRevokeMatch !== null && method === "DELETE") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await revokeAccountSession(env, user, decodeURIComponent(sessionRevokeMatch[1] ?? ""))
  }
  if (path === "/auth/logout-all" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await logoutOtherSessions(env, user, request)
  }
  if (path === "/auth/password" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await changePassword(env, user, request)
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
  if (path === "/sessions" && method === "DELETE") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await clearSessions(env, user)
  }
  if (path === "/usage" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await getUsage(env, user)
  }
  if (path === "/usage" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await reportUsage(env, user, request)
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
  if (messagesMatch !== null && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await enqueueCommand(
      env,
      user,
      decodeURIComponent(messagesMatch[1] ?? ""),
      decodeURIComponent(messagesMatch[2] ?? ""),
      request,
    )
  }

  const commandsMatch = /^\/devices\/([^/]+)\/commands$/.exec(path)
  if (commandsMatch !== null && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await listCommands(env, user, decodeURIComponent(commandsMatch[1] ?? ""))
  }

  const ackMatch = /^\/devices\/([^/]+)\/commands\/([^/]+)\/ack$/.exec(path)
  if (ackMatch !== null && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await acknowledgeCommand(
      env,
      user,
      decodeURIComponent(ackMatch[1] ?? ""),
      decodeURIComponent(ackMatch[2] ?? ""),
      request,
    )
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