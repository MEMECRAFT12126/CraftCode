import { fail, json, readJson } from "./http"
import { hashPassword, passwordProblem, verifyPassword } from "./password"
import { generateToken, hashToken } from "./token"

// El panel de equipo se apoya en las mismas tablas users/user_plans que usa la app.
// Este módulo mantiene su propio acceso (reseller_sessions) para que un reseller no
// pueda iniciar sesión como usuario normal ni viceversa.
export interface ResellerEnv {
  readonly DB: D1Database
}

interface UserRef {
  readonly id: string
  readonly email: string
}

interface ResellerRow {
  readonly id: string
  readonly name: string
  readonly username: string
  readonly email: string
  readonly password_hash: string
  readonly active: number
  readonly created_by: string | null
  readonly created_at: number
  readonly updated_at: number
  readonly last_login_at: number | null
}

interface ResellerWithCounts extends ResellerRow {
  readonly licenses_count: number
  readonly users_count: number
}

interface LicenseRow {
  readonly id: string
  readonly reseller_id: string
  readonly code: string
  readonly plan_id: string
  readonly plan_name: string | null
  readonly status: string
  readonly max_uses: number
  readonly uses: number
  readonly duration_days: number
  readonly expires_at: number | null
  readonly note: string | null
  readonly redeemed_by: string | null
  readonly redeemed_at: number | null
  readonly created_at: number
  readonly updated_at: number
}

const EMAIL = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i
const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/i
const LICENSE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
const RESELLER_TTL_SECONDS = 30 * 24 * 60 * 60

const RESELLER_TABLES = [
  `CREATE TABLE IF NOT EXISTS resellers (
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
  )`,
  `CREATE TABLE IF NOT EXISTS reseller_sessions (
    token_hash TEXT PRIMARY KEY,
    reseller_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    user_agent TEXT,
    ip TEXT
  )`,
  "CREATE INDEX IF NOT EXISTS reseller_sessions_reseller ON reseller_sessions(reseller_id)",
  "CREATE INDEX IF NOT EXISTS reseller_sessions_expiry ON reseller_sessions(expires_at)",
  `CREATE TABLE IF NOT EXISTS licenses (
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
  )`,
  "CREATE INDEX IF NOT EXISTS licenses_reseller ON licenses(reseller_id)",
  "CREATE INDEX IF NOT EXISTS licenses_code ON licenses(code)",
  `CREATE TABLE IF NOT EXISTS reseller_users (
    reseller_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (reseller_id, user_id)
  )`,
  "CREATE INDEX IF NOT EXISTS reseller_users_user ON reseller_users(user_id)",
]

const RESELLER_TABLES_READY = new WeakMap<object, Promise<void>>()

function ensureResellerTables(env: ResellerEnv): Promise<void> {
  const cached = RESELLER_TABLES_READY.get(env.DB)
  if (cached !== undefined) return cached
  const ready = env.DB.batch(RESELLER_TABLES.map((statement) => env.DB.prepare(statement)))
    .then(() => undefined)
    .catch(async (error) => {
      RESELLER_TABLES_READY.delete(env.DB)
      const existing = await env.DB.prepare("SELECT COUNT(*) AS n FROM resellers").first().catch(() => null)
      if (existing === null) throw error
    })
  RESELLER_TABLES_READY.set(env.DB, ready)
  return ready
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const cleaned = value.trim().slice(0, max)
  return cleaned.length > 0 ? cleaned : null
}

function emailOf(value: unknown): string | null {
  const raw = text(value, 320)
  if (raw === null) return null
  const normalized = raw.toLowerCase()
  return EMAIL.test(normalized) ? normalized : null
}

function parseInteger(value: unknown, min: number, max: number): number | null {
  if (value === undefined || value === null || value === "") return null
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN
  if (!Number.isFinite(parsed)) return null
  const rounded = Math.floor(parsed)
  if (rounded < min || rounded > max) return null
  return rounded
}

function parseOptionalTime(value: unknown): { ok: true; value: number | null } | { ok: false } {
  if (value === null || value === undefined || value === "") return { ok: true, value: null }
  if (typeof value === "number" && Number.isFinite(value)) return { ok: true, value: Math.floor(value) }
  if (typeof value === "string") {
    const trimmed = value.trim()
    if (trimmed.length === 0) return { ok: true, value: null }
    const numeric = Number(trimmed)
    if (Number.isFinite(numeric)) return { ok: true, value: Math.floor(numeric) }
    const parsed = Date.parse(trimmed)
    if (Number.isFinite(parsed)) return { ok: true, value: parsed }
  }
  return { ok: false }
}

function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization")
  if (header === null) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1]?.trim() || null
}

async function rateLimit(env: ResellerEnv, key: string, limit: number, windowMs: number): Promise<{ limited: boolean; retryAfter: number }> {
  const now = Date.now()
  const row = await env.DB.prepare("SELECT attempts, window_start, blocked_until FROM auth_rate_limits WHERE key = ?")
    .bind(key)
    .first<{ attempts: number; window_start: number; blocked_until: number }>()
    .catch(() => null)
  if (row && row.blocked_until > now) {
    return { limited: true, retryAfter: Math.ceil((row.blocked_until - now) / 1000) }
  }
  if (!row || now - row.window_start > windowMs) {
    await env.DB.prepare(
      "INSERT INTO auth_rate_limits (key, attempts, window_start, blocked_until) VALUES (?, 1, ?, 0) ON CONFLICT(key) DO UPDATE SET attempts = 1, window_start = excluded.window_start, blocked_until = 0",
    )
      .bind(key, now)
      .run()
      .catch(() => undefined)
    return { limited: false, retryAfter: 0 }
  }
  const attempts = row.attempts + 1
  const blockedUntil = attempts >= limit ? now + windowMs : 0
  await env.DB.prepare("UPDATE auth_rate_limits SET attempts = ?, blocked_until = ? WHERE key = ?")
    .bind(attempts, blockedUntil, key)
    .run()
    .catch(() => undefined)
  return blockedUntil > 0 ? { limited: true, retryAfter: Math.ceil((blockedUntil - now) / 1000) } : { limited: false, retryAfter: 0 }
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
    return fail(400, "password must include a letter and a number", { code: "password_weak" })
  }
  return fail(400, "password is required", { code: "password_required" })
}

function resellerJson(row: ResellerRow) {
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    email: row.email,
    active: row.active === 1,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_login_at: row.last_login_at,
  }
}

function adminResellerJson(row: ResellerWithCounts) {
  return {
    ...resellerJson(row),
    licenses_count: Number(row.licenses_count ?? 0),
    users_count: Number(row.users_count ?? 0),
  }
}

function licenseJson(row: LicenseRow) {
  return {
    id: row.id,
    code: row.code,
    plan_id: row.plan_id,
    plan_name: row.plan_name ?? row.plan_id,
    status: row.status,
    max_uses: Number(row.max_uses),
    uses: Number(row.uses),
    duration_days: Number(row.duration_days),
    expires_at: row.expires_at,
    note: row.note,
    redeemed_by: row.redeemed_by,
    redeemed_at: row.redeemed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  }
}

function randomLicenseCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  let out = ""
  for (let index = 0; index < bytes.length; index++) {
    if (index > 0 && index % 4 === 0) out += "-"
    out += LICENSE_ALPHABET[(bytes[index] ?? 0) % LICENSE_ALPHABET.length]
  }
  return `CC-${out}`
}

function normalizeLicenseCode(value: unknown): string | null {
  const raw = text(value, 64)
  if (raw === null) return null
  return raw.toUpperCase().replace(/\s+/g, "")
}

async function findReseller(env: ResellerEnv, id: string): Promise<ResellerWithCounts | null> {
  return await env.DB.prepare(
    `SELECT r.*,
      (SELECT COUNT(*) FROM licenses l WHERE l.reseller_id = r.id) AS licenses_count,
      (SELECT COUNT(*) FROM reseller_users u WHERE u.reseller_id = r.id) AS users_count
     FROM resellers r WHERE r.id = ?`,
  )
    .bind(id)
    .first<ResellerWithCounts>()
}

async function resellerFromRequest(env: ResellerEnv, request: Request): Promise<{ reseller: ResellerRow; tokenHash: string } | null> {
  const token = bearerToken(request)
  if (token === null) return null
  const tokenHash = await hashToken(token)
  const row = await env.DB.prepare(
    `SELECT r.* FROM reseller_sessions s
     JOIN resellers r ON r.id = s.reseller_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND r.active = 1`,
  )
    .bind(tokenHash, Date.now())
    .first<ResellerRow>()
  if (row === null) return null
  return { reseller: row, tokenHash }
}

// ---------- Administración (desde /admin, pestaña Equipo) ----------

export async function adminListResellers(env: ResellerEnv, admin: boolean): Promise<Response> {
  if (!admin) return fail(403, "admin access required", { code: "not_admin" })
  await ensureResellerTables(env)
  const rows = await env.DB.prepare(
    `SELECT r.*,
      (SELECT COUNT(*) FROM licenses l WHERE l.reseller_id = r.id) AS licenses_count,
      (SELECT COUNT(*) FROM reseller_users u WHERE u.reseller_id = r.id) AS users_count
     FROM resellers r ORDER BY r.created_at DESC LIMIT 500`,
  ).all<ResellerWithCounts>()
  return json({ resellers: rows.results.map(adminResellerJson) })
}

export async function adminCreateReseller(env: ResellerEnv, admin: boolean, adminId: string, request: Request): Promise<Response> {
  if (!admin) return fail(403, "admin access required", { code: "not_admin" })
  await ensureResellerTables(env)
  const parsed = await readJson<{ name?: unknown; username?: unknown; email?: unknown; password?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const name = text(parsed.value.name, 80)
  if (name === null) return fail(400, "name is required", { code: "invalid_name" })
  const username = text(parsed.value.username, 32)?.toLowerCase() ?? ""
  if (!USERNAME.test(username)) {
    return fail(400, "username must be 3-32 characters with letters, numbers, dots, dashes or underscores", {
      code: "invalid_username",
    })
  }
  const email = emailOf(parsed.value.email)
  if (email === null) return fail(400, "invalid email", { code: "invalid_email" })
  const password = typeof parsed.value.password === "string" ? parsed.value.password : ""
  const problem = passwordProblem(password)
  if (problem !== null) return passwordFail(problem)
  const id = crypto.randomUUID()
  const now = Date.now()
  const passwordHash = await hashPassword(password)
  try {
    await env.DB.prepare(
      "INSERT INTO resellers (id, name, username, email, password_hash, active, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)",
    )
      .bind(id, name, username, email, passwordHash, adminId, now, now)
      .run()
  } catch {
    return fail(409, "username or email already exists", { code: "reseller_taken" })
  }
  const row = await findReseller(env, id)
  if (row === null) return fail(500, "could not create reseller")
  return json({ reseller: adminResellerJson(row) }, 201)
}

export async function adminUpdateReseller(env: ResellerEnv, admin: boolean, id: string, request: Request): Promise<Response> {
  if (!admin) return fail(403, "admin access required", { code: "not_admin" })
  await ensureResellerTables(env)
  const current = await env.DB.prepare("SELECT * FROM resellers WHERE id = ?").bind(id).first<ResellerRow>()
  if (current === null) return fail(404, "reseller not found", { code: "reseller_not_found" })
  const parsed = await readJson<{
    name?: unknown
    username?: unknown
    email?: unknown
    password?: unknown
    active?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response

  const name = parsed.value.name === undefined ? current.name : text(parsed.value.name, 80)
  if (name === null) return fail(400, "name is required", { code: "invalid_name" })
  const username =
    parsed.value.username === undefined ? current.username : (text(parsed.value.username, 32)?.toLowerCase() ?? "")
  if (!USERNAME.test(username)) {
    return fail(400, "username must be 3-32 characters with letters, numbers, dots, dashes or underscores", {
      code: "invalid_username",
    })
  }
  const email = parsed.value.email === undefined ? current.email : emailOf(parsed.value.email)
  if (email === null) return fail(400, "invalid email", { code: "invalid_email" })
  const active = parsed.value.active === undefined ? current.active : parsed.value.active ? 1 : 0

  let passwordHash = current.password_hash
  if (parsed.value.password !== undefined && parsed.value.password !== "") {
    const password = typeof parsed.value.password === "string" ? parsed.value.password : ""
    const problem = passwordProblem(password)
    if (problem !== null) return passwordFail(problem)
    passwordHash = await hashPassword(password)
  }

  const now = Date.now()
  try {
    await env.DB.prepare(
      "UPDATE resellers SET name = ?, username = ?, email = ?, password_hash = ?, active = ?, updated_at = ? WHERE id = ?",
    )
      .bind(name, username, email, passwordHash, active, now, id)
      .run()
  } catch {
    return fail(409, "username or email already exists", { code: "reseller_taken" })
  }
  if (!active) {
    await env.DB.prepare("DELETE FROM reseller_sessions WHERE reseller_id = ?").bind(id).run()
  }
  const row = await findReseller(env, id)
  if (row === null) return fail(404, "reseller not found", { code: "reseller_not_found" })
  return json({ reseller: adminResellerJson(row) })
}

export async function adminDeactivateReseller(env: ResellerEnv, admin: boolean, id: string): Promise<Response> {
  if (!admin) return fail(403, "admin access required", { code: "not_admin" })
  await ensureResellerTables(env)
  const current = await env.DB.prepare("SELECT id FROM resellers WHERE id = ?").bind(id).first<{ id: string }>()
  if (current === null) return fail(404, "reseller not found", { code: "reseller_not_found" })
  await env.DB.batch([
    env.DB.prepare("UPDATE resellers SET active = 0, updated_at = ? WHERE id = ?").bind(Date.now(), id),
    env.DB.prepare("DELETE FROM reseller_sessions WHERE reseller_id = ?").bind(id),
  ])
  return json({ ok: true })
}

// ---------- Acceso del reseller ----------

export async function resellerLogin(env: ResellerEnv, request: Request): Promise<Response> {
  await ensureResellerTables(env)
  const parsed = await readJson<{ identifier?: unknown; username?: unknown; email?: unknown; password?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const raw = parsed.value.identifier ?? parsed.value.username ?? parsed.value.email
  const password = parsed.value.password
  if (typeof raw !== "string" || typeof password !== "string") {
    return fail(400, "username or email and password are required")
  }
  const identifier = raw.trim().toLowerCase()
  if (identifier.length === 0 || identifier.length > 320 || /\s/.test(identifier)) {
    return fail(400, "invalid username or email", { code: "invalid_credentials" })
  }
  const ipLimit = await rateLimit(env, `reseller:ip:${clientIp(request)}`, 30, 15 * 60 * 1000)
  if (ipLimit.limited) return tooManyAttempts(ipLimit.retryAfter)
  const accountLimit = await rateLimit(env, `reseller:user:${identifier}`, 8, 15 * 60 * 1000)
  if (accountLimit.limited) return tooManyAttempts(accountLimit.retryAfter)

  const row = await env.DB.prepare("SELECT * FROM resellers WHERE lower(username) = ? OR lower(email) = ?")
    .bind(identifier, identifier)
    .first<ResellerRow>()
  if (row === null || row.active !== 1 || !(await verifyPassword(password, row.password_hash))) {
    return fail(401, "invalid username or email or password", { code: "invalid_credentials" })
  }
  await env.DB.prepare("DELETE FROM auth_rate_limits WHERE key = ?").bind(`reseller:user:${identifier}`).run().catch(() => undefined)

  const token = generateToken()
  const tokenHash = await hashToken(token)
  const now = Date.now()
  const expiresAt = now + RESELLER_TTL_SECONDS * 1000
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO reseller_sessions (token_hash, reseller_id, created_at, expires_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(
      tokenHash,
      row.id,
      now,
      expiresAt,
      request.headers.get("user-agent")?.slice(0, 200) ?? null,
      clientIp(request),
    ),
    env.DB.prepare("UPDATE resellers SET last_login_at = ? WHERE id = ?").bind(now, row.id),
  ])
  return json({ token, token_type: "Bearer", expires_at: expiresAt, reseller: resellerJson({ ...row, last_login_at: now }) })
}

export async function resellerLogout(env: ResellerEnv, request: Request): Promise<Response> {
  const token = bearerToken(request)
  if (token !== null) {
    await ensureResellerTables(env)
    await env.DB.prepare("DELETE FROM reseller_sessions WHERE token_hash = ?").bind(await hashToken(token)).run()
  }
  return new Response(null, { status: 204 })
}

export async function resellerMe(env: ResellerEnv, request: Request): Promise<Response> {
  await ensureResellerTables(env)
  const session = await resellerFromRequest(env, request)
  if (session === null) return fail(401, "unauthorized", { code: "unauthorized" })
  const row = await findReseller(env, session.reseller.id)
  if (row === null) return fail(401, "unauthorized", { code: "unauthorized" })
  return json({ reseller: adminResellerJson(row) })
}

// ---------- Licencias del reseller ----------

export async function resellerListLicenses(env: ResellerEnv, request: Request): Promise<Response> {
  await ensureResellerTables(env)
  const session = await resellerFromRequest(env, request)
  if (session === null) return fail(401, "unauthorized", { code: "unauthorized" })
  const rows = await env.DB.prepare(
    `SELECT l.*, p.name AS plan_name FROM licenses l
     LEFT JOIN plans p ON p.id = l.plan_id
     WHERE l.reseller_id = ? ORDER BY l.created_at DESC LIMIT 500`,
  )
    .bind(session.reseller.id)
    .all<LicenseRow>()
  return json({ licenses: rows.results.map(licenseJson) })
}

export async function resellerCreateLicenses(env: ResellerEnv, request: Request): Promise<Response> {
  await ensureResellerTables(env)
  const session = await resellerFromRequest(env, request)
  if (session === null) return fail(401, "unauthorized", { code: "unauthorized" })
  const parsed = await readJson<{
    plan_id?: unknown
    count?: unknown
    max_uses?: unknown
    duration_days?: unknown
    expires_at?: unknown
    note?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response

  const planId = text(parsed.value.plan_id, 40)
  if (planId === null) return fail(400, "plan_id is required", { code: "invalid_plan" })
  const plan = await env.DB.prepare("SELECT id, name, active FROM plans WHERE id = ?")
    .bind(planId)
    .first<{ id: string; name: string; active: number }>()
  if (plan === null) return fail(404, "plan not found", { code: "plan_not_found" })
  if (!plan.active) return fail(400, "plan is not active", { code: "plan_inactive" })

  const count = parsed.value.count === undefined ? 1 : parseInteger(parsed.value.count, 1, 50)
  if (count === null) return fail(400, "count must be between 1 and 50", { code: "invalid_count" })
  const maxUses = parsed.value.max_uses === undefined ? 1 : parseInteger(parsed.value.max_uses, 1, 1000)
  if (maxUses === null) return fail(400, "max_uses must be between 1 and 1000", { code: "invalid_max_uses" })
  const durationDays = parsed.value.duration_days === undefined ? 30 : parseInteger(parsed.value.duration_days, 1, 3650)
  if (durationDays === null) return fail(400, "duration_days must be between 1 and 3650", { code: "invalid_duration" })
  const expires = parseOptionalTime(parsed.value.expires_at)
  if (!expires.ok) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })
  const note = parsed.value.note === undefined || parsed.value.note === null ? null : text(parsed.value.note, 200)

  const now = Date.now()
  const created: LicenseRow[] = []
  for (let index = 0; index < count; index++) {
    let inserted: LicenseRow | null = null
    for (let attempt = 0; attempt < 6 && inserted === null; attempt++) {
      const id = crypto.randomUUID()
      const code = randomLicenseCode()
      try {
        await env.DB.prepare(
          `INSERT INTO licenses (id, reseller_id, code, plan_id, status, max_uses, uses, duration_days, expires_at, note, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'active', ?, 0, ?, ?, ?, ?, ?)`,
        )
          .bind(id, session.reseller.id, code, planId, maxUses, durationDays, expires.value, note, now, now)
          .run()
        inserted = {
          id,
          reseller_id: session.reseller.id,
          code,
          plan_id: planId,
          plan_name: plan.name,
          status: "active",
          max_uses: maxUses,
          uses: 0,
          duration_days: durationDays,
          expires_at: expires.value,
          note,
          redeemed_by: null,
          redeemed_at: null,
          created_at: now,
          updated_at: now,
        }
      } catch {
        inserted = null
      }
    }
    if (inserted === null) return fail(500, "could not generate unique license codes")
    created.push(inserted)
  }
  return json({ licenses: created.map(licenseJson), keys: created.map((row) => row.code) }, 201)
}

async function ownedLicense(env: ResellerEnv, resellerId: string, licenseId: string): Promise<LicenseRow | null> {
  return await env.DB.prepare(
    `SELECT l.*, p.name AS plan_name FROM licenses l
     LEFT JOIN plans p ON p.id = l.plan_id
     WHERE l.id = ? AND l.reseller_id = ?`,
  )
    .bind(licenseId, resellerId)
    .first<LicenseRow>()
}

export async function resellerUpdateLicense(env: ResellerEnv, licenseId: string, request: Request): Promise<Response> {
  await ensureResellerTables(env)
  const session = await resellerFromRequest(env, request)
  if (session === null) return fail(401, "unauthorized", { code: "unauthorized" })
  const row = await ownedLicense(env, session.reseller.id, licenseId)
  if (row === null) return fail(404, "license not found", { code: "license_not_found" })
  const parsed = await readJson<{ status?: unknown; note?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  let status = row.status
  if (parsed.value.status !== undefined) {
    if (parsed.value.status !== "active" && parsed.value.status !== "revoked") {
      return fail(400, "status must be active or revoked", { code: "invalid_status" })
    }
    status = parsed.value.status
  }
  const note = parsed.value.note === undefined ? row.note : parsed.value.note === null ? null : text(parsed.value.note, 200)
  await env.DB.prepare("UPDATE licenses SET status = ?, note = ?, updated_at = ? WHERE id = ? AND reseller_id = ?")
    .bind(status, note, Date.now(), licenseId, session.reseller.id)
    .run()
  const updated = await ownedLicense(env, session.reseller.id, licenseId)
  if (updated === null) return fail(404, "license not found", { code: "license_not_found" })
  return json({ license: licenseJson(updated) })
}

export async function resellerDeleteOwnedLicense(env: ResellerEnv, request: Request, licenseId: string): Promise<Response> {
  await ensureResellerTables(env)
  const session = await resellerFromRequest(env, request)
  if (session === null) return fail(401, "unauthorized", { code: "unauthorized" })
  const row = await ownedLicense(env, session.reseller.id, licenseId)
  if (row === null) return fail(404, "license not found", { code: "license_not_found" })
  if (row.uses > 0) return fail(409, "license already redeemed; revoke it instead", { code: "license_used" })
  await env.DB.prepare("DELETE FROM licenses WHERE id = ? AND reseller_id = ?").bind(licenseId, session.reseller.id).run()
  return json({ ok: true })
}

// ---------- Usuarios creados por el reseller ----------

export async function resellerListUsers(env: ResellerEnv, request: Request): Promise<Response> {
  await ensureResellerTables(env)
  const session = await resellerFromRequest(env, request)
  if (session === null) return fail(401, "unauthorized", { code: "unauthorized" })
  const rows = await env.DB.prepare(
    `SELECT u.id, u.email, u.created_at, up.plan_id, p.name AS plan_name, up.expires_at
     FROM reseller_users ru
     JOIN users u ON u.id = ru.user_id
     LEFT JOIN user_plans up ON up.user_id = u.id
     LEFT JOIN plans p ON p.id = up.plan_id
     WHERE ru.reseller_id = ? ORDER BY ru.created_at DESC LIMIT 500`,
  )
    .bind(session.reseller.id)
    .all<{
      id: string
      email: string
      created_at: number
      plan_id: string | null
      plan_name: string | null
      expires_at: number | null
    }>()
  return json({
    users: rows.results.map((row) => ({
      id: row.id,
      email: row.email,
      plan_id: row.plan_id ?? "basico",
      plan_name: row.plan_name ?? "Básico",
      expires_at: row.expires_at,
      created_at: row.created_at,
    })),
  })
}

export async function resellerCreateUser(env: ResellerEnv, request: Request): Promise<Response> {
  await ensureResellerTables(env)
  const session = await resellerFromRequest(env, request)
  if (session === null) return fail(401, "unauthorized", { code: "unauthorized" })
  const parsed = await readJson<{ email?: unknown; password?: unknown; plan_id?: unknown; expires_at?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const email = emailOf(parsed.value.email)
  if (email === null) return fail(400, "invalid email", { code: "invalid_email" })
  const password = typeof parsed.value.password === "string" ? parsed.value.password : ""
  const problem = passwordProblem(password)
  if (problem !== null) return passwordFail(problem)
  const planId = text(parsed.value.plan_id, 40) ?? "basico"
  const plan = await env.DB.prepare("SELECT id, name, active FROM plans WHERE id = ?")
    .bind(planId)
    .first<{ id: string; name: string; active: number }>()
  if (plan === null) return fail(404, "plan not found", { code: "plan_not_found" })
  if (!plan.active) return fail(400, "plan is not active", { code: "plan_inactive" })
  const expires = parseOptionalTime(parsed.value.expires_at)
  if (!expires.ok) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })

  const existing = await env.DB.prepare("SELECT id FROM users WHERE lower(email) = ?").bind(email).first()
  if (existing !== null) return fail(409, "email already registered", { code: "email_taken" })
  const id = crypto.randomUUID()
  const now = Date.now()
  const passwordHash = await hashPassword(password)
  try {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO users (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)").bind(
        id,
        email,
        passwordHash,
        now,
      ),
      env.DB.prepare("INSERT INTO reseller_users (reseller_id, user_id, created_at) VALUES (?, ?, ?)").bind(
        session.reseller.id,
        id,
        now,
      ),
      env.DB.prepare(
        "INSERT INTO user_plans (user_id, plan_id, expires_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id, expires_at = excluded.expires_at, updated_at = excluded.updated_at",
      ).bind(id, planId, expires.value, now),
    ])
  } catch {
    return fail(409, "email already registered", { code: "email_taken" })
  }
  return json(
    {
      user: { id, email, plan_id: planId, plan_name: plan.name, expires_at: expires.value, created_at: now },
    },
    201,
  )
}

export async function resellerUpdateUser(env: ResellerEnv, request: Request, userId: string): Promise<Response> {
  await ensureResellerTables(env)
  const session = await resellerFromRequest(env, request)
  if (session === null) return fail(401, "unauthorized", { code: "unauthorized" })
  const owned = await env.DB.prepare("SELECT user_id FROM reseller_users WHERE reseller_id = ? AND user_id = ?")
    .bind(session.reseller.id, userId)
    .first<{ user_id: string }>()
  if (owned === null) return fail(404, "user not found", { code: "user_not_found" })
  const parsed = await readJson<{ plan_id?: unknown; expires_at?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const planId = text(parsed.value.plan_id, 40)
  if (planId === null) return fail(400, "plan_id is required", { code: "invalid_plan" })
  const plan = await env.DB.prepare("SELECT id, active FROM plans WHERE id = ?").bind(planId).first<{ id: string; active: number }>()
  if (plan === null) return fail(404, "plan not found", { code: "plan_not_found" })
  if (!plan.active) return fail(400, "plan is not active", { code: "plan_inactive" })
  let expiresAt: number | null = null
  if (parsed.value.expires_at === undefined) {
    const current = await env.DB.prepare("SELECT expires_at FROM user_plans WHERE user_id = ?")
      .bind(userId)
      .first<{ expires_at: number | null }>()
    expiresAt = current?.expires_at ?? null
  } else {
    const expires = parseOptionalTime(parsed.value.expires_at)
    if (!expires.ok) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })
    expiresAt = expires.value
  }
  await env.DB.prepare(
    "INSERT INTO user_plans (user_id, plan_id, expires_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id, expires_at = excluded.expires_at, updated_at = excluded.updated_at",
  )
    .bind(userId, planId, expiresAt, Date.now())
    .run()
  return json({ ok: true, user_id: userId, plan_id: planId, expires_at: expiresAt })
}

// ---------- Canje de licencia por un usuario de CraftCode ----------

export async function redeemLicense(env: ResellerEnv, user: UserRef, request: Request): Promise<Response> {
  await ensureResellerTables(env)
  const parsed = await readJson<{ code?: unknown; license_key?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const code = normalizeLicenseCode(parsed.value.code ?? parsed.value.license_key)
  if (code === null) return fail(400, "license code is required", { code: "invalid_code" })
  const row = await env.DB.prepare(
    `SELECT l.*, p.name AS plan_name FROM licenses l
     LEFT JOIN plans p ON p.id = l.plan_id
     WHERE l.code = ?`,
  )
    .bind(code)
    .first<LicenseRow>()
  if (row === null) return fail(404, "license not found", { code: "license_not_found" })
  if (row.status === "revoked") return fail(403, "license is revoked", { code: "license_revoked" })
  if (row.status === "redeemed") return fail(409, "license was already redeemed", { code: "license_redeemed" })
  const now = Date.now()
  if (row.expires_at !== null && row.expires_at <= now) return fail(403, "license is expired", { code: "license_expired" })
  if (row.uses >= row.max_uses) return fail(409, "license was already redeemed", { code: "license_redeemed" })

  const plan = await env.DB.prepare("SELECT id, name, daily_seconds, active FROM plans WHERE id = ?")
    .bind(row.plan_id)
    .first<{ id: string; name: string; daily_seconds: number; active: number }>()
  if (plan === null) return fail(404, "plan not found", { code: "plan_not_found" })
  if (!plan.active) return fail(400, "plan is not active", { code: "plan_inactive" })

  const current = await env.DB.prepare("SELECT plan_id, expires_at FROM user_plans WHERE user_id = ?")
    .bind(user.id)
    .first<{ plan_id: string; expires_at: number | null }>()
  const base = current?.expires_at && current.expires_at > now ? current.expires_at : now
  const durationMs = Math.max(1, row.duration_days) * 24 * 60 * 60 * 1000
  const expiresAt = base + durationMs

  const nextUses = row.uses + 1
  const nextStatus = nextUses >= row.max_uses ? "redeemed" : "active"
  const updated = await env.DB.prepare(
    "UPDATE licenses SET uses = ?, status = ?, redeemed_by = ?, redeemed_at = ?, updated_at = ? WHERE id = ? AND status = 'active' AND uses = ?",
  )
    .bind(nextUses, nextStatus, user.id, now, now, row.id, row.uses)
    .run()
  if (updated.meta.changes !== 1) return fail(409, "license was already redeemed", { code: "license_redeemed" })
  try {
    await env.DB.prepare(
      "INSERT INTO user_plans (user_id, plan_id, expires_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET plan_id = excluded.plan_id, expires_at = excluded.expires_at, updated_at = excluded.updated_at",
    )
      .bind(user.id, plan.id, expiresAt, now)
      .run()
  } catch {
    return fail(500, "license redeemed but the plan could not be applied", { code: "plan_apply_failed" })
  }
  return json({
    ok: true,
    license: { id: row.id, code: row.code, plan_id: plan.id },
    plan: { id: plan.id, name: plan.name, daily_seconds: plan.daily_seconds },
    expires_at: expiresAt,
    uses_left: Math.max(0, row.max_uses - nextUses),
  })
}
