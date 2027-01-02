import { corsHeaders, fail, json, readJson, withCors } from "./http"
import { hashPassword, passwordProblem, verifyPassword } from "./password"
import { generateToken, hashToken } from "./token"
import { handleOAuthStart, handleOAuthCallback, handleOAuthConfirm, listProviders, oauthLinkUrl } from "./oauth"
import { computeStreak, todayIn, type Streak } from "./streak"
import { adminCloud, cloudBytesForUser, freeCloudBytes, handleCloudRoute, teamSessionAccess } from "./cloud"
import {
  adminCreateReseller,
  adminDeactivateReseller,
  adminListResellers,
  adminUpdateReseller,
  redeemLicense,
  resellerCreateLicenses,
  resellerCreateUser,
  resellerDeleteOwnedLicense,
  resellerListLicenses,
  resellerListUsers,
  resellerLogin,
  resellerLogout,
  resellerMe,
  resellerUpdateLicense,
  resellerUpdateUser,
} from "./reseller"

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
  readonly OAUTH_GITHUB_CLIENT_ID?: string
  readonly OAUTH_GITHUB_CLIENT_SECRET?: string
  readonly DISCORD_BOT_TOKEN?: string
  readonly DISCORD_GUILD_ID?: string
  readonly DISCORD_VERIFIED_ROLE_ID?: string
  readonly BOT_LEVELS_TOKEN?: string
  /** Optional Cloudflare Turnstile keys. When the secret is set, login and register require a valid token. */
  readonly TURNSTILE_SECRET_KEY?: string
  readonly TURNSTILE_SITE_KEY?: string
  /** Daily seconds allowed with the included models (default 5 hours). */
  readonly FREE_DAILY_SECONDS?: string
  /** Free cloud quota per user in bytes (default 100 MB). */
  readonly FREE_CLOUD_BYTES?: string
  /** Shared cloud quota per team in bytes (default 200 MB). */
  readonly TEAM_CLOUD_BYTES?: string
  /** Maximum members per team, owner included (default 4). */
  readonly TEAM_MAX_MEMBERS?: string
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

const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i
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
  /** True while the global update sent from the admin panel is recent (15 minutes). */
  readonly updating: boolean
}

const UPDATE_ACTIVE_MS = 15 * 60 * 1000

async function readAppStatus(env: Env): Promise<AppStatus> {
  const row = await env.DB.prepare("SELECT maintenance, message, updated_at FROM app_status WHERE id = 1")
    .first<{ maintenance: number; message: string; updated_at: number }>()
  const update = await env.DB.prepare("SELECT updated_at FROM app_status WHERE id = 2")
    .first<{ updated_at: number }>()
  const updateAt = update?.updated_at ?? 0
  const updating = updateAt > 0 && Date.now() - updateAt < UPDATE_ACTIVE_MS
  if (row === null) return { maintenance: false, message: "", updated_at: 0, update_at: updateAt, updating }
  return {
    maintenance: row.maintenance === 1,
    message: row.message ?? "",
    updated_at: row.updated_at,
    update_at: updateAt,
    updating,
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

// Public status messages can be read by anyone. Never publish email addresses that
// an administrator typed into a maintenance or announcement message.
function redactEmails(value: string): string {
  return value.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[correo oculto]")
}

async function publicStatusWithAnnouncement(env: Env): Promise<AppStatus & { announcement: Announcement | null }> {
  const status = await statusWithAnnouncement(env)
  return {
    ...status,
    message: redactEmails(status.message),
    announcement: status.announcement ? { ...status.announcement, message: redactEmails(status.announcement.message) } : null,
  }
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
    path === "/plans" ||
    path === "/downloads" ||
    path === "/cloud" ||
    path.startsWith("/cloud/") ||
    path === "/team" ||
    path.startsWith("/team/") ||
    path.startsWith("/auth/") ||
    path.startsWith("/admin/") ||
    path.startsWith("/bot/") ||
    path.startsWith("/reseller/") ||
    path.startsWith("/licenses/")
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

const PLANS_TABLE = `CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL DEFAULT 0,
  daily_seconds INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
)`

const USER_PLANS_TABLE = `CREATE TABLE IF NOT EXISTS user_plans (
  user_id TEXT PRIMARY KEY,
  plan_id TEXT NOT NULL,
  expires_at INTEGER,
  updated_at INTEGER NOT NULL
)`

const DOWNLOADS_TABLE = `CREATE TABLE IF NOT EXISTS download_events (
  id TEXT PRIMARY KEY,
  day TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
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

function accountText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim().slice(0, max)
  return trimmed.length > 0 ? trimmed : null
}

// Each isolate runs the schema setup once; doing it on every request burns D1
// row writes and makes public endpoints fail when the daily write limit is hit.
const ACCOUNT_TABLES_READY = new WeakMap<object, Promise<void>>()

function ensureAccountTables(env: Env): Promise<void> {
  const cached = ACCOUNT_TABLES_READY.get(env.DB)
  if (cached !== undefined) return cached
  const ready = ensureAccountTablesOnce(env).catch((error) => {
    ACCOUNT_TABLES_READY.delete(env.DB)
    throw error
  })
  ACCOUNT_TABLES_READY.set(env.DB, ready)
  return ready
}

async function ensureAccountTablesOnce(env: Env): Promise<void> {
  try {
    await env.DB.batch([
      env.DB.prepare(USAGE_TABLE),
      env.DB.prepare(PLANS_TABLE),
      env.DB.prepare(USER_PLANS_TABLE),
      env.DB.prepare(DOWNLOADS_TABLE),
    ])
    const now = Date.now()
    await env.DB.batch([
      env.DB.prepare(
        "INSERT OR IGNORE INTO plans (id, name, price_cents, daily_seconds, description, active, created_at, updated_at) VALUES ('basico', 'Básico', 0, ?, '5 horas al día con los modelos incluidos.', 1, ?, ?)",
      ).bind(freeDailySeconds(env), now, now),
      env.DB.prepare(
        "INSERT OR IGNORE INTO plans (id, name, price_cents, daily_seconds, description, active, created_at, updated_at) VALUES ('pro', 'Pro', 999, 0, 'Modelos incluidos sin límite de horas.', 1, ?, ?)",
      ).bind(now, now),
      env.DB.prepare(
        "INSERT OR IGNORE INTO plans (id, name, price_cents, daily_seconds, description, active, created_at, updated_at) VALUES ('premium', 'Premium', 1999, 0, 'Plan antiguo, oculto.', 0, ?, ?)",
      ).bind(now, now),
    ])
    // Migración idempotente: Pro pasa a ilimitado y Premium deja de ofrecerse.
    const proDescription = "Modelos incluidos sin límite de horas."
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE plans SET daily_seconds = 0, description = ?, active = 1, updated_at = ? WHERE id = 'pro' AND (daily_seconds <> 0 OR description <> ? OR active <> 1)",
      ).bind(proDescription, now, proDescription),
      env.DB.prepare("UPDATE user_plans SET plan_id = 'pro', updated_at = ? WHERE plan_id = 'premium'").bind(now),
      env.DB.prepare("UPDATE plans SET active = 0, updated_at = ? WHERE id = 'premium' AND active <> 0").bind(now),
    ])
  } catch (error) {
    // D1 can refuse writes (for example, the free tier daily row-write limit).
    // Existing tables still serve read requests, so only fail when they are missing.
    const existing = await env.DB.prepare("SELECT COUNT(*) AS n FROM plans").first().catch(() => null)
    if (existing === null) throw error
  }
}

interface AccountPlan {
  readonly id: string
  readonly name: string
  readonly daily_seconds: number
  readonly expires_at: number | null
}

async function planForUser(env: Env, user: User): Promise<AccountPlan> {
  // El dueño y los administradores nunca quedan limitados por el plan.
  if (isAdmin(user, env)) return { id: "admin", name: "Administrador", daily_seconds: 0, expires_at: null }
  await ensureAccountTables(env)
  const row = await env.DB.prepare(
    `SELECT p.id AS id, p.name AS name, p.daily_seconds AS daily_seconds, up.expires_at AS expires_at
     FROM user_plans up JOIN plans p ON p.id = up.plan_id
     WHERE up.user_id = ?`,
  )
    .bind(user.id)
    .first<{ id: string; name: string; daily_seconds: number; expires_at: number | null }>()
  const now = Date.now()
  if (row && row.name && row.id !== "" && (row.expires_at === null || row.expires_at > now)) {
    return { id: row.id, name: row.name, daily_seconds: Number(row.daily_seconds), expires_at: row.expires_at ?? null }
  }
  const fallback = await env.DB.prepare("SELECT id, name, daily_seconds FROM plans WHERE id = 'basico'")
    .bind()
    .first<{ id: string; name: string; daily_seconds: number }>()
  return {
    id: fallback?.id ?? "basico",
    name: fallback?.name ?? "Básico",
    daily_seconds: fallback ? Number(fallback.daily_seconds) : freeDailySeconds(env),
    expires_at: null,
  }
}

async function usageSnapshot(env: Env, user: User): Promise<Record<string, unknown>> {
  await ensureAccountTables(env)
  const now = Date.now()
  const day = utcDay(now)
  const row = await env.DB.prepare("SELECT seconds FROM daily_usage WHERE user_id = ? AND day = ?")
    .bind(user.id, day)
    .first<{ seconds: number }>()
  const plan = await planForUser(env, user)
  const unlimited = plan.daily_seconds <= 0
  const rawUsed = Math.max(0, Number(row?.seconds ?? 0))
  const limit = plan.daily_seconds > 0 ? plan.daily_seconds : 0
  const used = unlimited ? rawUsed : Math.min(limit, rawUsed)
  return {
    day,
    plan,
    unlimited,
    limit_seconds: unlimited ? null : limit,
    used_seconds: used,
    remaining_seconds: unlimited ? null : Math.max(0, limit - used),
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
  const parsed = await readJson<{ email?: unknown; username?: unknown; identifier?: unknown; password?: unknown; turnstileToken?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const rawIdentifier = parsed.value.identifier ?? parsed.value.username ?? parsed.value.email
  const password = parsed.value.password
  if (typeof rawIdentifier !== "string" || typeof password !== "string") {
    return fail(400, "email or username and password are required")
  }
  if (!(await captchaOk(env, request, parsed.value.turnstileToken))) return fail(400, "captcha required", { code: "captcha_required" })

  const normalized = rawIdentifier.trim().toLowerCase()
  if (normalized.length === 0 || normalized.length > 320 || /\s/.test(normalized)) {
    return fail(400, "invalid email or username", { code: "invalid_email" })
  }
  const byEmail = normalized.includes("@")
  if (byEmail && !EMAIL.test(normalized)) return fail(400, "invalid email", { code: "invalid_email" })
  const ipLimit = await rateLimit(env, `login:ip:${clientIp(request)}`, 30, 15 * 60 * 1000)
  if (ipLimit.limited) return tooManyAttempts(ipLimit.retryAfter)
  const emailKey = `login:user:${normalized}`
  const emailLimit = await rateLimit(env, emailKey, 8, 15 * 60 * 1000)
  if (emailLimit.limited) return tooManyAttempts(emailLimit.retryAfter)

  // Se puede entrar con el correo completo o con el usuario (la parte antes de la @).
  const user = byEmail
    ? await env.DB.prepare("SELECT id, email, password_hash FROM users WHERE lower(email) = ?")
        .bind(normalized)
        .first<{ id: string; email: string; password_hash: string }>()
    : await env.DB.prepare("SELECT id, email, password_hash FROM users WHERE lower(substr(email, 1, instr(email, '@') - 1)) = ?")
        .bind(normalized)
        .first<{ id: string; email: string; password_hash: string }>()
  if (user === null || !(await verifyPassword(password, user.password_hash))) {
    return fail(401, "invalid email or username or password", { code: "invalid_credentials" })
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
  if (ownership === null && !(await teamSessionAccess(env, user.id, deviceId, sessionId)))
    return fail(404, "session not found")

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

  // Free, limited cloud: stop accepting sync once the quota is used up.
  if (sessions.length > 0 || messages.length > 0) {
    const used = await cloudBytesForUser(env, user.id)
    const limit = freeCloudBytes(env)
    if (used >= limit) return fail(413, "la nube gratuita está llena", { code: "cloud_full", used_bytes: used, limit_bytes: limit })
  }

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
  if (ownership === null && !(await teamSessionAccess(env, user.id, deviceId, sessionId)))
    return fail(404, "session not found")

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
     WHERE c.device_id = ? AND c.status = 'pending'
     ORDER BY c.created_at ASC
     LIMIT 20`,
  )
    .bind(deviceId)
    .all<CommandRow>()
  return json({ commands: result.results })
}

async function acknowledgeCommand(env: Env, user: User, deviceId: string, commandId: string, request: Request): Promise<Response> {
  const parsed = await readJson<{ status?: unknown; error?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const status = parsed.value.status === "failed" ? "failed" : "delivered"
  const error = status === "failed" ? (optionalString(parsed.value.error)?.slice(0, 500) ?? "delivery failed") : null
  await env.DB.prepare(
    "UPDATE session_commands SET status = ?, error = ?, delivered_at = ? WHERE id = ? AND device_id = ? AND status = 'pending'",
  )
    .bind(status, error, Date.now(), commandId, deviceId)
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

const PROMOTIONS_READY = new WeakMap<object, Promise<void>>()

function ensurePromotions(env: Env): Promise<void> {
  const cached = PROMOTIONS_READY.get(env.DB)
  if (cached !== undefined) return cached
  const ready = (async () => {
    try {
      await env.DB.prepare(PROMOTIONS_TABLE).run()
      await env.DB.prepare("CREATE INDEX IF NOT EXISTS promotions_status ON promotions(status, created_at DESC)").run()
    } catch (error) {
      const existing = await env.DB.prepare("SELECT COUNT(*) AS n FROM promotions").first().catch(() => null)
      if (existing === null) throw error
    }
  })().catch((error) => {
    PROMOTIONS_READY.delete(env.DB)
    throw error
  })
  PROMOTIONS_READY.set(env.DB, ready)
  return ready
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

async function adminListAnnouncements(env: Env, user: User): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  try {
    const rows = await env.DB.prepare("SELECT id, message, created_at FROM announcements ORDER BY id DESC LIMIT 50").all<Announcement>()
    return json({ announcements: rows.results })
  } catch {
    return json({ announcements: [] })
  }
}

async function adminDeleteAnnouncement(env: Env, user: User, id: string): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  const numericId = Number(id)
  if (!Number.isInteger(numericId) || numericId <= 0) return fail(400, "invalid announcement id", { code: "invalid_id" })
  const result = await env.DB.prepare("DELETE FROM announcements WHERE id = ?").bind(numericId).run()
  if (result.meta.changes === 0) return fail(404, "announcement not found", { code: "not_found" })
  return json({ ok: true, id: numericId })
}

async function adminLogoutAccount(env: Env, user: User, userId: string): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  const target = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(userId).first()
  if (target === null) return fail(404, "user not found", { code: "user_not_found" })
  const result = await env.DB.prepare("DELETE FROM auth_sessions WHERE user_id = ?").bind(userId).run()
  return json({ ok: true, user_id: userId, revoked: result.meta.changes ?? 0 })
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

// ---------- Planes, cuentas premium y contadores (solo administradores) ----------

interface PlanRow {
  readonly id: string
  readonly name: string
  readonly price_cents: number
  readonly daily_seconds: number
  readonly description: string
  readonly active: number
  readonly created_at: number
  readonly updated_at: number
}

const DEFAULT_PUBLIC_PLANS: PlanRow[] = [
  {
    id: "basico",
    name: "Básico",
    price_cents: 0,
    daily_seconds: 5 * 60 * 60,
    description: "5 horas al día con los modelos incluidos. Trae tu propio proveedor sin límite.",
    active: 1,
    created_at: 0,
    updated_at: 0,
  },
  {
    id: "pro",
    name: "Pro",
    price_cents: 999,
    daily_seconds: 0,
    description: "Modelos incluidos sin límite de horas.",
    active: 1,
    created_at: 0,
    updated_at: 0,
  },
]

async function listPublicPlans(env: Env): Promise<Response> {
  try {
    await ensureAccountTables(env)
    const rows = await env.DB.prepare("SELECT * FROM plans WHERE active = 1 ORDER BY price_cents ASC, created_at ASC")
      .all<PlanRow>()
    if (rows.results.length > 0) return json({ plans: rows.results })
  } catch {
    // Public pricing must stay readable even when D1 refuses writes.
  }
  return json({ plans: DEFAULT_PUBLIC_PLANS })
}

async function adminListPlans(env: Env, user: User): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  await ensureAccountTables(env)
  const rows = await env.DB.prepare("SELECT * FROM plans ORDER BY price_cents ASC, created_at ASC").all<PlanRow>()
  return json({ plans: rows.results })
}

async function adminSavePlan(env: Env, user: User, planId: string | null, request: Request): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  await ensureAccountTables(env)
  const parsed = await readJson<{
    id?: unknown
    name?: unknown
    price_cents?: unknown
    daily_seconds?: unknown
    description?: unknown
    active?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response
  const now = Date.now()
  const existing = planId
    ? await env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(planId).first<PlanRow>()
    : null
  if (planId && existing === null) return fail(404, "plan not found", { code: "plan_not_found" })
  const name = parsed.value.name === undefined ? existing?.name : accountText(parsed.value.name, 60)
  if (!name) return fail(400, "plan name is required", { code: "invalid_name" })
  const priceRaw = parsed.value.price_cents === undefined ? (existing?.price_cents ?? 0) : Number(parsed.value.price_cents)
  const price = Number.isFinite(priceRaw) ? Math.max(0, Math.min(10_000_000, Math.floor(priceRaw))) : 0
  const dailyRaw = parsed.value.daily_seconds === undefined ? (existing?.daily_seconds ?? 0) : Number(parsed.value.daily_seconds)
  if (!Number.isFinite(dailyRaw) || dailyRaw < 0) return fail(400, "daily_seconds must be 0 or more", { code: "invalid_daily_seconds" })
  const daily = Math.min(7 * 24 * 60 * 60, Math.floor(dailyRaw))
  const description =
    parsed.value.description === undefined ? (existing?.description ?? "") : (accountText(parsed.value.description, 300) ?? "")
  const active = parsed.value.active === undefined ? (existing?.active ?? 1) : parsed.value.active ? 1 : 0
  let savedId: string
  if (planId) {
    await env.DB.prepare(
      "UPDATE plans SET name = ?, price_cents = ?, daily_seconds = ?, description = ?, active = ?, updated_at = ? WHERE id = ?",
    )
      .bind(name, price, daily, description, active, now, planId)
      .run()
    savedId = planId
  } else {
    const slug = accountText(parsed.value.id, 40)?.toLowerCase().replace(/[^a-z0-9_-]/g, "") ?? ""
    const id = slug.length >= 2 ? slug : `plan_${crypto.randomUUID().slice(0, 8)}`
    const clash = await env.DB.prepare("SELECT id FROM plans WHERE id = ?").bind(id).first()
    if (clash !== null) return fail(409, "plan id already exists", { code: "plan_taken" })
    await env.DB.prepare(
      "INSERT INTO plans (id, name, price_cents, daily_seconds, description, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(id, name, price, daily, description, active, now, now)
      .run()
    savedId = id
  }
  const saved = await env.DB.prepare("SELECT * FROM plans WHERE id = ?").bind(savedId).first<PlanRow>()
  return json({ plan: saved }, planId ? 200 : 201)
}

async function adminDeletePlan(env: Env, user: User, planId: string): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  if (planId === "basico") return fail(400, "the basic plan cannot be deleted", { code: "protected_plan" })
  await ensureAccountTables(env)
  const existing = await env.DB.prepare("SELECT id FROM plans WHERE id = ?").bind(planId).first()
  if (existing === null) return fail(404, "plan not found", { code: "plan_not_found" })
  await env.DB.batch([
    env.DB.prepare("DELETE FROM user_plans WHERE plan_id = ?").bind(planId),
    env.DB.prepare("DELETE FROM plans WHERE id = ?").bind(planId),
  ])
  return json({ ok: true })
}

interface AccountRow {
  readonly id: string
  readonly email: string
  readonly created_at: number
  readonly plan_id: string | null
  readonly plan_name: string | null
  readonly daily_seconds: number | null
  readonly expires_at: number | null
}

async function adminListAccounts(env: Env, user: User, url: URL): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  await ensureAccountTables(env)
  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, 120)
  const base = `SELECT users.id AS id, users.email AS email, users.created_at AS created_at,
      up.plan_id AS plan_id, p.name AS plan_name, p.daily_seconds AS daily_seconds, up.expires_at AS expires_at
    FROM users
    LEFT JOIN user_plans up ON up.user_id = users.id
    LEFT JOIN plans p ON p.id = up.plan_id`
  const rows = query
    ? await env.DB.prepare(`${base} WHERE lower(users.email) LIKE ? ORDER BY users.created_at DESC LIMIT 500`)
        .bind(`%${query}%`)
        .all<AccountRow>()
    : await env.DB.prepare(`${base} ORDER BY users.created_at DESC LIMIT 500`).all<AccountRow>()
  const now = Date.now()
  const admins = (env.ADMIN_EMAILS ?? "").split(",").map((item) => item.trim().toLowerCase())
  const accounts = rows.results.map((row) => {
    const expired = row.expires_at !== null && row.expires_at <= now
    return {
      id: row.id,
      email: row.email,
      created_at: row.created_at,
      plan_id: row.plan_id ?? "basico",
      plan_name: row.plan_name ?? "Básico",
      daily_seconds: row.daily_seconds ?? freeDailySeconds(env),
      expires_at: row.expires_at,
      plan_expired: expired,
      is_admin: admins.includes(row.email.trim().toLowerCase()),
    }
  })
  return json({ accounts })
}

async function adminSetAccountPlan(env: Env, user: User, userId: string, request: Request): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  await ensureAccountTables(env)
  const target = await env.DB.prepare("SELECT id, email FROM users WHERE id = ?").bind(userId).first<{ id: string; email: string }>()
  if (target === null) return fail(404, "user not found", { code: "user_not_found" })
  const parsed = await readJson<{ plan_id?: unknown; expires_at?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const planId = parsed.value.plan_id === null || parsed.value.plan_id === "" ? null : accountText(parsed.value.plan_id, 40)
  if (planId === null) {
    await env.DB.prepare("DELETE FROM user_plans WHERE user_id = ?").bind(userId).run()
    return json({ ok: true, plan_id: "basico" })
  }
  const plan = await env.DB.prepare("SELECT id, name, active FROM plans WHERE id = ?")
    .bind(planId)
    .first<{ id: string; name: string; active: number }>()
  if (plan === null) return fail(404, "plan not found", { code: "plan_not_found" })
  if (!plan.active) return fail(400, "plan is not active", { code: "plan_inactive" })
  let expiresAt: number | null = null
  const rawExpires = parsed.value.expires_at
  if (typeof rawExpires === "number" && Number.isFinite(rawExpires)) expiresAt = Math.floor(rawExpires)
  else if (typeof rawExpires === "string" && rawExpires.trim() !== "") {
    const asNumber = Number(rawExpires)
    const parsedTime = Number.isFinite(asNumber) ? asNumber : Date.parse(rawExpires)
    if (!Number.isFinite(parsedTime)) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })
    expiresAt = Math.floor(parsedTime)
  }
  await env.DB.prepare(
    "INSERT INTO user_plans (user_id, plan_id, expires_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id, expires_at = excluded.expires_at, updated_at = excluded.updated_at",
  )
    .bind(userId, planId, expiresAt, Date.now())
    .run()
  return json({ ok: true, user_id: userId, plan_id: planId, expires_at: expiresAt })
}

async function adminStats(env: Env, user: User): Promise<Response> {
  if (!isAdmin(user, env)) return fail(403, "admin access required", { code: "not_admin" })
  await ensureAccountTables(env)
  await ensurePromotions(env)
  const now = Date.now()
  const day = utcDay(now)
  const start = Date.parse(`${day}T00:00:00Z`)
  const since = utcDay(now - 13 * 24 * 60 * 60 * 1000)
  const sinceMs = Date.parse(`${since}T00:00:00Z`)
  const [
    usersTotal,
    usersToday,
    activeToday,
    downloadsTotal,
    downloadsToday,
    series,
    usageToday,
    premium,
    usageSeries,
    usersSeries,
    promotionRows,
    announcementsTotal,
    activeSessions,
    devicesTotal,
  ] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE created_at >= ?").bind(start).first<{ n: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM (SELECT user_id FROM devices WHERE last_seen_at >= ? UNION SELECT user_id FROM daily_usage WHERE updated_at >= ?)",
    )
      .bind(start, start)
      .first<{ n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM download_events").first<{ n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM download_events WHERE day = ?").bind(day).first<{ n: number }>(),
    env.DB.prepare("SELECT day, COUNT(*) AS count FROM download_events WHERE day >= ? GROUP BY day ORDER BY day")
      .bind(since)
      .all<{ day: string; count: number }>(),
    env.DB.prepare("SELECT COALESCE(SUM(seconds), 0) AS n FROM daily_usage WHERE day = ?")
      .bind(day)
      .first<{ n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM user_plans WHERE expires_at IS NULL OR expires_at > ?")
      .bind(now)
      .first<{ n: number }>(),
    env.DB.prepare("SELECT day, COALESCE(SUM(seconds), 0) AS seconds FROM daily_usage WHERE day >= ? GROUP BY day ORDER BY day")
      .bind(since)
      .all<{ day: string; seconds: number }>(),
    env.DB.prepare(
      "SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day, COUNT(*) AS count FROM users WHERE created_at >= ? GROUP BY day ORDER BY day",
    )
      .bind(sinceMs)
      .all<{ day: string; count: number }>(),
    env.DB.prepare("SELECT status, COUNT(*) AS n FROM promotions GROUP BY status")
      .all<{ status: string; n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM announcements").first<{ n: number }>().catch(() => null),
    env.DB.prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE expires_at > ?").bind(now).first<{ n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM devices").first<{ n: number }>(),
  ])
  const promotions = { pending: 0, approved: 0, rejected: 0, total: 0 }
  for (const row of promotionRows.results) {
    const count = Number(row.n ?? 0)
    promotions.total += count
    if (row.status === "pending") promotions.pending = count
    else if (row.status === "approved") promotions.approved = count
    else if (row.status === "rejected") promotions.rejected = count
  }
  return json({
    generated_at: now,
    users: {
      total: Number(usersTotal?.n ?? 0),
      today: Number(usersToday?.n ?? 0),
      series: usersSeries.results.map((row) => ({ day: row.day, count: Number(row.count) })),
    },
    active_today: Number(activeToday?.n ?? 0),
    usage_seconds_today: Number(usageToday?.n ?? 0),
    usage: {
      today_seconds: Number(usageToday?.n ?? 0),
      series: usageSeries.results.map((row) => ({ day: row.day, seconds: Number(row.seconds) })),
    },
    premium_accounts: Number(premium?.n ?? 0),
    promotions,
    announcements_total: Number(announcementsTotal?.n ?? 0),
    active_sessions: Number(activeSessions?.n ?? 0),
    devices_total: Number(devicesTotal?.n ?? 0),
    downloads: {
      total: Number(downloadsTotal?.n ?? 0),
      today: Number(downloadsToday?.n ?? 0),
      series: series.results.map((row) => ({ day: row.day, count: Number(row.count) })),
    },
  })
}

async function recordDownload(env: Env, request: Request): Promise<Response> {
  const limit = await rateLimit(env, `download:ip:${clientIp(request)}`, 60, 60 * 60 * 1000)
  if (limit.limited) return tooManyAttempts(limit.retryAfter)
  await ensureAccountTables(env)
  const parsed = await readJson<{ source?: unknown }>(request)
  const source = parsed.ok ? (accountText(parsed.value.source, 40) ?? "web") : "web"
  await env.DB.prepare("INSERT INTO download_events (id, day, source, created_at) VALUES (?, ?, ?, ?)")
    .bind(crypto.randomUUID(), utcDay(Date.now()), source, Date.now())
    .run()
  return json({ ok: true })
}

async function route(request: Request, url: URL, env: Env): Promise<Response> {
  const path = url.pathname
  const method = request.method

  if (path === "/health" && method === "GET") return json({ ok: true })
  if (path === "/status" && method === "GET") return json(await publicStatusWithAnnouncement(env))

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

  if (path === "/plans" && method === "GET") return await listPublicPlans(env)
  if (path === "/downloads" && method === "POST") return await recordDownload(env, request)

  if (path === "/admin/stats" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminStats(env, user)
  }
  if (path === "/admin/cloud" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminCloud(env, user)
  }
  if (path === "/admin/announcements" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminListAnnouncements(env, user)
  }
  const adminAnnouncementMatch = /^\/admin\/announcements\/([^/]+)$/.exec(path)
  if (adminAnnouncementMatch !== null && method === "DELETE") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminDeleteAnnouncement(env, user, decodeURIComponent(adminAnnouncementMatch[1] ?? ""))
  }
  const adminAccountLogoutMatch = /^\/admin\/accounts\/([^/]+)\/logout$/.exec(path)
  if (adminAccountLogoutMatch !== null && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminLogoutAccount(env, user, decodeURIComponent(adminAccountLogoutMatch[1] ?? ""))
  }
  if (path === "/admin/plans" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminListPlans(env, user)
  }
  if (path === "/admin/plans" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminSavePlan(env, user, null, request)
  }
  const adminPlanMatch = /^\/admin\/plans\/([^/]+)$/.exec(path)
  if (adminPlanMatch !== null && (method === "PATCH" || method === "DELETE")) {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    const planId = decodeURIComponent(adminPlanMatch[1] ?? "")
    if (method === "PATCH") return await adminSavePlan(env, user, planId, request)
    return await adminDeletePlan(env, user, planId)
  }
  if (path === "/admin/accounts" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminListAccounts(env, user, url)
  }
  const adminAccountMatch = /^\/admin\/accounts\/([^/]+)$/.exec(path)
  if (adminAccountMatch !== null && method === "PUT") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminSetAccountPlan(env, user, decodeURIComponent(adminAccountMatch[1] ?? ""), request)
  }

  if (path === "/admin/resellers" && method === "GET") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminListResellers(env, isAdmin(user, env))
  }
  if (path === "/admin/resellers" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    return await adminCreateReseller(env, isAdmin(user, env), user.id, request)
  }
  const adminResellerMatch = /^\/admin\/resellers\/([^/]+)$/.exec(path)
  if (adminResellerMatch !== null && (method === "PATCH" || method === "DELETE")) {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    const resellerId = decodeURIComponent(adminResellerMatch[1] ?? "")
    if (method === "PATCH") return await adminUpdateReseller(env, isAdmin(user, env), resellerId, request)
    return await adminDeactivateReseller(env, isAdmin(user, env), resellerId)
  }

  if (path === "/reseller/login" && method === "POST") return await resellerLogin(env, request)
  if (path === "/reseller/logout" && method === "POST") return await resellerLogout(env, request)
  if (path === "/reseller/me" && method === "GET") return await resellerMe(env, request)
  if (path === "/reseller/licenses" && method === "GET") return await resellerListLicenses(env, request)
  if (path === "/reseller/licenses" && method === "POST") {
    await ensureAccountTables(env)
    return await resellerCreateLicenses(env, request)
  }
  const resellerLicenseMatch = /^\/reseller\/licenses\/([^/]+)$/.exec(path)
  if (resellerLicenseMatch !== null && method === "PATCH") {
    return await resellerUpdateLicense(env, decodeURIComponent(resellerLicenseMatch[1] ?? ""), request)
  }
  if (resellerLicenseMatch !== null && method === "DELETE") {
    return await resellerDeleteOwnedLicense(env, request, decodeURIComponent(resellerLicenseMatch[1] ?? ""))
  }
  if (path === "/reseller/users" && method === "GET") return await resellerListUsers(env, request)
  if (path === "/reseller/users" && method === "POST") {
    await ensureAccountTables(env)
    return await resellerCreateUser(env, request)
  }
  const resellerUserMatch = /^\/reseller\/users\/([^/]+)$/.exec(path)
  if (resellerUserMatch !== null && method === "PATCH") {
    await ensureAccountTables(env)
    return await resellerUpdateUser(env, request, decodeURIComponent(resellerUserMatch[1] ?? ""))
  }
  if (path === "/licenses/redeem" && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    await ensureAccountTables(env)
    return await redeemLicense(env, user, request)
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

  const oauthLinkMatch = /^\/auth\/link\/([^/]+)$/.exec(path)
  if (oauthLinkMatch && method === "POST") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    const url = await oauthLinkUrl(request, env, oauthLinkMatch[1]!, user.id)
    if (url === null) return fail(404, "unknown or disabled provider", { code: "disabled_provider" })
    return json({ url })
  }

  const oauthUnlinkMatch = /^\/auth\/providers\/([^/]+)$/.exec(path)
  if (oauthUnlinkMatch && method === "DELETE") {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    const providerId = decodeURIComponent(oauthUnlinkMatch[1] ?? "")
    await env.DB.prepare("DELETE FROM oauth_accounts WHERE user_id = ? AND provider = ?").bind(user.id, providerId).run()
    return json({ ok: true })
  }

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
        plan: await planForUser(env, user),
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

  if (path === "/cloud" || path.startsWith("/cloud/") || path === "/team" || path.startsWith("/team/")) {
    const user = await sessionUser(env, request)
    if (user === null) return fail(401, "unauthorized")
    const handled = await handleCloudRoute(env, user, path, method, request)
    if (handled !== null) return handled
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