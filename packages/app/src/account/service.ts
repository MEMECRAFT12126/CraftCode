import { createStore } from "solid-js/store"
import { Option, Schema } from "effect"
import type { Platform } from "@/runtime/platform/platform"

// En local se puede apuntar a otra API con VITE_ACCOUNT_API_URL; sin ella usa producción.
const configuredAccountApiUrl = `${import.meta.env?.VITE_ACCOUNT_API_URL ?? ""}`

export const ACCOUNT_API_URL = (
  configuredAccountApiUrl.length > 0
    ? configuredAccountApiUrl
    : "https://craftcode-account-api-production.bddjf00.workers.dev"
).replace(/\/+$/, "")

const DASHBOARD_URL = "https://craftcode-website.pages.dev/dashboard"

const TOKEN_KEY = "craftcode_account_token"

const LEGACY_USER_KEY = "craftcode_account_user"

const USER_CACHE_KEY = "craftcode_account_user_cache"

export type AccountUserPlan = {
  id: string
  name: string
  daily_seconds?: number
  expires_at?: number | null
}

export type AccountUser = { id: string; email: string; providers?: string[]; plan?: AccountUserPlan }

export type AccountSession = {
  id: string
  created_at: number
  expires_at: number
  last_seen_at: number
  user_agent: string | null
  ip: string | null
  current: boolean
}

export type Streak = {
  current: number
  longest: number
  checkedIn: boolean
  day: string
}

export type Announcement = {
  id: number
  message: string
  created_at: number
}

export type AccountCloud = {
  usedBytes: number
  limitBytes: number
  percent: number
  sessions: number
  messages: number
}

export type CloudSession = {
  deviceId: string
  sessionId: string
  title: string
  directory: string
  timeUpdated: number
  deviceName: string
  messages: number
  bytes: number
  shared: boolean
}

export type TeamMember = { userId: string; email: string; role: string }

export type TeamSession = {
  deviceId: string
  sessionId: string
  title: string
  directory: string
  timeUpdated: number
  sharedByEmail: string
  ownerEmail: string
  messageCount: number
  bytes: number
}

export type AccountTeam = {
  id: string
  name: string
  ownerId: string
  viewerRole: string
  maxMembers: number
  members: TeamMember[]
  sessions: TeamSession[]
  usedBytes: number
  limitBytes: number
  percent: number
}

export type TeamMessage = { messageId: string; role: string; timeCreated: number; text: string }

export type AccountLicenseRedeem = {
  ok: boolean
  plan?: { id: string; name: string }
  expires_at: number | null
  uses_left: number | null
}

export type SyncStatus = {
  running: boolean
  lastSyncAt?: number
  lastSyncSessions?: number
  lastSyncMessages?: number
  error?: string
}

/** Tiempo de trabajo diario con los modelos incluidos. Básico tiene 5 h; Pro es ilimitado. */
export type AccountUsage = {
  day: string
  plan: AccountUserPlan | null
  unlimited: boolean
  /** 0 cuando el plan es ilimitado. */
  limitSeconds: number
  usedSeconds: number
  /** null cuando el plan es ilimitado. */
  remainingSeconds: number | null
  resetsInSeconds: number
}

export type AccountState = {
  status: "anonymous" | "loading" | "signedIn" | "error"
  user: AccountUser | null
  token: string | null
  error: string | null
  sync: SyncStatus | null
  streak: Streak | null
  usage: AccountUsage | null
  maintenance: boolean
  maintenanceMessage: string
  /** Last admin "Actualizar" signal; a newer value than the last seen one means a new version was published. */
  updateAt: number
  /** True while the admin update is running; the gate shows "Estamos actualizando…" instead of maintenance. */
  updating: boolean
  /** Latest global message sent from the admin panel; null when there is none. */
  announcement: Announcement | null
}

const AccountUserPlanSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  daily_seconds: Schema.optional(Schema.Number),
  expires_at: Schema.optional(Schema.NullOr(Schema.Number)),
})

const AccountUserSchema = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  providers: Schema.optional(Schema.Array(Schema.String)),
  plan: Schema.optional(AccountUserPlanSchema),
})

const decodeCachedUser = Schema.decodeUnknownOption(AccountUserSchema)

const UsageSchema = Schema.Struct({
  day: Schema.String,
  plan: Schema.optional(Schema.NullOr(AccountUserPlanSchema)),
  unlimited: Schema.optional(Schema.Boolean),
  limit_seconds: Schema.optional(Schema.NullOr(Schema.Number)),
  used_seconds: Schema.Number,
  remaining_seconds: Schema.optional(Schema.NullOr(Schema.Number)),
  resets_in_seconds: Schema.optional(Schema.Number),
})

const decodeUsage = Schema.decodeUnknownOption(UsageSchema)

type UsagePayload = typeof UsageSchema.Type

const AnnouncementSchema = Schema.Struct({
  id: Schema.Number,
  message: Schema.String,
  created_at: Schema.optional(Schema.Number),
})

const StatusSchema = Schema.Struct({
  maintenance: Schema.optional(Schema.Boolean),
  message: Schema.optional(Schema.NullOr(Schema.String)),
  update_at: Schema.optional(Schema.Number),
  updating: Schema.optional(Schema.Boolean),
  announcement: Schema.optional(Schema.NullOr(AnnouncementSchema)),
})

const decodeStatus = Schema.decodeUnknownOption(StatusSchema)

const LinkResponseSchema = Schema.Struct({
  url: Schema.optional(Schema.String),
})

const decodeLinkResponse = Schema.decodeUnknownOption(LinkResponseSchema)

const RedeemResponseSchema = Schema.Struct({
  ok: Schema.optional(Schema.Boolean),
  plan: Schema.optional(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
    }),
  ),
  expires_at: Schema.optional(Schema.NullOr(Schema.Number)),
  uses_left: Schema.optional(Schema.NullOr(Schema.Number)),
})

const decodeRedeemResponse = Schema.decodeUnknownOption(RedeemResponseSchema)

// The session persists on this device after the first sign-in, so reopening the
// app does not ask for the email and password again. Signing out clears it.
localStorage.removeItem(LEGACY_USER_KEY)

function readCachedUser(): AccountUser | null {
  try {
    const parsed = Option.getOrNull(decodeCachedUser(JSON.parse(localStorage.getItem(USER_CACHE_KEY) ?? "null")))

    if (!parsed) return null

    const user: AccountUser = { id: parsed.id, email: parsed.email }

    if (parsed.providers) user.providers = [...parsed.providers]

    if (parsed.plan) user.plan = { ...parsed.plan }

    return user
  } catch {
    return null
  }
}

const initialToken = localStorage.getItem(TOKEN_KEY)

const initialUser = initialToken ? readCachedUser() : null

const [state, setState] = createStore<AccountState>({
  status: initialToken ? "loading" : "anonymous",
  user: initialUser,
  token: initialToken,
  error: null,
  sync: null,
  streak: null,
  usage: null,
  maintenance: false,
  maintenanceMessage: "",
  updateAt: 0,
  updating: false,
  announcement: null,
})

function setSession(token: string, user: AccountUser) {
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_CACHE_KEY, JSON.stringify(user))
  setState({ status: "signedIn", token, user, error: null })
}

function clear() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_CACHE_KEY)
  setState({ status: "anonymous", user: null, token: null, error: null, sync: null, streak: null, usage: null })
}

function startPresence(platform: Platform) {
  // Discord RPC turns on automatically for the signed-in user (they can turn it off in Settings).
  void platform.discordPresence?.setSession("CraftCode").catch(() => {})
}

export class AccountRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
    message: string,
  ) {
    super(message)
    this.name = "AccountRequestError"
  }
}

type TeamMemberPayload = {
  readonly user_id?: unknown
  readonly email?: unknown
  readonly role?: unknown
}

type TeamSessionPayload = {
  readonly device_id?: unknown
  readonly session_id?: unknown
  readonly title?: unknown
  readonly directory?: unknown
  readonly time_updated?: unknown
  readonly shared_by_email?: unknown
  readonly owner_email?: unknown
  readonly message_count?: unknown
  readonly bytes?: unknown
}

type TeamPayload = {
  readonly id?: unknown
  readonly name?: unknown
  readonly owner_id?: unknown
  readonly viewer_role?: unknown
  readonly max_members?: unknown
  readonly cloud?: { readonly used_bytes?: unknown; readonly limit_bytes?: unknown; readonly percent?: unknown }
  readonly members?: ReadonlyArray<TeamMemberPayload>
  readonly sessions?: ReadonlyArray<TeamSessionPayload>
}

function mapTeam(raw: TeamPayload | null | undefined): AccountTeam | null {
  if (!raw) return null

  const cloud = raw.cloud ?? {}

  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? ""),
    ownerId: String(raw.owner_id ?? ""),
    viewerRole: String(raw.viewer_role ?? "member"),
    maxMembers: Number(raw.max_members ?? 4),
    members: Array.isArray(raw.members)
      ? raw.members.map((m) => ({ userId: String(m.user_id ?? ""), email: String(m.email ?? ""), role: String(m.role ?? "member") }))
      : [],
    sessions: Array.isArray(raw.sessions)
      ? raw.sessions.map((r) => ({
          deviceId: String(r.device_id ?? ""),
          sessionId: String(r.session_id ?? ""),
          title: String(r.title ?? ""),
          directory: String(r.directory ?? ""),
          timeUpdated: Number(r.time_updated ?? 0),
          sharedByEmail: String(r.shared_by_email ?? ""),
          ownerEmail: String(r.owner_email ?? ""),
          messageCount: Number(r.message_count ?? 0),
          bytes: Number(r.bytes ?? 0),
        }))
      : [],
    usedBytes: Number(cloud.used_bytes ?? 0),
    limitBytes: Number(cloud.limit_bytes ?? 0),
    percent: Number(cloud.percent ?? 0),
  }
}

async function request(path: string, options: RequestInit = {}, tokenOverride?: string) {
  const token = tokenOverride ?? state.token

  const headers = new Headers()

  if (token) headers.set("authorization", `Bearer ${token}`)

  headers.set("content-type", "application/json")

  for (const [key, value] of new Headers(options.headers)) headers.set(key, value)

  const response = await fetch(`${ACCOUNT_API_URL}${path}`, {
    ...options,
    headers,
  })

  const data = await response.json().catch(() => null)

  // A request made with an explicit token (a deep link or a fresh login) must not erase the saved session when that
  // token is rejected; the caller decides what to do with the failure.
  if (response.status === 401 && path !== "/auth/login" && path !== "/auth/register" && !tokenOverride) {
    clear()
    throw new AccountRequestError(401, data?.code, "unauthorized")
  }

  if (response.status === 503 && data?.code === "maintenance") {
    const message = data?.error
    setState({ maintenance: true, maintenanceMessage: message === undefined || message === null ? "" : String(message) })
  }

  if (!response.ok) {
    throw new AccountRequestError(response.status, data?.code, data?.error ?? "request failed")
  }

  return data
}

function localTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

async function checkStreak() {
  if (!state.token) return null

  try {
    // The streak day uses the member's local timezone so it changes at local midnight.
    const data = await request("/streak/checkin", {
      method: "POST",
      body: JSON.stringify({ timezone: localTimezone() }),
    })

    const streak = data?.streak ?? null
    setState({ streak })

    return streak
  } catch {
    return null
  }
}

function parseUsage(usage: UsagePayload | null): AccountUsage | null {
  if (!usage) return null

  // El servidor manda limit_seconds y remaining_seconds en null cuando el plan es ilimitado.
  const unlimited = usage.unlimited === true || usage.limit_seconds === null || usage.limit_seconds === undefined
  const usedSeconds = Math.max(0, usage.used_seconds)
  const limitSeconds = unlimited ? 0 : Math.max(0, usage.limit_seconds ?? 0)

  const remainingSeconds = unlimited
    ? null
    : Math.max(0, usage.remaining_seconds ?? Math.max(0, limitSeconds - usedSeconds))

  const plan = usage.plan
    ? {
        id: usage.plan.id,
        name: usage.plan.name,
        daily_seconds: usage.plan.daily_seconds ?? 0,
        expires_at: usage.plan.expires_at ?? null,
      }
    : null

  return {
    day: usage.day,
    plan,
    unlimited,
    limitSeconds,
    usedSeconds,
    remainingSeconds,
    resetsInSeconds: Math.max(0, usage.resets_in_seconds ?? 0),
  }
}

function addSecondsToUsage(usage: AccountUsage, delta: number): AccountUsage {
  const usedSeconds = usage.usedSeconds + delta

  if (usage.unlimited) return { ...usage, usedSeconds, remainingSeconds: null }

  return { ...usage, usedSeconds, remainingSeconds: Math.max(0, usage.limitSeconds - usedSeconds) }
}

async function loadUsage() {
  if (!state.token) return null

  try {
    const usage = parseUsage(Option.getOrNull(decodeUsage(await request("/usage"))))

    if (usage) setState({ usage })

    return usage
  } catch {
    return null
  }
}

async function addUsage(seconds: number) {
  if (!state.token) return null

  const delta = Math.max(0, Math.floor(seconds))

  if (delta <= 0) return null

  // Descuento optimista para que el compositor reaccione antes de la respuesta del Worker.
  const current = state.usage

  if (current) setState({ usage: addSecondsToUsage(current, delta) })

  try {
    const usage = parseUsage(
      Option.getOrNull(decodeUsage(await request("/usage", { method: "POST", body: JSON.stringify({ seconds: delta }) }))),
    )

    if (usage) setState({ usage })

    return usage
  } catch {
    return null
  }
}

async function complete(token: string, user: AccountUser | null, platform: Platform) {
  // The token can arrive from a deep link or OAuth handoff before it is stored, so the
  // first profile request must use it directly instead of the old (or missing) session.
  const resolved = user ?? (await request("/auth/me", {}, token)).user
  setSession(token, resolved)
  const profile = await request("/auth/me").catch(() => null)

  if (profile?.user) setState({ user: profile.user })
  await platform.cloudGateway?.start(token, ACCOUNT_API_URL, resolved.email).catch(() => {})
  startPresence(platform)
  void checkStreak()
  void loadUsage()
}

export const account = {
  state,
  async refreshStatus() {
    try {
      const response = await fetch(`${ACCOUNT_API_URL}/status`, { cache: "no-store" })

      if (!response.ok) return
      const status = Option.getOrNull(decodeStatus(await response.json()))

      if (!status) return
      const raw = status.announcement

      const announcement =
        raw && raw.message.length > 0
          ? { id: raw.id, message: raw.message, created_at: raw.created_at ?? 0 }
          : null

      setState({
        maintenance: status.maintenance === true,
        maintenanceMessage: status.message ?? "",
        updateAt: Number(status.update_at ?? 0),
        updating: status.updating === true,
        announcement,
      })
    } catch {
      // Network hiccups keep the current state; the next poll tries again.
    }
  },
  async bootstrap(platform: Platform) {
    if (!state.token) {
      setState({ status: "anonymous" })

      return
    }

    if (state.status !== "signedIn") setState({ status: "loading" })

    try {
      const data = await request("/auth/me")
      localStorage.setItem(USER_CACHE_KEY, JSON.stringify(data.user))
      setState({ status: "signedIn", user: data.user, error: null })
      await platform.cloudGateway?.start(state.token, ACCOUNT_API_URL, data.user.email).catch(() => {})
      startPresence(platform)
      void checkStreak()
      void loadUsage()
    } catch (error) {
      // Only an explicit 401 means the saved session is invalid. A network drop, a timeout or a
      // temporary server fault must keep the user signed in with the cached profile.
      if (error instanceof AccountRequestError && error.status === 401) {
        clear()

        return
      }

      const cached = readCachedUser()
      setState({ status: "signedIn", user: cached, error: null })
      startPresence(platform)

      if (cached && state.token) {
        await platform.cloudGateway?.start(state.token, ACCOUNT_API_URL, cached.email).catch(() => {})
      }
    }
  },
  async login(platform: Platform, email: string, password: string) {
    const data = await request("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    })

    await complete(data.token, data.user, platform)
  },
  async register(platform: Platform, email: string, password: string) {
    const data = await request("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    })

    await complete(data.token, data.user, platform)
  },
  async logout(platform: Platform) {
    try {
      await request("/auth/logout", { method: "POST" })
    } catch {
      // The local session ends even if the server is unreachable.
    }

    await platform.cloudGateway?.stop()
    clear()
  },
  async syncStatus(platform: Platform) {
    const status = await platform.cloudGateway?.status()

    if (status) setState({ sync: status })

    return status
  },
  async startSync(platform: Platform) {
    if (!state.token) return
    await platform.cloudGateway?.start(state.token, ACCOUNT_API_URL, state.user!.email)
    await this.syncStatus(platform)
  },
  async stopSync(platform: Platform) {
    await platform.cloudGateway?.stop()
    setState({ sync: { running: false } })
  },
  async sessions() {
    const data = await request("/auth/sessions")

    // SAFETY: /auth/sessions returns AccountSession objects; missing sessions default to an empty list.
    return (data?.sessions ?? []) as AccountSession[]
  },
  async revokeSession(id: string) {
    await request(`/auth/sessions/${encodeURIComponent(id)}`, { method: "DELETE" })
  },
  async logoutOthers() {
    const data = await request("/auth/logout-all", { method: "POST", body: "{}" })
    const revoked = Number(data?.revoked)

    return Number.isFinite(revoked) ? revoked : 0
  },
  async clearSessions() {
    const data = await request("/sessions", { method: "DELETE" })
    const deleted = Number(data?.deleted)

    return Number.isFinite(deleted) ? deleted : 0
  },
  async changePassword(currentPassword: string, newPassword: string) {
    await request("/auth/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword }),
    })
  },
  async redeemLicense(code: string): Promise<AccountLicenseRedeem> {
    const data = Option.getOrNull(
      decodeRedeemResponse(
        await request("/licenses/redeem", {
          method: "POST",
          body: JSON.stringify({ code }),
        }),
      ),
    )

    try {
      const profile = await request("/auth/me")

      if (profile?.user) {
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(profile.user))
        setState({ user: profile.user })
      }
    } catch {
      // El plan ya se aplicó; el perfil se refresca en el siguiente arranque.
    }

    await loadUsage()

    const result: AccountLicenseRedeem = {
      ok: data?.ok === true,
      expires_at: data?.expires_at ?? null,
      uses_left: data?.uses_left ?? null,
    }

    if (data?.plan) result.plan = data.plan

    return result
  },
  async oauthProviders() {
    try {
      const response = await fetch(`${ACCOUNT_API_URL}/auth/providers`, { cache: "no-store" })

      if (!response.ok) return []
      const data = await response.json()

      // SAFETY: /auth/providers returns objects with id and name.
      return Array.isArray(data?.providers) ? (data.providers as Array<{ id: string; name: string }>) : []
    } catch {
      return []
    }
  },
  async linkProvider(provider: string, platform: Platform) {
    if (!state.token) throw new AccountRequestError(401, "unauthorized", "unauthorized")
    const desktop = platform.platform === "desktop"

    const data = await request(
      `/auth/link/${encodeURIComponent(provider)}?mode=${desktop ? "desktop" : "web"}`,
      { method: "POST", body: "{}" },
    )

    const link = Option.getOrNull(decodeLinkResponse(data))

    const url = link?.url ?? ""

    if (!url) throw new AccountRequestError(500, "link_failed", "link failed")

    if (desktop) {
      platform.openExternal(url)

      return
    }

    const win = window.open(url, "_blank")

    if (!win) return

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== "craftcode:auth" || !event.data.token) return
      window.removeEventListener("message", onMessage)
      void complete(event.data.token, event.data.user ?? null, platform).catch(() => {})
    }

    window.addEventListener("message", onMessage)
  },
  async unlinkProvider(provider: string) {
    await request(`/auth/providers/${encodeURIComponent(provider)}`, { method: "DELETE" })
    const profile = await request("/auth/me")

    if (profile?.user) {
      localStorage.setItem(USER_CACHE_KEY, JSON.stringify(profile.user))
      setState({ user: profile.user })
    }
  },
  async cloud(): Promise<AccountCloud> {
    const data = await request("/cloud")
    const cloud = data?.cloud ?? {}

    return {
      usedBytes: Number(cloud.used_bytes ?? 0),
      limitBytes: Number(cloud.limit_bytes ?? 0),
      percent: Number(cloud.percent ?? 0),
      sessions: Number(cloud.sessions ?? 0),
      messages: Number(cloud.messages ?? 0),
    }
  },
  async cloudSessions(): Promise<CloudSession[]> {
    const data = await request("/cloud/sessions")

    return Array.isArray(data?.sessions)
      ? data.sessions.map((row: any) => ({
          deviceId: String(row.device_id ?? ""),
          sessionId: String(row.session_id ?? ""),
          title: String(row.title ?? ""),
          directory: String(row.directory ?? ""),
          timeUpdated: Number(row.time_updated ?? 0),
          deviceName: String(row.device_name ?? ""),
          messages: Number(row.messages ?? 0),
          bytes: Number(row.bytes ?? 0),
          shared: row.shared === true,
        }))
      : []
  },
  async team(): Promise<AccountTeam | null> {
    const data = await request("/team")

    return mapTeam(data?.team)
  },
  async createTeam(name: string) {
    return mapTeam((await request("/team", { method: "POST", body: JSON.stringify({ name }) }))?.team)
  },
  async renameTeam(name: string) {
    return mapTeam((await request("/team", { method: "PATCH", body: JSON.stringify({ name }) }))?.team)
  },
  async deleteTeam() {
    await request("/team", { method: "DELETE" })
  },
  async addTeamMember(email: string) {
    return mapTeam((await request("/team/members", { method: "POST", body: JSON.stringify({ email }) }))?.team)
  },
  async removeTeamMember(userId: string) {
    return mapTeam((await request(`/team/members/${encodeURIComponent(userId)}`, { method: "DELETE" }))?.team)
  },
  async shareTeamSession(deviceId: string, sessionId: string) {
    return mapTeam(
      (
        await request("/team/sessions", {
          method: "POST",
          body: JSON.stringify({ device_id: deviceId, session_id: sessionId }),
        })
      )?.team,
    )
  },
  async unshareTeamSession(deviceId: string, sessionId: string) {
    return mapTeam(
      (
        await request(`/team/sessions/${encodeURIComponent(deviceId)}/${encodeURIComponent(sessionId)}`, {
          method: "DELETE",
        })
      )?.team,
    )
  },
  async teamMessages(deviceId: string, sessionId: string): Promise<TeamMessage[]> {
    const data = await request(
      `/team/sessions/${encodeURIComponent(deviceId)}/${encodeURIComponent(sessionId)}/messages`,
    )

    return Array.isArray(data?.messages)
      ? data.messages.map((row: any) => ({
          messageId: String(row.message_id ?? ""),
          role: String(row.role ?? "assistant"),
          timeCreated: Number(row.time_created ?? 0),
          text: String(row.text ?? ""),
        }))
      : []
  },
  async sendTeamMessage(deviceId: string, sessionId: string, text: string) {
    await request(`/devices/${encodeURIComponent(deviceId)}/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: "POST",
      body: JSON.stringify({ text }),
    })
  },
  refreshUsage: loadUsage,
  addUsage,
  checkIn: checkStreak,
  handleDeepLink(url: string, platform: Platform) {
    const token = new URL(url).searchParams.get("token")

    if (!token) return
    void (async () => {
      try {
        await complete(token, null, platform)
      } catch {
        // A bad link must not sign out a session that is already valid on this device.
        if (state.token === token || state.status !== "signedIn") clear()
      }
    })()
  },
  startOAuth(provider: string, platform: Platform) {
    const providerParam = `&provider=${encodeURIComponent(provider)}`

    const dashboard =
      platform.platform === "desktop"
        ? `${DASHBOARD_URL}?return=${encodeURIComponent("opencode://account/auth")}${providerParam}`
        : `${DASHBOARD_URL}?handoff=web${providerParam}`

    if (platform.platform === "desktop") {
      platform.openExternal(dashboard)

      return
    }

    const win = window.open(dashboard, "_blank")

    if (!win) return

    const dashboardOrigin = new URL(DASHBOARD_URL).origin

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== dashboardOrigin || event.source !== win) return

      if (event.data?.type === "craftcode:auth-popup") {
        win.postMessage({ type: "craftcode:auth-ready" }, dashboardOrigin)

        return
      }

      if (event.data?.type !== "craftcode:auth" || !event.data.token) return

      window.removeEventListener("message", onMessage)
      void complete(event.data.token, event.data.user ?? null, platform).catch(() => clear())
    }

    window.addEventListener("message", onMessage)
  },
}