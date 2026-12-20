import { Client, type SetActivity } from "@xhayper/discord-rpc"

export const PRESENCE_TEXT_LIMIT = 128
export const PRESENCE_BUTTON_LIMIT = 2
export const MAX_RECENT_FILES = 3
export const UPDATE_THROTTLE_MS = 15_000
export const RECONNECT_BASE_MS = 1_000
export const RECONNECT_MAX_MS = 30_000

export type PresenceState =
  | { type: "idle" }
  | { type: "dictating" }
  | { type: "transcribing" }
  | { type: "editing"; file: string }

export type RecentFile = { path: string; timestamp: number }

export interface RpcClientLike {
  connect(): Promise<void>
  on(event: "ready" | "connected" | "disconnected", listener: () => void): unknown
  user: {
    setActivity(activity: SetActivity, pid?: number): Promise<unknown>
    clearActivity(pid?: number): Promise<void>
  }
  destroy(): Promise<void>
}

export interface DiscordPresence {
  connect(): Promise<void>
  setSession(name: string): void
  setState(state: PresenceState): void
  pushRecentFile(path: string): void
  disconnect(): Promise<void>
}

export interface DiscordPresenceOptions {
  clientId: string
  appName?: string
  buttonText?: string
  buttonUrl?: string
  root?: string
  createClient?: (clientId: string) => RpcClientLike
}

const DEFAULT_APP_NAME = "CraftCode"
const DEFAULT_BUTTON_TEXT = "Ver CraftCode"

function normalizeSeparators(value: string): string {
  return value.replace(/\\/g, "/")
}

function toRelativePath(path: string, root?: string): string {
  if (!root) return path
  const relativeRoot = normalizeSeparators(root).replace(/\/+$/, "")
  const target = normalizeSeparators(path)
  if (!relativeRoot) return target
  if (target === relativeRoot) return ""
  if (target.startsWith(`${relativeRoot}/`)) return target.slice(relativeRoot.length + 1)
  return path
}

function truncateText(value: string, limit = PRESENCE_TEXT_LIMIT): string {
  const text = value ?? ""
  const codePoints = Array.from(text)
  if (codePoints.length <= limit) return text
  return `${codePoints.slice(0, limit - 1).join("")}…`
}

function describeElapsed(startMs: number): string {
  const now = Date.now()
  const seconds = Math.max(0, Math.floor((now - startMs) / 1000))
  if (seconds < 60) return "un momento"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} h`
  const days = Math.floor(hours / 24)
  return `${days} d`
}

function stateText(state: PresenceState, root?: string): string {
  switch (state.type) {
    case "idle":
      return "Inactivo"
    case "dictating":
      return "Dictando…"
    case "transcribing":
      return "Transcribiendo…"
    case "editing":
      return `Editando ${toRelativePath(state.file, root) || state.file}`
  }
}

function formatRecentFiles(files: readonly RecentFile[]): string {
  if (files.length === 0) return ""
  return `Reciente: ${files.map((file) => file.path).join(", ")}`
}

function reduceRecentFiles(
  previous: readonly RecentFile[],
  path: string,
  root?: string,
): RecentFile[] {
  const relative = toRelativePath(path, root)
  if (!relative) return previous as RecentFile[]
  const next = previous.filter((file) => file.path !== relative)
  next.unshift({ path: relative, timestamp: Date.now() })
  return next.slice(0, MAX_RECENT_FILES)
}

function activityEqual(a: SetActivity, b: SetActivity): boolean {
  if (a.details !== b.details) return false
  if (a.state !== b.state) return false
  if (a.startTimestamp !== b.startTimestamp) return false
  if ((a.buttons ?? []).length !== (b.buttons ?? []).length) return false
  for (let i = 0; i < (a.buttons ?? []).length; i += 1) {
    const x = a.buttons?.[i]
    const y = b.buttons?.[i]
    if (x?.label !== y?.label || x?.url !== y?.url) return false
  }
  return true
}

function buildActivity(config: {
  sessionName: string
  state: PresenceState
  recentFiles: readonly RecentFile[]
  sessionStartedAt: number
  buttonUrl?: string
  buttonText?: string
  root?: string
}): SetActivity {
  const dynamic = stateText(config.state, config.root)
  const recent = formatRecentFiles(config.recentFiles)
  const elapsed = `desde hace ${describeElapsed(config.sessionStartedAt)}`
  const status = recent ? `${dynamic} · ${recent}` : `${dynamic} · ${elapsed}`
  const activity: SetActivity = {
    details: truncateText(config.sessionName),
    state: truncateText(status),
    startTimestamp: config.sessionStartedAt,
    instance: false,
  }
  if (config.buttonUrl) {
    activity.buttons = [
      {
        label: truncateText(config.buttonText ?? DEFAULT_BUTTON_TEXT, 64),
        url: config.buttonUrl,
      },
    ].slice(0, PRESENCE_BUTTON_LIMIT)
  }
  return activity
}

export function createDiscordPresence(options: DiscordPresenceOptions): DiscordPresence {
  const createClient =
    options.createClient ??
    ((clientId: string) => new Client({ clientId }) as unknown as RpcClientLike)

  let client: RpcClientLike | null = null
  let enabled = false
  let reconnecting = false
  let reconnectAttempts = 0
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let intentionalDisconnect = false
  let disposed = false

  let sessionName = options.appName ?? DEFAULT_APP_NAME
  let sessionStartedAt = Date.now()
  let state: PresenceState = { type: "idle" }
  let recentFiles: RecentFile[] = []
  let lastSentAt = 0
  let lastSentActivity: SetActivity | null = null

  const send = async (force = false) => {
    if (!enabled || !client || disposed) return
    const now = Date.now()
    const activity = buildActivity({
      sessionName,
      state,
      recentFiles,
      sessionStartedAt,
      buttonUrl: options.buttonUrl,
      buttonText: options.buttonText,
      root: options.root,
    })
    if (
      !force &&
      lastSentActivity !== null &&
      activityEqual(activity, lastSentActivity) &&
      now - lastSentAt < UPDATE_THROTTLE_MS
    ) {
      return
    }
    lastSentAt = now
    lastSentActivity = activity
    try {
      await client.user.setActivity(activity)
    } catch {
      // El siguiente cambio de estado reintenta con el contexto actual.
    }
  }

  const scheduleReconnect = () => {
    if (disposed || intentionalDisconnect || reconnecting) return
    reconnecting = true
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** reconnectAttempts)
    reconnectAttempts += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      reconnecting = false
      void connect()
    }, delay)
  }

  const connect = async () => {
    if (disposed) return
    if (!options.clientId) {
      enabled = false
      return
    }
    if (client) return
    intentionalDisconnect = false
    enabled = true
    try {
      client = createClient(options.clientId)
      client.on("ready", () => {
        reconnectAttempts = 0
      })
      client.on("connected", () => {
        reconnectAttempts = 0
      })
      client.on("disconnected", () => {
        client = null
        enabled = false
        scheduleReconnect()
      })
      await client.connect()
      void send(true)
    } catch {
      enabled = false
      client = null
      scheduleReconnect()
    }
  }

  const presence: DiscordPresence = {
    connect,
    setSession(name: string) {
      const trimmed = name?.trim()
      sessionName = trimmed || options.appName || DEFAULT_APP_NAME
      sessionStartedAt = Date.now()
      lastSentAt = 0
      void send(true)
    },
    setState(next: PresenceState) {
      state = next
      void send()
    },
    pushRecentFile(path: string) {
      recentFiles = reduceRecentFiles(recentFiles, path, options.root)
      void send()
    },
    async disconnect() {
      intentionalDisconnect = true
      if (reconnectTimer) {
        clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      reconnecting = false
      const current = client
      client = null
      enabled = false
      if (current) {
        try {
          await current.user.clearActivity()
        } catch {
          // The client is going away; a failed clear is harmless.
        }
        try {
          await current.destroy()
        } catch {
          // Ignore teardown errors.
        }
      }
    },
  }

  return presence
}
