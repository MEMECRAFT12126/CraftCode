// OAuth (authorization code, server-side) sign-in for the account API.
//
// Google is enabled by default; Discord is wired but inactive until
// OAUTH_DISCORD_CLIENT_ID is set (that is the feature flag). State and pending
// confirmations live in D1, so the client stays stateless and tokens are handed
// back to the dashboard via a URL fragment (never sent to servers in logs).
//
// Linking rule (per spec): auto-link only when the provider verified the email
// AND the destination local user is verified. Otherwise the flow stops at a
// confirmation step. A brand-new email (no local user) is created as an
// OAuth-only account without confirmation.

import { json, readJson } from "./http"
import { hashPassword } from "./password"
import { generateToken, hashToken } from "./token"

export interface OAuthEnv {
  readonly DB: D1Database
  readonly APP_ORIGIN?: string
  readonly TOKEN_TTL_SECONDS?: string
  readonly OAUTH_GOOGLE_CLIENT_ID?: string
  readonly OAUTH_GOOGLE_CLIENT_SECRET?: string
  readonly OAUTH_DISCORD_CLIENT_ID?: string
  readonly OAUTH_DISCORD_CLIENT_SECRET?: string
  readonly OAUTH_GITHUB_CLIENT_ID?: string
  readonly OAUTH_GITHUB_CLIENT_SECRET?: string
  readonly DISCORD_BOT_TOKEN?: string
  readonly DISCORD_GUILD_ID?: string
  readonly DISCORD_VERIFIED_ROLE_ID?: string
}

const DEFAULT_DISCORD_GUILD_ID = "1582045372056997930"
const DEFAULT_DISCORD_VERIFIED_ROLE_ID = "1582603481397723216"

export interface OAuthProfile {
  readonly subject: string
  readonly email: string
  readonly emailVerified: boolean
}

interface OAuthProvider {
  readonly id: string
  readonly authorize: (clientId: string, redirectUri: string, state: string) => string
  readonly exchange: (env: OAuthEnv, code: string, redirectUri: string) => Promise<string>
  readonly profile: (accessToken: string) => Promise<OAuthProfile>
}

type LinkDecision = "auto-link" | "create" | "confirm"

const DEFAULT_TTL_SECONDS = 90 * 24 * 60 * 60
const STATE_TTL_MS = 15 * 60 * 1000
const PENDING_TTL_MS = 10 * 60 * 1000

function tokenTtlSeconds(env: OAuthEnv): number {
  const parsed = Number(env.TOKEN_TTL_SECONDS)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TTL_SECONDS
}

function form(fields: Record<string, string>): string {
  return Object.entries(fields)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&")
}

const google: OAuthProvider = {
  id: "google",
  authorize: (clientId, redirectUri, state) =>
    `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
    }).toString()}`,
  exchange: async (env, code, redirectUri) => {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form({
        client_id: env.OAUTH_GOOGLE_CLIENT_ID ?? "",
        client_secret: env.OAUTH_GOOGLE_CLIENT_SECRET ?? "",
        code,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    })
    if (!response.ok) throw new Error(`Google token exchange failed: ${response.status}`)
    const data = (await response.json()) as { access_token?: string }
    if (!data.access_token) throw new Error("Google token exchange returned no access_token")
    return data.access_token
  },
  profile: async (accessToken) => {
    const response = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { authorization: `Bearer ${accessToken}` },
    })
    if (!response.ok) throw new Error(`Google userinfo failed: ${response.status}`)
    const data = (await response.json()) as { sub?: string; email?: string; email_verified?: boolean }
    if (!data.sub || !data.email) throw new Error("Google profile missing sub or email")
    return { subject: data.sub, email: data.email, emailVerified: data.email_verified === true }
  },
}

const discord: OAuthProvider = {
  id: "discord",
  authorize: (clientId, redirectUri, state) =>
    `https://discord.com/oauth2/authorize?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "identify email",
      state,
    }).toString()}`,
  exchange: async (env, code, redirectUri) => {
    const response = await fetch("https://discord.com/api/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form({
        client_id: env.OAUTH_DISCORD_CLIENT_ID ?? "",
        client_secret: env.OAUTH_DISCORD_CLIENT_SECRET ?? "",
        code,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    })
    if (!response.ok) throw new Error(`Discord token exchange failed: ${response.status}`)
    const data = (await response.json()) as { access_token?: string }
    if (!data.access_token) throw new Error("Discord token exchange returned no access_token")
    return data.access_token
  },
  profile: async (accessToken) => {
    const response = await fetch("https://discord.com/api/users/@me", {
      headers: { authorization: `Bearer ${accessToken}` },
    })
    if (!response.ok) throw new Error(`Discord profile failed: ${response.status}`)
    const data = (await response.json()) as { id?: string; email?: string | null; verified?: boolean }
    if (!data.id) throw new Error("Discord profile missing id")
    if (!data.email) throw new Error("Discord profile returned no email")
    return { subject: data.id, email: data.email, emailVerified: data.verified === true }
  },
}

const github: OAuthProvider = {
  id: "github",
  authorize: (clientId, redirectUri, state) =>
    `https://github.com/login/oauth/authorize?${new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "read:user user:email",
      state,
    }).toString()}`,
  exchange: async (env, code, redirectUri) => {
    const response = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: form({
        client_id: env.OAUTH_GITHUB_CLIENT_ID ?? "",
        client_secret: env.OAUTH_GITHUB_CLIENT_SECRET ?? "",
        code,
        redirect_uri: redirectUri,
      }),
    })
    if (!response.ok) throw new Error(`GitHub token exchange failed: ${response.status}`)
    const data = (await response.json()) as { access_token?: string }
    if (!data.access_token) throw new Error("GitHub token exchange returned no access_token")
    return data.access_token
  },
  profile: async (accessToken) => {
    const headers = {
      authorization: `Bearer ${accessToken}`,
      accept: "application/vnd.github+json",
      "user-agent": "CraftCode",
    }
    const response = await fetch("https://api.github.com/user", { headers })
    if (!response.ok) throw new Error(`GitHub profile failed: ${response.status}`)
    const data = (await response.json()) as { id?: number; email?: string | null }
    if (!data.id) throw new Error("GitHub profile missing id")
    let email = data.email ?? null
    let verified = false
    const emailsRes = await fetch("https://api.github.com/user/emails", { headers })
    if (emailsRes.ok) {
      const emails = (await emailsRes.json()) as Array<{ email?: string; primary?: boolean; verified?: boolean }>
      const primary = emails.find((item) => item.primary && item.verified) ?? emails.find((item) => item.verified)
      if (primary?.email) {
        email = primary.email
        verified = true
      }
    }
    if (!email) throw new Error("GitHub profile returned no email")
    return { subject: String(data.id), email, emailVerified: verified }
  },
}

/** Returns the member roles with the verified role, or null when it is already present. */
export function addVerifiedRole(existingRoles: readonly string[], roleId: string): string[] | null {
  if (existingRoles.includes(roleId)) return null
  return [...new Set([...existingRoles, roleId])]
}

// Signing in with Discord links the account and verifies the member in the guild when
// the bot token is configured. Failures never block the sign-in.
async function ensureDiscordVerified(env: OAuthEnv, discordUserId: string): Promise<void> {
  const botToken = env.DISCORD_BOT_TOKEN
  if (!botToken) return
  const guildId = env.DISCORD_GUILD_ID || DEFAULT_DISCORD_GUILD_ID
  const roleId = env.DISCORD_VERIFIED_ROLE_ID || DEFAULT_DISCORD_VERIFIED_ROLE_ID
  try {
    const memberRes = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members/${discordUserId}`, {
      headers: { authorization: `Bot ${botToken}` },
    })
    if (memberRes.status === 404) return
    if (!memberRes.ok) throw new Error(`Discord member fetch failed: ${memberRes.status}`)
    const member = (await memberRes.json()) as { roles?: unknown }
    const existing = Array.isArray(member.roles) ? member.roles.filter((role): role is string => typeof role === "string") : []
    const next = addVerifiedRole(existing, roleId)
    if (!next) return
    const patchRes = await fetch(`https://discord.com/api/v10/guilds/${guildId}/members/${discordUserId}`, {
      method: "PATCH",
      headers: { authorization: `Bot ${botToken}`, "content-type": "application/json" },
      body: JSON.stringify({ roles: next }),
    })
    if (!patchRes.ok) throw new Error(`Discord role assignment failed: ${patchRes.status}`)
  } catch (error) {
    console.warn("Discord auto-verification failed", error instanceof Error ? error.message : String(error))
  }
}

type OAuthMode = "desktop" | "web"

type StateInfo = { provider: string; linkUserId?: string; mode?: OAuthMode }

async function oauthComplete(
  env: OAuthEnv,
  providerId: string,
  subject: string,
  userId: string,
  request: Request,
  mode?: OAuthMode,
): Promise<Response> {
  if (providerId === "discord") await ensureDiscordVerified(env, subject)
  const token = await issueSessionToken(env, userId, request)
  return redirectToApp(env, token, null, mode)
}

/** Providers whose credentials are configured (Discord and GitHub require id + secret). */
export function enabledProviders(env: OAuthEnv): Record<string, OAuthProvider> {
  const result: Record<string, OAuthProvider> = {}
  if (env.OAUTH_GOOGLE_CLIENT_ID) result.google = google
  // Discord needs the secret too: a client ID alone cannot exchange the code.
  if (env.OAUTH_DISCORD_CLIENT_ID && env.OAUTH_DISCORD_CLIENT_SECRET) result.discord = discord
  if (env.OAUTH_GITHUB_CLIENT_ID && env.OAUTH_GITHUB_CLIENT_SECRET) result.github = github
  return result
}

// Pure decision for linking/creating/confirming. Exported so it can be unit tested
// without D1 or network.
export function decideLink(
  profile: OAuthProfile,
  existing: { id: string; email_verified: number } | null,
): LinkDecision {
  if (!profile.emailVerified) return "confirm"
  if (!existing) return "create"
  if (existing.email_verified === 1) return "auto-link"
  return "confirm"
}

function encodeStateExtra(extra: { linkUserId?: string; mode?: OAuthMode }): string {
  const payload: Record<string, string> = {}
  if (extra.linkUserId) payload.u = extra.linkUserId
  if (extra.mode) payload.m = extra.mode
  if (Object.keys(payload).length === 0) return ""
  return "." + btoa(JSON.stringify(payload)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function decodeStateExtra(state: string): { linkUserId?: string; mode?: OAuthMode } {
  const dot = state.indexOf(".")
  if (dot < 0) return {}
  try {
    let part = state.slice(dot + 1).replace(/-/g, "+").replace(/_/g, "/")
    while (part.length % 4 !== 0) part += "="
    const data = JSON.parse(atob(part)) as { u?: unknown; m?: unknown }
    return {
      linkUserId: typeof data.u === "string" ? data.u : undefined,
      mode: data.m === "desktop" || data.m === "web" ? data.m : undefined,
    }
  } catch {
    return {}
  }
}

async function createState(
  env: OAuthEnv,
  provider: string,
  extra: { linkUserId?: string; mode?: OAuthMode } = {},
): Promise<string> {
  const state = generateToken() + encodeStateExtra(extra)
  const now = Date.now()
  await env.DB.prepare("INSERT INTO oauth_states (state, provider, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .bind(state, provider, now, now + STATE_TTL_MS)
    .run()
  return state
}

async function consumeState(env: OAuthEnv, state: string): Promise<StateInfo | null> {
  const row = await env.DB.prepare("SELECT provider, expires_at FROM oauth_states WHERE state = ?")
    .bind(state)
    .first<{ provider: string; expires_at: number }>()
  if (!row) return null
  await env.DB.prepare("DELETE FROM oauth_states WHERE state = ?").bind(state).run()
  if (row.expires_at < Date.now()) return null
  return { provider: row.provider, ...decodeStateExtra(state) }
}

async function linkAccount(env: OAuthEnv, provider: string, providerUserId: string, userId: string): Promise<void> {
  await env.DB.prepare(
    "INSERT INTO oauth_accounts (provider, provider_user_id, user_id, created_at) VALUES (?, ?, ?, ?)",
  )
    .bind(provider, providerUserId, userId, Date.now())
    .run()
}

async function createOAuthUser(env: OAuthEnv, email: string): Promise<string> {
  const userId = crypto.randomUUID()
  // OAuth-only account: password_hash holds a hash of a random secret nobody knows,
  // so password login can never succeed for this row (schema stays NOT NULL, FKs intact).
  const passwordHash = await hashPassword(randomSecret())
  await env.DB.prepare("INSERT INTO users (id, email, password_hash, email_verified, created_at) VALUES (?, ?, ?, 1, ?)")
    .bind(userId, email, passwordHash, Date.now())
    .run()
  return userId
}

function randomSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return binary
}

export async function issueSessionToken(env: OAuthEnv, userId: string, request?: Request): Promise<string> {
  const token = generateToken()
  const tokenHash = await hashToken(token)
  const now = Date.now()
  const expiresAt = now + tokenTtlSeconds(env) * 1000
  const ip = request?.headers.get("cf-connecting-ip") ?? request?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null
  const userAgent = request?.headers.get("user-agent")?.slice(0, 200) ?? null
  await env.DB.prepare(
    "INSERT INTO auth_sessions (token_hash, user_id, created_at, expires_at, session_id, user_agent, ip, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(tokenHash, userId, now, expiresAt, crypto.randomUUID(), userAgent, ip, now)
    .run()
  return token
}

function redirectToApp(
  env: OAuthEnv,
  token: string | null,
  confirmNonce: string | null,
  mode?: OAuthMode,
): Response {
  const origin = env.APP_ORIGIN
  if (!origin) return new Response("APP_ORIGIN is not configured", { status: 500 })
  const params = new URLSearchParams()
  if (token) params.set("auth", token)
  else if (confirmNonce) params.set("auth_confirm", confirmNonce)
  const query =
    mode === "desktop"
      ? `?return=${encodeURIComponent("opencode://account/auth")}`
      : mode === "web"
        ? "?handoff=web"
        : ""
  return Response.redirect(`${origin.replace(/\/$/, "")}/dashboard${query}#${params.toString()}`, 302)
}

function redirectWithOAuthError(env: OAuthEnv, code: string): Response {
  const origin = env.APP_ORIGIN
  if (origin) return Response.redirect(`${origin.replace(/\/$/, "")}/dashboard#auth_error=${encodeURIComponent(code)}`, 302)
  return new Response(`Sign-in failed (${code}). Return to the app and try again.`, {
    status: 400,
    headers: { "content-type": "text/plain; charset=utf-8" },
  })
}

function providerClientId(env: OAuthEnv, providerId: string): string {
  if (providerId === "google") return env.OAUTH_GOOGLE_CLIENT_ID ?? ""
  if (providerId === "discord") return env.OAUTH_DISCORD_CLIENT_ID ?? ""
  if (providerId === "github") return env.OAUTH_GITHUB_CLIENT_ID ?? ""
  return ""
}

export async function handleOAuthStart(request: Request, env: OAuthEnv, providerId: string): Promise<Response> {
  const provider = enabledProviders(env)[providerId]
  if (!provider) return new Response("Unknown or disabled provider", { status: 404 })
  const url = new URL(request.url)
  const returnParam = url.searchParams.get("return")
  const mode: OAuthMode | undefined = returnParam?.startsWith("opencode://account/auth")
    ? "desktop"
    : url.searchParams.get("handoff") === "web"
      ? "web"
      : undefined
  const state = await createState(env, providerId, { mode })
  const redirectUri = url.origin + `/auth/${providerId}/callback`
  return Response.redirect(provider.authorize(providerClientId(env, providerId), redirectUri, state), 302)
}

/** URL de autorización para vincular un proveedor a una cuenta ya iniciada. */
export async function oauthLinkUrl(
  request: Request,
  env: OAuthEnv,
  providerId: string,
  userId: string,
): Promise<string | null> {
  const provider = enabledProviders(env)[providerId]
  if (!provider) return null
  const url = new URL(request.url)
  const mode: OAuthMode = url.searchParams.get("mode") === "desktop" ? "desktop" : "web"
  const state = await createState(env, providerId, { linkUserId: userId, mode })
  const redirectUri = url.origin + `/auth/${providerId}/callback`
  return provider.authorize(providerClientId(env, providerId), redirectUri, state)
}

export async function handleOAuthCallback(request: Request, env: OAuthEnv, providerId: string): Promise<Response> {
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  if (!code || !state) return redirectWithOAuthError(env, "missing_params")

  const stateInfo = await consumeState(env, state)
  if (stateInfo === null) return redirectWithOAuthError(env, "invalid_state")
  if (stateInfo.provider !== providerId) return redirectWithOAuthError(env, "state_mismatch")

  const provider = enabledProviders(env)[providerId]
  if (!provider) return redirectWithOAuthError(env, "disabled_provider")

  const redirectUri = new URL(request.url).origin + `/auth/${providerId}/callback`
  try {
    const accessToken = await provider.exchange(env, code, redirectUri)
    const profile = await provider.profile(accessToken)

    // Vinculación desde Configuración → Cuenta: añade el proveedor a la cuenta ya iniciada.
    if (stateInfo.linkUserId) {
      const target = await env.DB.prepare("SELECT id, email FROM users WHERE id = ?")
        .bind(stateInfo.linkUserId)
        .first<{ id: string; email: string }>()
      if (!target) return redirectWithOAuthError(env, "link_user_missing")
      const existingLink = await env.DB.prepare("SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?")
        .bind(providerId, profile.subject)
        .first<{ user_id: string }>()
      if (existingLink && existingLink.user_id !== target.id) return redirectWithOAuthError(env, "already_linked")
      if (!existingLink) await linkAccount(env, providerId, profile.subject, target.id)
      if (providerId === "discord") await ensureDiscordVerified(env, profile.subject)
      const token = await issueSessionToken(env, target.id, request)
      return redirectToApp(env, token, null, stateInfo.mode)
    }

    const linked = await env.DB.prepare("SELECT user_id FROM oauth_accounts WHERE provider = ? AND provider_user_id = ?")
      .bind(providerId, profile.subject)
      .first<{ user_id: string }>()
    if (linked) {
      const user = await env.DB.prepare("SELECT id, email FROM users WHERE id = ?").bind(linked.user_id).first<{ id: string; email: string }>()
      if (!user) return new Response("Linked user not found", { status: 500 })
      return await oauthComplete(env, providerId, profile.subject, user.id, request, stateInfo.mode)
    }

    const existing = await env.DB.prepare("SELECT id, email_verified FROM users WHERE email = ?")
      .bind(profile.email)
      .first<{ id: string; email_verified: number }>()

    const decision = decideLink(profile, existing ?? null)
    if (decision === "create") {
      const userId = await createOAuthUser(env, profile.email)
      await linkAccount(env, providerId, profile.subject, userId)
      return await oauthComplete(env, providerId, profile.subject, userId, request, stateInfo.mode)
    }

    if (decision === "auto-link") {
      await linkAccount(env, providerId, profile.subject, existing!.id)
      return await oauthComplete(env, providerId, profile.subject, existing!.id, request, stateInfo.mode)
    }

    // Confirmation required: stash the pending attempt, hand the dashboard a nonce.
    const nonce = generateToken()
    await env.DB.prepare(
      "INSERT INTO oauth_pending (nonce, provider, provider_user_id, email, email_verified, target_user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(
        nonce,
        providerId,
        profile.subject,
        profile.email,
        profile.emailVerified ? 1 : 0,
        existing?.id ?? null,
        Date.now(),
        Date.now() + PENDING_TTL_MS,
      )
      .run()
    return redirectToApp(env, null, nonce)
  } catch (error) {
    return redirectWithOAuthError(env, "provider_error")
  }
}

export async function handleOAuthConfirm(request: Request, env: OAuthEnv): Promise<Response> {
  const parsed = await readJson<{ nonce?: unknown }>(request)
  if (!parsed.ok) return parsed.response
  const body = parsed.value
  const nonce = typeof body.nonce === "string" ? body.nonce : ""
  if (!nonce) return new Response("nonce is required", { status: 400 })

  const pending = await env.DB.prepare(
    "SELECT provider, provider_user_id, target_user_id, email, email_verified, expires_at FROM oauth_pending WHERE nonce = ?",
  )
    .bind(nonce)
    .first<{
      provider: string
      provider_user_id: string
      target_user_id: string | null
      email: string
      email_verified: number
      expires_at: number
    }>()
  if (!pending) return new Response("Invalid or expired confirmation", { status: 400 })
  if (pending.expires_at < Date.now()) {
    await env.DB.prepare("DELETE FROM oauth_pending WHERE nonce = ?").bind(nonce).run()
    return new Response("Confirmation expired", { status: 400 })
  }
  // Single use.
  await env.DB.prepare("DELETE FROM oauth_pending WHERE nonce = ?").bind(nonce).run()

  if (!pending.target_user_id) return new Response("Confirmation missing target user", { status: 400 })
  await linkAccount(env, pending.provider, pending.provider_user_id, pending.target_user_id)

  const user = await env.DB.prepare("SELECT id, email FROM users WHERE id = ?").bind(pending.target_user_id).first<{ id: string; email: string }>()
  if (!user) return new Response("Target user not found", { status: 500 })
  if (pending.provider === "discord") await ensureDiscordVerified(env, pending.provider_user_id)
  const token = await issueSessionToken(env, user.id, request)
  return json({ token, token_type: "Bearer", user: { id: user.id, email: user.email } })
}

export function listProviders(env: OAuthEnv): Array<{ id: string; name: string }> {
  const enabled = enabledProviders(env)
  const names: Record<string, string> = { google: "Google", discord: "Discord", github: "GitHub" }
  return Object.keys(enabled).map((id) => ({ id, name: names[id] ?? id }))
}
