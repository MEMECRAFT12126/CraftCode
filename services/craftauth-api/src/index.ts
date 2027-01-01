import { corsHeaders, fail, json, readJson, withCors } from "./http"
import { hashPassword, passwordProblem, verifyPassword } from "./password"
import { generateToken, hashToken } from "./token"
import {
  generateLicenseKey,
  generatePublicKey,
  generateSecretKey,
  isEmail,
  normalizeLicenseKey,
  randomId,
} from "./keys"

export interface Env {
  readonly DB: D1Database
  readonly STAGE?: string
  readonly OWNER_SESSION_TTL_SECONDS?: string
  readonly USER_SESSION_TTL_SECONDS?: string
}

const DEFAULT_OWNER_TTL_SECONDS = 30 * 24 * 60 * 60
const DEFAULT_USER_TTL_SECONDS = 30 * 24 * 60 * 60
const OWNER_TOKEN_PREFIX = "ca"
const USER_TOKEN_PREFIX = "cau"

// Clasificaciones de licencia disponibles en el panel, la API y los SDK.
const LICENSE_CATEGORIES = new Set([
  "standard",
  "trial",
  "pro",
  "enterprise",
  "lifetime",
  "subscription",
  "education",
  "internal",
  "beta",
])

function parseCategory(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return "standard"
  if (typeof value !== "string") return null
  const normalized = value.trim().toLowerCase()
  return LICENSE_CATEGORIES.has(normalized) ? normalized : null
}

interface Owner {
  readonly id: string
  readonly email: string
}

interface OwnerRow extends Owner {
  readonly password_hash: string
}

interface ProjectRow {
  readonly id: string
  readonly owner_id: string
  readonly name: string
  readonly public_key: string
  readonly secret_hash: string
  readonly created_at: number
  readonly updated_at: number
}

interface LicenseRow {
  readonly id: string
  readonly project_id: string
  readonly key: string
  readonly plan: string
  readonly category: string
  readonly status: string
  readonly max_activations: number
  readonly expires_at: number | null
  readonly note: string | null
  readonly created_at: number
  readonly revoked_at: number | null
  readonly updated_at: number
}

interface ActivationRow {
  readonly id: string
  readonly license_id: string
  readonly project_id: string
  readonly device_id: string
  readonly device_name: string | null
  readonly created_at: number
  readonly last_seen_at: number
}

interface EndUserRow {
  readonly id: string
  readonly project_id: string
  readonly username: string | null
  readonly email: string
  readonly name: string | null
  readonly password_hash: string
  readonly expires_at: number | null
  readonly banned: number
  readonly created_at: number
  readonly last_login_at: number | null
}

function ttlSeconds(value: string | undefined, fallback: number): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim().slice(0, max)
  return trimmed.length > 0 ? trimmed : null
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null
  const normalized = value.trim().toLowerCase()
  return isEmail(normalized) ? normalized : null
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization")
  if (header === null) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match?.[1]?.trim() || null
}

function clientIp(request: Request): string {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown"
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

function parseInteger(value: unknown, min: number, max: number): number | null {
  const parsed = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN
  if (!Number.isFinite(parsed)) return null
  const rounded = Math.floor(parsed)
  if (rounded < min || rounded > max) return null
  return rounded
}

function passwordFail(problem: NonNullable<ReturnType<typeof passwordProblem>>): Response {
  if (problem === "too_short") return fail(400, "password must be at least 4 characters", { code: "password_too_short" })
  if (problem === "too_long") return fail(400, "password is too long", { code: "password_too_long" })
  return fail(400, "password is required", { code: "password_required" })
}

/** Nombre de usuario: 2 a 80 caracteres, sin espacios. Se guarda en minúsculas. */
function normalizeUsername(value: unknown): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim().toLowerCase()
  if (trimmed.length < 2 || trimmed.length > 80) return null
  return /^[^\s]+$/.test(trimmed) ? trimmed : null
}

function userExpired(user: EndUserRow | { expires_at?: number | null }, now = Date.now()): boolean {
  return typeof user.expires_at === "number" && user.expires_at <= now
}

interface RateLimitState {
  readonly limited: boolean
  readonly retryAfter: number
}

async function rateLimit(env: Env, key: string, limit: number, windowMs: number): Promise<RateLimitState> {
  const now = Date.now()
  const row = await env.DB.prepare("SELECT attempts, window_start, blocked_until FROM rate_limits WHERE key = ?")
    .bind(key)
    .first<{ attempts: number; window_start: number; blocked_until: number }>()
  if (row && row.blocked_until > now) return { limited: true, retryAfter: Math.ceil((row.blocked_until - now) / 1000) }
  if (!row || now - row.window_start > windowMs) {
    await env.DB.prepare(
      "INSERT INTO rate_limits (key, attempts, window_start, blocked_until) VALUES (?, 1, ?, 0) ON CONFLICT(key) DO UPDATE SET attempts = 1, window_start = excluded.window_start, blocked_until = 0",
    )
      .bind(key, now)
      .run()
    return { limited: false, retryAfter: 0 }
  }
  const attempts = row.attempts + 1
  const blockedUntil = attempts >= limit ? now + windowMs : 0
  await env.DB.prepare("UPDATE rate_limits SET attempts = ?, blocked_until = ? WHERE key = ?")
    .bind(attempts, blockedUntil, key)
    .run()
  return blockedUntil > 0
    ? { limited: true, retryAfter: Math.ceil((blockedUntil - now) / 1000) }
    : { limited: false, retryAfter: 0 }
}

async function clearRateLimit(env: Env, key: string): Promise<void> {
  await env.DB.prepare("DELETE FROM rate_limits WHERE key = ?").bind(key).run()
}

function tooManyAttempts(retryAfter: number): Response {
  const response = json({ error: "too_many_attempts", code: "rate_limited", retry_after: retryAfter }, 429)
  response.headers.set("retry-after", String(retryAfter))
  return response
}

// ---------- Autenticación de desarrolladores (dueños de proyectos) ----------

async function ownerFromRequest(env: Env, request: Request): Promise<{ owner: Owner; tokenHash: string } | null> {
  const token = bearerToken(request)
  if (!token) return null
  const tokenHash = await hashToken(token)
  const now = Date.now()
  const owner = await env.DB.prepare(
    `SELECT owners.id AS id, owners.email AS email
     FROM owner_sessions
     JOIN owners ON owners.id = owner_sessions.owner_id
     WHERE owner_sessions.token_hash = ? AND owner_sessions.expires_at > ?`,
  )
    .bind(tokenHash, now)
    .first<Owner>()
  if (!owner) return null
  await env.DB.prepare("UPDATE owner_sessions SET last_seen_at = ? WHERE token_hash = ?")
    .bind(now, tokenHash)
    .run()
    .catch(() => {})
  return { owner, tokenHash }
}

async function issueOwnerSession(env: Env, owner: Owner, request: Request, status = 200): Promise<Response> {
  const token = `${OWNER_TOKEN_PREFIX}_${generateToken()}`
  const tokenHash = await hashToken(token)
  const now = Date.now()
  const expiresAt = now + ttlSeconds(env.OWNER_SESSION_TTL_SECONDS, DEFAULT_OWNER_TTL_SECONDS) * 1000
  await env.DB.prepare(
    "INSERT INTO owner_sessions (token_hash, owner_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(tokenHash, owner.id, now, expiresAt, now)
    .run()
  return json({ token, token_type: "Bearer", expires_at: expiresAt, account: { id: owner.id, email: owner.email } }, status)
}

async function registerOwner(env: Env, request: Request): Promise<Response> {
  const limit = await rateLimit(env, `owner-register:ip:${clientIp(request)}`, 10, 60 * 60 * 1000)
  if (limit.limited) return tooManyAttempts(limit.retryAfter)
  const parsed = await readJson<{ email?: unknown; password?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const email = normalizeEmail(parsed.value.email)
  if (!email) return fail(400, "invalid email", { code: "invalid_email" })
  if (typeof parsed.value.password !== "string") return fail(400, "password is required", { code: "password_required" })
  const problem = passwordProblem(parsed.value.password)
  if (problem !== null) return passwordFail(problem)

  const existing = await env.DB.prepare("SELECT id FROM owners WHERE email = ?").bind(email).first()
  if (existing !== null) return fail(409, "email already registered", { code: "email_taken" })

  const owner: Owner = { id: randomId("own"), email }
  const passwordHash = await hashPassword(parsed.value.password)
  try {
    await env.DB.prepare("INSERT INTO owners (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)")
      .bind(owner.id, owner.email, passwordHash, Date.now())
      .run()
  } catch {
    return fail(409, "email already registered", { code: "email_taken" })
  }
  return await issueOwnerSession(env, owner, request, 201)
}

async function loginOwner(env: Env, request: Request): Promise<Response> {
  const parsed = await readJson<{ email?: unknown; username?: unknown; identifier?: unknown; password?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const rawIdentifier = parsed.value.identifier ?? parsed.value.username ?? parsed.value.email
  if (typeof rawIdentifier !== "string" || typeof parsed.value.password !== "string") {
    return fail(400, "email or username and password are required")
  }
  const identifier = rawIdentifier.trim().toLowerCase()
  if (identifier.length === 0 || identifier.length > 320 || /\s/.test(identifier)) {
    return fail(400, "invalid email or username", { code: "invalid_email" })
  }
  const byEmail = identifier.includes("@")
  if (byEmail && !isEmail(identifier)) return fail(400, "invalid email", { code: "invalid_email" })
  const ipLimit = await rateLimit(env, `owner-login:ip:${clientIp(request)}`, 30, 15 * 60 * 1000)
  if (ipLimit.limited) return tooManyAttempts(ipLimit.retryAfter)
  const emailKey = `owner-login:user:${identifier}`
  const emailLimit = await rateLimit(env, emailKey, 8, 15 * 60 * 1000)
  if (emailLimit.limited) return tooManyAttempts(emailLimit.retryAfter)

  // Se puede entrar con el correo completo o con el usuario (la parte antes de la @).
  const row = byEmail
    ? await env.DB.prepare("SELECT id, email, password_hash FROM owners WHERE lower(email) = ?")
        .bind(identifier)
        .first<OwnerRow>()
    : await env.DB.prepare("SELECT id, email, password_hash FROM owners WHERE lower(substr(email, 1, instr(email, '@') - 1)) = ?")
        .bind(identifier)
        .first<OwnerRow>()
  if (row === null || !(await verifyPassword(parsed.value.password, row.password_hash))) {
    return fail(401, "invalid email or username or password", { code: "invalid_credentials" })
  }
  await clearRateLimit(env, emailKey)
  return await issueOwnerSession(env, { id: row.id, email: row.email }, request)
}

async function logoutOwner(env: Env, tokenHash: string): Promise<Response> {
  await env.DB.prepare("DELETE FROM owner_sessions WHERE token_hash = ?").bind(tokenHash).run()
  return new Response(null, { status: 204 })
}

async function changeOwnerPassword(env: Env, owner: Owner, tokenHash: string, request: Request): Promise<Response> {
  const parsed = await readJson<{ currentPassword?: unknown; newPassword?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  if (typeof parsed.value.currentPassword !== "string" || typeof parsed.value.newPassword !== "string") {
    return fail(400, "currentPassword and newPassword are required")
  }
  const row = await env.DB.prepare("SELECT password_hash FROM owners WHERE id = ?").bind(owner.id).first<{ password_hash: string }>()
  if (row === null || !(await verifyPassword(parsed.value.currentPassword, row.password_hash))) {
    return fail(401, "current password is incorrect", { code: "invalid_credentials" })
  }
  const problem = passwordProblem(parsed.value.newPassword)
  if (problem !== null) return passwordFail(problem)
  const hash = await hashPassword(parsed.value.newPassword)
  await env.DB.batch([
    env.DB.prepare("UPDATE owners SET password_hash = ? WHERE id = ?").bind(hash, owner.id),
    env.DB.prepare("DELETE FROM owner_sessions WHERE owner_id = ? AND token_hash != ?").bind(owner.id, tokenHash),
  ])
  return json({ ok: true })
}

// ---------- Proyectos y credenciales ----------

interface ProjectCounts {
  readonly licenses: number
  readonly active_licenses: number
  readonly users: number
}

async function projectCounts(env: Env, projectId: string): Promise<ProjectCounts> {
  const now = Date.now()
  const [licenses, active, users] = await Promise.all([
    env.DB.prepare("SELECT COUNT(*) AS n FROM licenses WHERE project_id = ?").bind(projectId).first<{ n: number }>(),
    env.DB.prepare(
      "SELECT COUNT(*) AS n FROM licenses WHERE project_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)",
    )
      .bind(projectId, now)
      .first<{ n: number }>(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM end_users WHERE project_id = ?").bind(projectId).first<{ n: number }>(),
  ])
  return {
    licenses: Number(licenses?.n ?? 0),
    active_licenses: Number(active?.n ?? 0),
    users: Number(users?.n ?? 0),
  }
}

function projectJson(row: ProjectRow, counts: ProjectCounts) {
  return {
    id: row.id,
    name: row.name,
    public_key: row.public_key,
    created_at: row.created_at,
    updated_at: row.updated_at,
    counts,
  }
}

async function ownedProject(env: Env, owner: Owner, projectId: string): Promise<ProjectRow | null> {
  return await env.DB.prepare("SELECT * FROM projects WHERE id = ? AND owner_id = ?")
    .bind(projectId, owner.id)
    .first<ProjectRow>()
}

async function listProjects(env: Env, owner: Owner): Promise<Response> {
  const rows = await env.DB.prepare("SELECT * FROM projects WHERE owner_id = ? ORDER BY updated_at DESC")
    .bind(owner.id)
    .all<ProjectRow>()
  const projects = await Promise.all(rows.results.map(async (row) => projectJson(row, await projectCounts(env, row.id))))
  return json({ projects })
}

async function createProject(env: Env, owner: Owner, request: Request): Promise<Response> {
  const parsed = await readJson<{ name?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const name = cleanText(parsed.value.name, 60)
  if (!name) return fail(400, "project name is required", { code: "invalid_name" })

  const id = randomId("prj")
  const publicKey = generatePublicKey()
  const secretKey = generateSecretKey()
  const secretHash = await hashToken(secretKey)
  const now = Date.now()
  await env.DB.prepare(
    "INSERT INTO projects (id, owner_id, name, public_key, secret_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(id, owner.id, name, publicKey, secretHash, now, now)
    .run()
  const row: ProjectRow = {
    id,
    owner_id: owner.id,
    name,
    public_key: publicKey,
    secret_hash: secretHash,
    created_at: now,
    updated_at: now,
  }
  const counts = await projectCounts(env, id)
  return json({ project: projectJson(row, counts), secret_key: secretKey }, 201)
}

async function getProject(env: Env, owner: Owner, projectId: string): Promise<Response> {
  const row = await ownedProject(env, owner, projectId)
  if (row === null) return fail(404, "project not found", { code: "project_not_found" })
  return json({ project: projectJson(row, await projectCounts(env, row.id)) })
}

async function renameProject(env: Env, owner: Owner, projectId: string, request: Request): Promise<Response> {
  const row = await ownedProject(env, owner, projectId)
  if (row === null) return fail(404, "project not found", { code: "project_not_found" })
  const parsed = await readJson<{ name?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const name = cleanText(parsed.value.name, 60)
  if (!name) return fail(400, "project name is required", { code: "invalid_name" })
  const now = Date.now()
  await env.DB.prepare("UPDATE projects SET name = ?, updated_at = ? WHERE id = ?").bind(name, now, row.id).run()
  const updated = { ...row, name, updated_at: now }
  return json({ project: projectJson(updated, await projectCounts(env, row.id)) })
}

async function deleteProject(env: Env, owner: Owner, projectId: string): Promise<Response> {
  const row = await ownedProject(env, owner, projectId)
  if (row === null) return fail(404, "project not found", { code: "project_not_found" })
  await env.DB.batch([
    env.DB.prepare("DELETE FROM license_activations WHERE project_id = ?").bind(row.id),
    env.DB.prepare("DELETE FROM licenses WHERE project_id = ?").bind(row.id),
    env.DB.prepare("DELETE FROM user_sessions WHERE project_id = ?").bind(row.id),
    env.DB.prepare("DELETE FROM end_users WHERE project_id = ?").bind(row.id),
    env.DB.prepare("DELETE FROM projects WHERE id = ? AND owner_id = ?").bind(row.id, owner.id),
  ])
  return json({ ok: true })
}

async function rotateSecret(env: Env, owner: Owner, projectId: string): Promise<Response> {
  const row = await ownedProject(env, owner, projectId)
  if (row === null) return fail(404, "project not found", { code: "project_not_found" })
  const secretKey = generateSecretKey()
  const secretHash = await hashToken(secretKey)
  const now = Date.now()
  await env.DB.prepare("UPDATE projects SET secret_hash = ?, updated_at = ? WHERE id = ?")
    .bind(secretHash, now, row.id)
    .run()
  const updated = { ...row, secret_hash: secretHash, updated_at: now }
  return json({ secret_key: secretKey, project: projectJson(updated, await projectCounts(env, row.id)) })
}

// ---------- Licencias ----------

function licenseJson(row: LicenseRow, activations: number) {
  return {
    id: row.id,
    key: row.key,
    plan: row.plan,
    category: row.category,
    status: row.status,
    max_activations: row.max_activations,
    expires_at: row.expires_at,
    note: row.note,
    activations,
    created_at: row.created_at,
    revoked_at: row.revoked_at,
    updated_at: row.updated_at,
  }
}

function licenseState(row: LicenseRow, now = Date.now()): "active" | "revoked" | "expired" {
  if (row.status !== "active") return "revoked"
  if (row.expires_at !== null && row.expires_at <= now) return "expired"
  return "active"
}

async function ownedLicense(env: Env, project: ProjectRow, licenseId: string): Promise<LicenseRow | null> {
  return await env.DB.prepare("SELECT * FROM licenses WHERE id = ? AND project_id = ?")
    .bind(licenseId, project.id)
    .first<LicenseRow>()
}

async function activationCount(env: Env, licenseId: string): Promise<number> {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM license_activations WHERE license_id = ?")
    .bind(licenseId)
    .first<{ n: number }>()
  return Number(row?.n ?? 0)
}

async function listLicenses(env: Env, project: ProjectRow): Promise<Response> {
  const rows = await env.DB.prepare("SELECT * FROM licenses WHERE project_id = ? ORDER BY created_at DESC LIMIT 500")
    .bind(project.id)
    .all<LicenseRow>()
  const counts = await env.DB.prepare(
    "SELECT license_id, COUNT(*) AS n FROM license_activations WHERE project_id = ? GROUP BY license_id",
  )
    .bind(project.id)
    .all<{ license_id: string; n: number }>()
  const byLicense = new Map(counts.results.map((row) => [row.license_id, Number(row.n)]))
  return json({ licenses: rows.results.map((row) => licenseJson(row, byLicense.get(row.id) ?? 0)) })
}

async function createLicenses(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const parsed = await readJson<{
    plan?: unknown
    category?: unknown
    max_activations?: unknown
    expires_at?: unknown
    note?: unknown
    count?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response

  const plan = cleanText(parsed.value.plan, 40) ?? "standard"
  const category = parseCategory(parsed.value.category)
  if (category === null) return fail(400, "unknown license category", { code: "invalid_category" })
  const maxActivations =
    parsed.value.max_activations === undefined ? 1 : parseInteger(parsed.value.max_activations, 0, 10_000)
  if (maxActivations === null) {
    return fail(400, "max_activations must be an integer between 0 and 10000 (0 = unlimited)", { code: "invalid_max_activations" })
  }
  const count = parsed.value.count === undefined ? 1 : parseInteger(parsed.value.count, 1, 100)
  if (count === null) return fail(400, "count must be an integer between 1 and 100", { code: "invalid_count" })
  const expires = parseOptionalTime(parsed.value.expires_at)
  if (!expires.ok) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })
  const note = parsed.value.note === undefined || parsed.value.note === null ? null : cleanText(parsed.value.note, 200)

  const now = Date.now()
  const created: LicenseRow[] = []
  for (let index = 0; index < count; index++) {
    let inserted: LicenseRow | null = null
    for (let attempt = 0; attempt < 5 && inserted === null; attempt++) {
      const id = randomId("lic")
      const key = generateLicenseKey()
      try {
        await env.DB.prepare(
          `INSERT INTO licenses (id, project_id, key, plan, category, status, max_activations, expires_at, note, created_at, revoked_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, NULL, ?)`,
        )
          .bind(id, project.id, key, plan, category, maxActivations, expires.value, note, now, now)
          .run()
        inserted = {
          id,
          project_id: project.id,
          key,
          plan,
          category,
          status: "active",
          max_activations: maxActivations,
          expires_at: expires.value,
          note,
          created_at: now,
          revoked_at: null,
          updated_at: now,
        }
      } catch {
        inserted = null
      }
    }
    if (inserted === null) return fail(500, "could not generate unique license keys")
    created.push(inserted)
  }
  return json({ licenses: created.map((row) => licenseJson(row, 0)) }, 201)
}

async function updateLicense(env: Env, project: ProjectRow, licenseId: string, request: Request): Promise<Response> {
  const row = await ownedLicense(env, project, licenseId)
  if (row === null) return fail(404, "license not found", { code: "license_not_found" })
  const parsed = await readJson<{
    status?: unknown
    plan?: unknown
    category?: unknown
    max_activations?: unknown
    expires_at?: unknown
    note?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response

  let status = row.status
  let revokedAt = row.revoked_at
  if (parsed.value.status !== undefined) {
    if (parsed.value.status !== "active" && parsed.value.status !== "revoked") {
      return fail(400, "status must be active or revoked", { code: "invalid_status" })
    }
    status = parsed.value.status
    revokedAt = status === "revoked" ? Date.now() : null
  }
  const plan = parsed.value.plan === undefined ? row.plan : cleanText(parsed.value.plan, 40)
  if (!plan) return fail(400, "plan is required", { code: "invalid_plan" })
  const category = parsed.value.category === undefined ? row.category : parseCategory(parsed.value.category)
  if (category === null) return fail(400, "unknown license category", { code: "invalid_category" })
  const maxActivations =
    parsed.value.max_activations === undefined
      ? row.max_activations
      : parseInteger(parsed.value.max_activations, 0, 10_000)
  if (maxActivations === null) {
    return fail(400, "max_activations must be an integer between 0 and 10000 (0 = unlimited)", { code: "invalid_max_activations" })
  }
  let expiresAt = row.expires_at
  if (parsed.value.expires_at !== undefined) {
    const expires = parseOptionalTime(parsed.value.expires_at)
    if (!expires.ok) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })
    expiresAt = expires.value
  }
  const note =
    parsed.value.note === undefined
      ? row.note
      : parsed.value.note === null
        ? null
        : cleanText(parsed.value.note, 200)
  const now = Date.now()
  await env.DB.prepare(
    "UPDATE licenses SET status = ?, plan = ?, category = ?, max_activations = ?, expires_at = ?, note = ?, revoked_at = ?, updated_at = ? WHERE id = ? AND project_id = ?",
  )
    .bind(status, plan, category, maxActivations, expiresAt, note, revokedAt, now, row.id, project.id)
    .run()
  const updated: LicenseRow = {
    ...row,
    status,
    plan,
    category,
    max_activations: maxActivations,
    expires_at: expiresAt,
    note,
    revoked_at: revokedAt,
    updated_at: now,
  }
  return json({ license: licenseJson(updated, await activationCount(env, row.id)) })
}

async function deleteLicense(env: Env, project: ProjectRow, licenseId: string): Promise<Response> {
  const row = await ownedLicense(env, project, licenseId)
  if (row === null) return fail(404, "license not found", { code: "license_not_found" })
  await env.DB.batch([
    env.DB.prepare("DELETE FROM license_activations WHERE license_id = ?").bind(row.id),
    env.DB.prepare("DELETE FROM licenses WHERE id = ? AND project_id = ?").bind(row.id, project.id),
  ])
  return json({ ok: true })
}

async function resetLicense(env: Env, project: ProjectRow, licenseId: string): Promise<Response> {
  const row = await ownedLicense(env, project, licenseId)
  if (row === null) return fail(404, "license not found", { code: "license_not_found" })
  const result = await env.DB.prepare("DELETE FROM license_activations WHERE license_id = ? AND project_id = ?")
    .bind(row.id, project.id)
    .run()
  return json({ ok: true, deactivated: Number(result.meta?.changes ?? 0) > 0 })
}

async function listActivations(env: Env, project: ProjectRow, licenseId: string): Promise<Response> {
  const row = await ownedLicense(env, project, licenseId)
  if (row === null) return fail(404, "license not found", { code: "license_not_found" })
  const result = await env.DB.prepare(
    "SELECT id, license_id, project_id, device_id, device_name, created_at, last_seen_at FROM license_activations WHERE license_id = ? ORDER BY created_at DESC",
  )
    .bind(row.id)
    .all<ActivationRow>()
  return json({ activations: result.results })
}

// ---------- Usuarios finales (panel del desarrollador) ----------

function userJson(row: EndUserRow) {
  return {
    id: row.id,
    username: row.username ?? row.email,
    email: row.email,
    name: row.name,
    expires_at: row.expires_at ?? null,
    expired: userExpired(row),
    banned: Boolean(row.banned),
    created_at: row.created_at,
    last_login_at: row.last_login_at,
  }
}

async function listUsers(env: Env, project: ProjectRow): Promise<Response> {
  const result = await env.DB.prepare("SELECT * FROM end_users WHERE project_id = ? ORDER BY created_at DESC LIMIT 500")
    .bind(project.id)
    .all<EndUserRow>()
  return json({ users: result.results.map(userJson) })
}

async function createUser(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const parsed = await readJson<{
    username?: unknown
    email?: unknown
    password?: unknown
    name?: unknown
    expires_at?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response
  const rawEmail = normalizeEmail(parsed.value.email)
  const username = normalizeUsername(parsed.value.username ?? rawEmail ?? parsed.value.email)
  if (!username) return fail(400, "username is required", { code: "invalid_username" })
  const email = rawEmail ?? username
  if (typeof parsed.value.password !== "string") return fail(400, "password is required", { code: "password_required" })
  const problem = passwordProblem(parsed.value.password)
  if (problem !== null) return passwordFail(problem)
  const name = parsed.value.name === undefined || parsed.value.name === null ? null : cleanText(parsed.value.name, 80)
  const expires = parseOptionalTime(parsed.value.expires_at)
  if (!expires.ok) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })

  const existing = await env.DB.prepare("SELECT id FROM end_users WHERE project_id = ? AND (username = ? OR email = ?)")
    .bind(project.id, username, email)
    .first()
  if (existing !== null) return fail(409, "username already registered", { code: "username_taken" })

  const row: EndUserRow = {
    id: randomId("usr"),
    project_id: project.id,
    username,
    email,
    name,
    password_hash: await hashPassword(parsed.value.password),
    expires_at: expires.value,
    banned: 0,
    created_at: Date.now(),
    last_login_at: null,
  }
  await env.DB.prepare(
    "INSERT INTO end_users (id, project_id, username, email, name, password_hash, expires_at, banned, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, NULL)",
  )
    .bind(row.id, row.project_id, row.username, row.email, row.name, row.password_hash, row.expires_at, row.created_at)
    .run()
  return json({ user: userJson(row) }, 201)
}

async function ownedUser(env: Env, project: ProjectRow, userId: string): Promise<EndUserRow | null> {
  return await env.DB.prepare("SELECT * FROM end_users WHERE id = ? AND project_id = ?")
    .bind(userId, project.id)
    .first<EndUserRow>()
}

async function updateUser(env: Env, project: ProjectRow, userId: string, request: Request): Promise<Response> {
  const row = await ownedUser(env, project, userId)
  if (row === null) return fail(404, "user not found", { code: "user_not_found" })
  const parsed = await readJson<{
    banned?: unknown
    name?: unknown
    username?: unknown
    password?: unknown
    expires_at?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response
  let banned = row.banned
  if (parsed.value.banned !== undefined) {
    if (typeof parsed.value.banned !== "boolean") return fail(400, "banned must be a boolean", { code: "invalid_banned" })
    banned = parsed.value.banned ? 1 : 0
  }
  let name = row.name
  if (parsed.value.name !== undefined) {
    name = parsed.value.name === null ? null : cleanText(parsed.value.name, 80)
  }
  let username = row.username ?? row.email
  if (parsed.value.username !== undefined) {
    const next = normalizeUsername(parsed.value.username)
    if (!next) return fail(400, "username is required", { code: "invalid_username" })
    username = next
  }
  let expiresAt = row.expires_at ?? null
  if (parsed.value.expires_at !== undefined) {
    const expires = parseOptionalTime(parsed.value.expires_at)
    if (!expires.ok) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })
    expiresAt = expires.value
  }
  let passwordHash = row.password_hash
  if (parsed.value.password !== undefined) {
    if (typeof parsed.value.password !== "string") return fail(400, "password is required", { code: "password_required" })
    const problem = passwordProblem(parsed.value.password)
    if (problem !== null) return passwordFail(problem)
    passwordHash = await hashPassword(parsed.value.password)
  }
  if (parsed.value.username !== undefined) {
    const clash = await env.DB.prepare("SELECT id FROM end_users WHERE project_id = ? AND username = ? AND id != ?")
      .bind(project.id, username, row.id)
      .first()
    if (clash !== null) return fail(409, "username already registered", { code: "username_taken" })
  }
  const statements = [
    env.DB.prepare(
      "UPDATE end_users SET banned = ?, name = ?, username = ?, expires_at = ?, password_hash = ? WHERE id = ? AND project_id = ?",
    ).bind(banned, name, username, expiresAt, passwordHash, row.id, project.id),
  ]
  if (banned === 1 || expiresAt !== null || parsed.value.password !== undefined) {
    statements.push(env.DB.prepare("DELETE FROM user_sessions WHERE user_id = ?").bind(row.id))
  }
  await env.DB.batch(statements)
  return json({ user: userJson({ ...row, banned, name, username, expires_at: expiresAt, password_hash: passwordHash }) })
}

async function deleteUser(env: Env, project: ProjectRow, userId: string): Promise<Response> {
  const row = await ownedUser(env, project, userId)
  if (row === null) return fail(404, "user not found", { code: "user_not_found" })
  await env.DB.batch([
    env.DB.prepare("DELETE FROM user_sessions WHERE user_id = ?").bind(row.id),
    env.DB.prepare("DELETE FROM end_users WHERE id = ? AND project_id = ?").bind(row.id, project.id),
  ])
  return json({ ok: true })
}

// ---------- API de cliente (apps de los desarrolladores) ----------

function clientKey(request: Request): string | null {
  const header = request.headers.get("x-api-key")
  if (header !== null && header.trim().length > 0) return header.trim()
  const token = bearerToken(request)
  if (token && (token.startsWith("pk_") || token.startsWith("sk_"))) return token
  return null
}

async function projectFromKey(env: Env, request: Request): Promise<ProjectRow | null> {
  const key = clientKey(request)
  if (!key) return null
  if (key.startsWith("pk_")) {
    return await env.DB.prepare("SELECT * FROM projects WHERE public_key = ?").bind(key).first<ProjectRow>()
  }
  if (key.startsWith("sk_")) {
    const hash = await hashToken(key)
    return await env.DB.prepare("SELECT * FROM projects WHERE secret_hash = ?").bind(hash).first<ProjectRow>()
  }
  return null
}

/** Solo la clave secreta del proyecto (sk_) puede usar la API de servidor. */
async function secretProjectFromRequest(env: Env, request: Request): Promise<ProjectRow | null> {
  const key = clientKey(request)
  if (!key || !key.startsWith("sk_")) return null
  const hash = await hashToken(key)
  return await env.DB.prepare("SELECT * FROM projects WHERE secret_hash = ?").bind(hash).first<ProjectRow>()
}

function requireProject(project: ProjectRow | null): ProjectRow | Response {
  return project ?? fail(401, "invalid api key", { code: "invalid_api_key" })
}

async function issueUserSession(env: Env, user: EndUserRow, status = 200): Promise<Response> {
  if (userExpired(user)) return fail(403, "user account expired", { code: "user_expired" })
  if (user.banned) return fail(403, "user is banned", { code: "user_banned" })
  const token = `${USER_TOKEN_PREFIX}_${generateToken()}`
  const tokenHash = await hashToken(token)
  const now = Date.now()
  const expiresAt = now + ttlSeconds(env.USER_SESSION_TTL_SECONDS, DEFAULT_USER_TTL_SECONDS) * 1000
  await env.DB.prepare(
    "INSERT INTO user_sessions (token_hash, user_id, project_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?)",
  )
    .bind(tokenHash, user.id, user.project_id, now, expiresAt, now)
    .run()
  return json({ user: userJson(user), token, token_type: "Bearer", expires_at: expiresAt }, status)
}

async function endUserFromRequest(
  env: Env,
  request: Request,
  projectId: string,
): Promise<{ user: EndUserRow; tokenHash: string } | null> {
  const token = bearerToken(request)
  if (!token || !token.startsWith(`${USER_TOKEN_PREFIX}_`)) return null
  const tokenHash = await hashToken(token)
  const now = Date.now()
  const user = await env.DB.prepare(
    `SELECT end_users.*
     FROM user_sessions
     JOIN end_users ON end_users.id = user_sessions.user_id
     WHERE user_sessions.token_hash = ? AND user_sessions.expires_at > ?
       AND user_sessions.project_id = ? AND end_users.project_id = ?`,
  )
    .bind(tokenHash, now, projectId, projectId)
    .first<EndUserRow>()
  if (!user) return null
  await env.DB.prepare("UPDATE user_sessions SET last_seen_at = ? WHERE token_hash = ?").bind(now, tokenHash).run().catch(() => {})
  return { user, tokenHash }
}

async function clientPing(project: ProjectRow): Promise<Response> {
  return json({ ok: true, service: "craftauth", project: { id: project.id, name: project.name } })
}

async function clientRegister(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const limit = await rateLimit(env, `client-register:${project.id}:${clientIp(request)}`, 60, 60 * 60 * 1000)
  if (limit.limited) return tooManyAttempts(limit.retryAfter)
  const parsed = await readJson<{
    username?: unknown
    email?: unknown
    password?: unknown
    name?: unknown
    expires_at?: unknown
  }>(request)
  if (!parsed.ok) return parsed.response
  const rawEmail = normalizeEmail(parsed.value.email)
  const username = normalizeUsername(parsed.value.username ?? rawEmail ?? parsed.value.email)
  if (!username) return fail(400, "username is required", { code: "invalid_username" })
  const email = rawEmail ?? username
  if (typeof parsed.value.password !== "string") return fail(400, "password is required", { code: "password_required" })
  const problem = passwordProblem(parsed.value.password)
  if (problem !== null) return passwordFail(problem)
  const name = parsed.value.name === undefined || parsed.value.name === null ? null : cleanText(parsed.value.name, 80)
  const expires = parseOptionalTime(parsed.value.expires_at)
  if (!expires.ok) return fail(400, "invalid expires_at", { code: "invalid_expires_at" })

  const existing = await env.DB.prepare("SELECT id FROM end_users WHERE project_id = ? AND (username = ? OR email = ?)")
    .bind(project.id, username, email)
    .first()
  if (existing !== null) return fail(409, "username already registered", { code: "username_taken" })

  const user: EndUserRow = {
    id: randomId("usr"),
    project_id: project.id,
    username,
    email,
    name,
    password_hash: await hashPassword(parsed.value.password),
    expires_at: expires.value,
    banned: 0,
    created_at: Date.now(),
    last_login_at: null,
  }
  await env.DB.prepare(
    "INSERT INTO end_users (id, project_id, username, email, name, password_hash, expires_at, banned, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, NULL)",
  )
    .bind(user.id, user.project_id, user.username, user.email, user.name, user.password_hash, user.expires_at, user.created_at)
    .run()
  return await issueUserSession(env, user, 201)
}

async function clientLogin(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const parsed = await readJson<{ username?: unknown; email?: unknown; password?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const rawIdentifier = parsed.value.username ?? parsed.value.email
  const identifier = normalizeUsername(rawIdentifier) ?? normalizeUsername(String(rawIdentifier ?? "").trim())
  if (!identifier || typeof parsed.value.password !== "string") return fail(400, "username and password are required")
  const ipLimit = await rateLimit(env, `client-login:ip:${project.id}:${clientIp(request)}`, 60, 15 * 60 * 1000)
  if (ipLimit.limited) return tooManyAttempts(ipLimit.retryAfter)
  const loginKey = `client-login:user:${project.id}:${identifier}`
  const loginLimit = await rateLimit(env, loginKey, 10, 15 * 60 * 1000)
  if (loginLimit.limited) return tooManyAttempts(loginLimit.retryAfter)

  const user = await env.DB.prepare("SELECT * FROM end_users WHERE project_id = ? AND (username = ? OR lower(email) = ?)")
    .bind(project.id, identifier, identifier)
    .first<EndUserRow>()
  if (user === null || !(await verifyPassword(parsed.value.password, user.password_hash))) {
    return fail(401, "invalid username or password", { code: "invalid_credentials" })
  }
  if (user.banned) return fail(403, "user is banned", { code: "user_banned" })
  if (userExpired(user)) return fail(403, "user account expired", { code: "user_expired" })
  await clearRateLimit(env, loginKey)
  const now = Date.now()
  await env.DB.prepare("UPDATE end_users SET last_login_at = ? WHERE id = ?").bind(now, user.id).run()
  return await issueUserSession(env, { ...user, last_login_at: now })
}

async function clientMe(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const session = await endUserFromRequest(env, request, project.id)
  if (session === null) return fail(401, "unauthorized")
  if (session.user.banned) return fail(403, "user is banned", { code: "user_banned" })
  if (userExpired(session.user)) return fail(403, "user account expired", { code: "user_expired" })
  return json({ user: userJson(session.user) })
}

async function clientLogout(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const token = bearerToken(request)
  if (!token) return fail(401, "unauthorized")
  await env.DB.prepare("DELETE FROM user_sessions WHERE token_hash = ? AND project_id = ?")
    .bind(await hashToken(token), project.id)
    .run()
  return new Response(null, { status: 204 })
}

// Respuesta pública de licencia: no incluye la nota privada del panel del desarrollador.
function clientLicenseJson(row: LicenseRow, activations: number) {
  const { note: _note, ...license } = licenseJson(row, activations)
  return license
}

async function findProjectLicense(env: Env, project: ProjectRow, rawKey: unknown): Promise<LicenseRow | null> {
  const key = normalizeLicenseKey(rawKey)
  if (!key) return null
  return await env.DB.prepare("SELECT * FROM licenses WHERE project_id = ? AND key = ?")
    .bind(project.id, key)
    .first<LicenseRow>()
}

async function licenseValidate(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const parsed = await readJson<{ license_key?: unknown; device_id?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const deviceId = cleanText(parsed.value.device_id, 120) ?? "default"
  const license = await findProjectLicense(env, project, parsed.value.license_key)
  if (license === null) return json({ valid: false, reason: "not_found" })
  const state = licenseState(license)
  if (state !== "active") return json({ valid: false, reason: state, license: { id: license.id, plan: license.plan } })
  const activations = await activationCount(env, license.id)
  const activation = await env.DB.prepare("SELECT id, device_id, device_name, created_at, last_seen_at FROM license_activations WHERE license_id = ? AND device_id = ?")
    .bind(license.id, deviceId)
    .first<{ id: string; device_id: string; device_name: string | null; created_at: number; last_seen_at: number }>()
  return json({
    valid: true,
    license: clientLicenseJson(license, activations),
    activated: activation !== null,
    activation,
  })
}

async function licenseActivate(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const parsed = await readJson<{ license_key?: unknown; device_id?: unknown; device_name?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const license = await findProjectLicense(env, project, parsed.value.license_key)
  if (license === null) return fail(404, "license not found", { code: "license_not_found" })
  const state = licenseState(license)
  if (state !== "active") return fail(403, `license is ${state}`, { code: `license_${state}` })

  const deviceId = cleanText(parsed.value.device_id, 120) ?? "default"
  const deviceName = parsed.value.device_name === undefined || parsed.value.device_name === null ? null : cleanText(parsed.value.device_name, 120)
  const now = Date.now()
  const existing = await env.DB.prepare(
    "SELECT id, license_id, project_id, device_id, device_name, created_at, last_seen_at FROM license_activations WHERE license_id = ? AND device_id = ?",
  )
    .bind(license.id, deviceId)
    .first<ActivationRow>()
  if (existing !== null) {
    await env.DB.prepare("UPDATE license_activations SET last_seen_at = ?, device_name = COALESCE(?, device_name) WHERE id = ?")
      .bind(now, deviceName, existing.id)
      .run()
    return json({ valid: true, license: clientLicenseJson(license, await activationCount(env, license.id)), activation: { ...existing, last_seen_at: now, device_name: deviceName ?? existing.device_name } })
  }

  const activations = await activationCount(env, license.id)
  if (license.max_activations > 0 && activations >= license.max_activations) {
    return fail(409, "activation limit reached", {
      valid: false,
      code: "activation_limit",
      license: clientLicenseJson(license, activations),
    })
  }
  const activation: ActivationRow = {
    id: randomId("act"),
    license_id: license.id,
    project_id: project.id,
    device_id: deviceId,
    device_name: deviceName,
    created_at: now,
    last_seen_at: now,
  }
  await env.DB.prepare(
    "INSERT INTO license_activations (id, license_id, project_id, device_id, device_name, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(activation.id, activation.license_id, activation.project_id, activation.device_id, activation.device_name, now, now)
    .run()
  return json({ valid: true, license: clientLicenseJson(license, activations + 1), activation })
}

async function licenseDeactivate(env: Env, project: ProjectRow, request: Request): Promise<Response> {
  const parsed = await readJson<{ license_key?: unknown; device_id?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const license = await findProjectLicense(env, project, parsed.value.license_key)
  if (license === null) return fail(404, "license not found", { code: "license_not_found" })
  const deviceId = cleanText(parsed.value.device_id, 120) ?? "default"
  const result = await env.DB.prepare("DELETE FROM license_activations WHERE license_id = ? AND project_id = ? AND device_id = ?")
    .bind(license.id, project.id, deviceId)
    .run()
  return json({ ok: true, deactivated: Number(result.meta?.changes ?? 0) > 0 })
}

// ---------- Enrutador ----------

async function route(request: Request, url: URL, env: Env): Promise<Response> {
  const path = url.pathname
  const method = request.method

  if (path === "/health" && method === "GET") {
    return json({ ok: true, service: "craftauth", stage: env.STAGE ?? "unknown" })
  }

  // Cuenta de desarrollador
  if (path === "/v1/auth/register" && method === "POST") return await registerOwner(env, request)
  if (path === "/v1/auth/login" && method === "POST") return await loginOwner(env, request)

  if (path === "/v1/auth/logout" && method === "POST") {
    const session = await ownerFromRequest(env, request)
    if (session === null) return fail(401, "unauthorized")
    return await logoutOwner(env, session.tokenHash)
  }
  if (path === "/v1/auth/me" && method === "GET") {
    const session = await ownerFromRequest(env, request)
    if (session === null) return fail(401, "unauthorized")
    return json({ account: session.owner })
  }
  if (path === "/v1/auth/password" && method === "POST") {
    const session = await ownerFromRequest(env, request)
    if (session === null) return fail(401, "unauthorized")
    return await changeOwnerPassword(env, session.owner, session.tokenHash, request)
  }

  // API de cliente: se autentica con la clave del proyecto (x-api-key o Bearer pk_/sk_)
  if (path === "/v1/client/ping" && method === "GET") {
    const project = requireProject(await projectFromKey(env, request))
    if (project instanceof Response) return project
    return await clientPing(project)
  }
  if (path === "/v1/client/register" && method === "POST") {
    const project = requireProject(await projectFromKey(env, request))
    if (project instanceof Response) return project
    return await clientRegister(env, project, request)
  }
  if (path === "/v1/client/login" && method === "POST") {
    const project = requireProject(await projectFromKey(env, request))
    if (project instanceof Response) return project
    return await clientLogin(env, project, request)
  }
  if ((path === "/v1/client/me" || path === "/v1/client/logout") && (method === "GET" || method === "POST")) {
    const project = requireProject(await projectFromKey(env, request))
    if (project instanceof Response) return project
    if (path === "/v1/client/me") return method === "GET" ? await clientMe(env, project, request) : fail(405, "method not allowed")
    return await clientLogout(env, project, request)
  }
  if (path === "/v1/client/license/validate" && method === "POST") {
    const project = requireProject(await projectFromKey(env, request))
    if (project instanceof Response) return project
    return await licenseValidate(env, project, request)
  }
  if (path === "/v1/client/license/activate" && method === "POST") {
    const project = requireProject(await projectFromKey(env, request))
    if (project instanceof Response) return project
    return await licenseActivate(env, project, request)
  }
  if (path === "/v1/client/license/deactivate" && method === "POST") {
    const project = requireProject(await projectFromKey(env, request))
    if (project instanceof Response) return project
    return await licenseDeactivate(env, project, request)
  }

  // API de servidor: licencias y usuarios con la clave secreta del proyecto (sk_).
  // Nunca debe usarse en apps de escritorio, móviles o webs públicas.
  if (path.startsWith("/v1/server")) {
    const project = await secretProjectFromRequest(env, request)
    if (project === null) return fail(401, "invalid secret key", { code: "invalid_api_key" })

    if (path === "/v1/server/project" && method === "GET") {
      return json({ project: projectJson(project, await projectCounts(env, project.id)) })
    }
    if (path === "/v1/server/licenses" && method === "GET") return await listLicenses(env, project)
    if (path === "/v1/server/licenses" && method === "POST") return await createLicenses(env, project, request)

    const licenseMatch = /^\/v1\/server\/licenses\/([^/]+)$/.exec(path)
    if (licenseMatch !== null && (method === "PATCH" || method === "DELETE")) {
      const licenseId = decodeURIComponent(licenseMatch[1] ?? "")
      if (method === "PATCH") return await updateLicense(env, project, licenseId, request)
      return await deleteLicense(env, project, licenseId)
    }

    const activationsMatch = /^\/v1\/server\/licenses\/([^/]+)\/activations$/.exec(path)
    if (activationsMatch !== null && method === "GET") {
      return await listActivations(env, project, decodeURIComponent(activationsMatch[1] ?? ""))
    }

    const resetMatch = /^\/v1\/server\/licenses\/([^/]+)\/reset$/.exec(path)
    if (resetMatch !== null && method === "POST") {
      return await resetLicense(env, project, decodeURIComponent(resetMatch[1] ?? ""))
    }

    const usersMatch = /^\/v1\/server\/users$/.exec(path)
    if (usersMatch !== null) {
      if (method === "GET") return await listUsers(env, project)
      if (method === "POST") return await createUser(env, project, request)
    }

    const userMatch = /^\/v1\/server\/users\/([^/]+)$/.exec(path)
    if (userMatch !== null && (method === "PATCH" || method === "DELETE")) {
      const userId = decodeURIComponent(userMatch[1] ?? "")
      if (method === "PATCH") return await updateUser(env, project, userId, request)
      return await deleteUser(env, project, userId)
    }

    return fail(404, "not found")
  }

  // Panel del desarrollador (Bearer de sesión de dueño)
  if (path.startsWith("/v1/projects")) {
    const session = await ownerFromRequest(env, request)
    if (session === null) return fail(401, "unauthorized")
    const owner = session.owner

    if (path === "/v1/projects" && method === "GET") return await listProjects(env, owner)
    if (path === "/v1/projects" && method === "POST") return await createProject(env, owner, request)

    const projectMatch = /^\/v1\/projects\/([^/]+)$/.exec(path)
    if (projectMatch !== null) {
      const projectId = decodeURIComponent(projectMatch[1] ?? "")
      if (method === "GET") return await getProject(env, owner, projectId)
      if (method === "PATCH") return await renameProject(env, owner, projectId, request)
      if (method === "DELETE") return await deleteProject(env, owner, projectId)
    }

    const rotateMatch = /^\/v1\/projects\/([^/]+)\/rotate-secret$/.exec(path)
    if (rotateMatch !== null && method === "POST") {
      return await rotateSecret(env, owner, decodeURIComponent(rotateMatch[1] ?? ""))
    }

    const licensesMatch = /^\/v1\/projects\/([^/]+)\/licenses$/.exec(path)
    if (licensesMatch !== null) {
      const project = await ownedProject(env, owner, decodeURIComponent(licensesMatch[1] ?? ""))
      if (project === null) return fail(404, "project not found", { code: "project_not_found" })
      if (method === "GET") return await listLicenses(env, project)
      if (method === "POST") return await createLicenses(env, project, request)
    }

    const licenseMatch = /^\/v1\/projects\/([^/]+)\/licenses\/([^/]+)$/.exec(path)
    if (licenseMatch !== null && (method === "PATCH" || method === "DELETE")) {
      const project = await ownedProject(env, owner, decodeURIComponent(licenseMatch[1] ?? ""))
      if (project === null) return fail(404, "project not found", { code: "project_not_found" })
      const licenseId = decodeURIComponent(licenseMatch[2] ?? "")
      if (method === "PATCH") return await updateLicense(env, project, licenseId, request)
      return await deleteLicense(env, project, licenseId)
    }

    const activationsMatch = /^\/v1\/projects\/([^/]+)\/licenses\/([^/]+)\/activations$/.exec(path)
    if (activationsMatch !== null && method === "GET") {
      const project = await ownedProject(env, owner, decodeURIComponent(activationsMatch[1] ?? ""))
      if (project === null) return fail(404, "project not found", { code: "project_not_found" })
      return await listActivations(env, project, decodeURIComponent(activationsMatch[2] ?? ""))
    }

    const resetMatch = /^\/v1\/projects\/([^/]+)\/licenses\/([^/]+)\/reset$/.exec(path)
    if (resetMatch !== null && method === "POST") {
      const project = await ownedProject(env, owner, decodeURIComponent(resetMatch[1] ?? ""))
      if (project === null) return fail(404, "project not found", { code: "project_not_found" })
      return await resetLicense(env, project, decodeURIComponent(resetMatch[2] ?? ""))
    }

    const usersMatch = /^\/v1\/projects\/([^/]+)\/users$/.exec(path)
    if (usersMatch !== null) {
      const project = await ownedProject(env, owner, decodeURIComponent(usersMatch[1] ?? ""))
      if (project === null) return fail(404, "project not found", { code: "project_not_found" })
      if (method === "GET") return await listUsers(env, project)
      if (method === "POST") return await createUser(env, project, request)
    }

    const userMatch = /^\/v1\/projects\/([^/]+)\/users\/([^/]+)$/.exec(path)
    if (userMatch !== null && (method === "PATCH" || method === "DELETE")) {
      const project = await ownedProject(env, owner, decodeURIComponent(userMatch[1] ?? ""))
      if (project === null) return fail(404, "project not found", { code: "project_not_found" })
      const userId = decodeURIComponent(userMatch[2] ?? "")
      if (method === "PATCH") return await updateUser(env, project, userId, request)
      return await deleteUser(env, project, userId)
    }
  }

  return fail(404, "not found")
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders()
    cors["access-control-allow-headers"] = "Authorization, Content-Type, X-API-Key"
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
