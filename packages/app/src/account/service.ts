import { createStore } from "solid-js/store"
import { Option, Schema } from "effect"
import type { Platform } from "@/runtime/platform/platform"

export const ACCOUNT_API_URL = "https://craftcode-account-api-production.bddjf00.workers.dev"

const DASHBOARD_URL = "https://craftcode-website.pages.dev/dashboard"

const TOKEN_KEY = "craftcode_account_token"

const LEGACY_USER_KEY = "craftcode_account_user"

const USER_CACHE_KEY = "craftcode_account_user_cache"

export type AccountUser = { id: string; email: string; providers?: string[] }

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

export type SyncStatus = {
  running: boolean
  lastSyncAt?: number
  lastSyncSessions?: number
  lastSyncMessages?: number
  error?: string
}

/** Tiempo de trabajo diario con los modelos incluidos (5 h por defecto). */
export type AccountUsage = {
  day: string
  limitSeconds: number
  usedSeconds: number
  remainingSeconds: number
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
  /** Latest global message sent from the admin panel; null when there is none. */
  announcement: Announcement | null
}

const AccountUserSchema = Schema.Struct({
  id: Schema.String,
  email: Schema.String,
  providers: Schema.optional(Schema.Array(Schema.String)),
})

const decodeCachedUser = Schema.decodeUnknownOption(AccountUserSchema)

const UsageSchema = Schema.Struct({
  day: Schema.String,
  limit_seconds: Schema.Number,
  used_seconds: Schema.Number,
  remaining_seconds: Schema.Number,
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
  announcement: Schema.optional(Schema.NullOr(AnnouncementSchema)),
})

const decodeStatus = Schema.decodeUnknownOption(StatusSchema)

// The session persists on this device after the first sign-in, so reopening the
// app does not ask for the email and password again. Signing out clears it.
localStorage.removeItem(LEGACY_USER_KEY)

function readCachedUser(): AccountUser | null {
  try {
    const parsed = Option.getOrNull(decodeCachedUser(JSON.parse(localStorage.getItem(USER_CACHE_KEY) ?? "null")))

    if (!parsed) return null

    return parsed.providers
      ? { id: parsed.id, email: parsed.email, providers: [...parsed.providers] }
      : { id: parsed.id, email: parsed.email }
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

  return {
    day: usage.day,
    limitSeconds: Math.max(0, usage.limit_seconds),
    usedSeconds: Math.max(0, usage.used_seconds),
    remainingSeconds: Math.max(0, usage.remaining_seconds),
    resetsInSeconds: Math.max(0, usage.resets_in_seconds ?? 0),
  }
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

  if (current) {
    const usedSeconds = current.usedSeconds + delta
    setState({ usage: { ...current, usedSeconds, remainingSeconds: Math.max(0, current.limitSeconds - usedSeconds) } })
  }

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

    const onMessage = (event: MessageEvent) => {
      if (event.data?.type !== "craftcode:auth" || !event.data.token) return
      window.removeEventListener("message", onMessage)
      void complete(event.data.token, event.data.user ?? null, platform).catch(() => clear())
    }

    window.addEventListener("message", onMessage)
  },
}