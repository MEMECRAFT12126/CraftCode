import { createStore } from "solid-js/store"
import type { Platform } from "@/runtime/platform/platform"

export const ACCOUNT_API_URL = "https://craftcode-account-api-production.bddjf00.workers.dev"

const DASHBOARD_URL = "https://craftcode-website.pages.dev/dashboard"

const TOKEN_KEY = "craftcode_account_token"

const USER_KEY = "craftcode_account_user"

export type AccountUser = { id: string; email: string }

export type Streak = {
  current: number
  longest: number
  checkedIn: boolean
  day: string
}

export type SyncStatus = {
  running: boolean
  lastSyncAt?: number
  lastSyncSessions?: number
  lastSyncMessages?: number
  error?: string
}

export type AccountState = {
  status: "anonymous" | "loading" | "signedIn" | "error"
  user: AccountUser | null
  token: string | null
  error: string | null
  sync: SyncStatus | null
  streak: Streak | null
}

const [state, setState] = createStore<AccountState>({
  status: "anonymous",
  user: null,
  token: localStorage.getItem(TOKEN_KEY),
  error: null,
  sync: null,
  streak: null,
})

function readUser(): AccountUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY)

    // SAFETY: the stored user object is written by writeUser as an AccountUser.
    return raw ? (JSON.parse(raw) as AccountUser) : null
  } catch {
    return null
  }
}

function writeUser(user: AccountUser) {
  localStorage.setItem(USER_KEY, JSON.stringify(user))
}

function clearStorage() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
}

function setSession(token: string, user: AccountUser) {
  localStorage.setItem(TOKEN_KEY, token)
  writeUser(user)
  setState({ status: "signedIn", token, user, error: null })
}

function clear() {
  clearStorage()
  setState({ status: "anonymous", user: null, token: null, error: null, sync: null, streak: null })
}

async function request(path: string, options: RequestInit = {}) {
  const token = state.token

  const headers = new Headers()

  if (token) headers.set("authorization", `Bearer ${token}`)

  headers.set("content-type", "application/json")

  for (const [key, value] of new Headers(options.headers)) headers.set(key, value)

  const response = await fetch(`${ACCOUNT_API_URL}${path}`, {
    ...options,
    headers,
  })

  if (response.status === 401) {
    clear()
    throw new Error("unauthorized")
  }

  const data = await response.json().catch(() => null)

  if (!response.ok) throw new Error(data?.error ?? "request failed")

  return data
}

async function checkStreak() {
  if (!state.token) return null

  try {
    // The streak day is UTC by product decision.
    const data = await request("/streak/checkin", {
      method: "POST",
      body: JSON.stringify({ timezone: "UTC" }),
    })

    const streak = data?.streak ?? null
    setState({ streak })

    return streak
  } catch {
    return null
  }
}

async function complete(token: string, user: AccountUser | null, platform: Platform) {
  const resolved = user ?? readUser() ?? (await request("/auth/me")).user
  setSession(token, resolved)
  await platform.cloudGateway?.start(token, ACCOUNT_API_URL, resolved.email)
  void checkStreak()
}

export const account = {
  state,
  async bootstrap(platform: Platform) {
    if (!state.token) {
      setState({ status: "anonymous" })

      return
    }

    setState({ status: "loading" })

    try {
      const data = await request("/auth/me")
      writeUser(data.user)
      setState({ status: "signedIn", user: data.user, error: null })
      await platform.cloudGateway?.start(state.token, ACCOUNT_API_URL, data.user.email)
      void checkStreak()
    } catch {
      clear()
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
  checkIn: checkStreak,
  handleDeepLink(url: string, platform: Platform) {
    const token = new URL(url).searchParams.get("token")

    if (!token) return
    void (async () => {
      try {
        await complete(token, null, platform)
      } catch {
        clear()
      }
    })()
  },
  startOAuth(provider: string, platform: Platform) {
    const dashboard =
      platform.platform === "desktop"
        ? `${DASHBOARD_URL}?return=${encodeURIComponent("opencode://account/auth")}`
        : `${DASHBOARD_URL}?handoff=web`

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