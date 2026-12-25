import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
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
  on(event: "ready" | "connected" | "disconnected", listener: () => void): void
  user: {
    setActivity(activity: SetActivity, pid?: number): Promise<void>
    clearActivity(pid?: number): Promise<void>
  }
  destroy(): Promise<void>
}

export interface DiscordPresence {
  connect(): Promise<void>
  /** Whether the client currently holds a connected Discord IPC socket. */
  isConnected?(): boolean
  setSession(name: string): void
  setState(state: PresenceState): void
  pushRecentFile(path: string): void
  /** The open project directory: its main language shows in Discord when no file is being edited. */
  setProject(root?: string): void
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

const GITHUB_BUTTON_TEXT = "Ver GitHub"

const GITHUB_BUTTON_URL = "https://github.com/MEMECRAFT12126/CraftCode"

const SMALL_IMAGE_KEY = "craftcode"

const SMALL_IMAGE_TEXT = "CraftCode"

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

export type LanguageInfo = { key: string; name: string }

// SAFETY: the map entries are language metadata.
const LANGUAGE_BY_EXTENSION = new Map(Object.entries({
  ts: { key: "typescript", name: "TypeScript" },
  tsx: { key: "typescript", name: "TypeScript" },
  js: { key: "javascript", name: "JavaScript" },
  jsx: { key: "javascript", name: "JavaScript" },
  mjs: { key: "javascript", name: "JavaScript" },
  cjs: { key: "javascript", name: "JavaScript" },
  py: { key: "python", name: "Python" },
  rs: { key: "rust", name: "Rust" },
  go: { key: "go", name: "Go" },
  java: { key: "java", name: "Java" },
  cs: { key: "csharp", name: "C#" },
  cpp: { key: "cpp", name: "C++" },
  cc: { key: "cpp", name: "C++" },
  cxx: { key: "cpp", name: "C++" },
  c: { key: "c", name: "C" },
  h: { key: "c", name: "C" },
  rb: { key: "ruby", name: "Ruby" },
  php: { key: "php", name: "PHP" },
  swift: { key: "swift", name: "Swift" },
  kt: { key: "kotlin", name: "Kotlin" },
  kts: { key: "kotlin", name: "Kotlin" },
  scala: { key: "scala", name: "Scala" },
  html: { key: "html", name: "HTML" },
  htm: { key: "html", name: "HTML" },
  css: { key: "css", name: "CSS" },
  scss: { key: "scss", name: "SCSS" },
  sass: { key: "sass", name: "Sass" },
  less: { key: "less", name: "Less" },
  json: { key: "json", name: "JSON" },
  md: { key: "markdown", name: "Markdown" },
  mdx: { key: "markdown", name: "Markdown" },
  yaml: { key: "yaml", name: "YAML" },
  yml: { key: "yaml", name: "YAML" },
  toml: { key: "toml", name: "TOML" },
  sh: { key: "shell", name: "Shell" },
  bash: { key: "shell", name: "Shell" },
  zsh: { key: "shell", name: "Shell" },
  sql: { key: "sql", name: "SQL" },
  vue: { key: "vue", name: "Vue" },
  svelte: { key: "svelte", name: "Svelte" },
  dart: { key: "dart", name: "Dart" },
  lua: { key: "lua", name: "Lua" },
  zig: { key: "zig", name: "Zig" },
  nim: { key: "nim", name: "Nim" },
  ex: { key: "elixir", name: "Elixir" },
  exs: { key: "elixir", name: "Elixir" },
  clj: { key: "clojure", name: "Clojure" },
  hs: { key: "haskell", name: "Haskell" },
  r: { key: "r", name: "R" },
  xml: { key: "xml", name: "XML" },
  txt: { key: "text", name: "Text" },
}) as Array<[string, LanguageInfo]>)

export function languageForPath(path: string): LanguageInfo {
  const normalized = normalizeSeparators(path).toLowerCase()
  const base = normalized.split("/").pop() ?? ""

  if (base === "dockerfile") return { key: "docker", name: "Docker" }

  if (base === "makefile") return { key: "makefile", name: "Makefile" }
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1) : ""

  const language = ext ? LANGUAGE_BY_EXTENSION.get(ext) : undefined

  if (language) return language

  if (ext) return { key: ext, name: ext.toUpperCase() }

  return { key: SMALL_IMAGE_KEY, name: SMALL_IMAGE_TEXT }
}

const SKIPPED_DIRECTORIES = new Set([
  ".git",
  ".next",
  ".nuxt",
  ".turbo",
  ".cache",
  ".venv",
  "bin",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "obj",
  "out",
  "target",
  "vendor",
  "venv",
  "__pycache__",
])

const NON_CODE_EXTENSIONS = new Set(["json", "md", "mdx", "yaml", "yml", "toml", "txt", "xml"])

const PROJECT_MARKERS = {
  "tsconfig.json": { key: "typescript", name: "TypeScript", bonus: 3 },
  "Cargo.toml": { key: "rust", name: "Rust", bonus: 5 },
  "go.mod": { key: "go", name: "Go", bonus: 5 },
  "pyproject.toml": { key: "python", name: "Python", bonus: 3 },
  "requirements.txt": { key: "python", name: "Python", bonus: 3 },
  "package.json": { key: "javascript", name: "JavaScript", bonus: 1 },
  "pom.xml": { key: "java", name: "Java", bonus: 3 },
  "build.gradle": { key: "java", name: "Java", bonus: 3 },
  "composer.json": { key: "php", name: "PHP", bonus: 3 },
  "Gemfile": { key: "ruby", name: "Ruby", bonus: 3 },
  "pubspec.yaml": { key: "dart", name: "Dart", bonus: 3 },
} satisfies Record<string, { key: string; name: string; bonus: number }>

const PROJECT_SCAN_DEPTH = 3

const PROJECT_SCAN_FILE_LIMIT = 2000

/** Finds the main language of a project directory from its files and root markers. */
export function detectProjectLanguage(root: string): { key: string; name: string } | undefined {
  if (!root) return
  const counts = new Map<string, { key: string; name: string; count: number; order: number }>()
  let order = 0

  const add = (language: { key: string; name: string }, weight: number) => {
    const entry = counts.get(language.key)

    if (entry) {
      entry.count += weight

      return
    }

    counts.set(language.key, { ...language, count: weight, order: order++ })
  }

  for (const [marker, language] of Object.entries(PROJECT_MARKERS)) {
    if (existsSync(join(root, marker))) add(language, language.bonus)
  }

  let visited = 0

  const walk = (directory: string, depth: number) => {
    if (visited >= PROJECT_SCAN_FILE_LIMIT) return
    let entries

    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      if (visited >= PROJECT_SCAN_FILE_LIMIT) return
      const fullPath = join(directory, entry.name)

      if (entry.isDirectory()) {
        if (depth < PROJECT_SCAN_DEPTH && !SKIPPED_DIRECTORIES.has(entry.name) && !entry.name.startsWith("."))
          walk(fullPath, depth + 1)
        continue
      }

      if (!entry.isFile()) continue
      visited += 1
      const normalized = entry.name.toLowerCase()

      if (normalized === "dockerfile" || normalized === "makefile") {
        add(languageForPath(entry.name), 1)
        continue
      }

      const dot = normalized.lastIndexOf(".")

      if (dot <= 0) continue
      const extension = normalized.slice(dot + 1)

      if (NON_CODE_EXTENSIONS.has(extension)) continue
      const language = LANGUAGE_BY_EXTENSION.get(extension)

      if (language) add(language, 1)
    }
  }

  walk(root, 0)

  let best: { key: string; name: string; count: number; order: number } | undefined

  for (const entry of counts.values()) {
    if (!best || entry.count > best.count || (entry.count === best.count && entry.order < best.order)) best = entry
  }

  if (!best) return

  return { key: best.key, name: best.name }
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

  if (!relative) return [...previous]
  const next = previous.filter((file) => file.path !== relative)
  next.unshift({ path: relative, timestamp: Date.now() })

  return next.slice(0, MAX_RECENT_FILES)
}

function activityEqual(a: SetActivity, b: SetActivity): boolean {
  if (a.details !== b.details) return false

  if (a.state !== b.state) return false

  if (a.startTimestamp !== b.startTimestamp) return false

  if (a.largeImageKey !== b.largeImageKey) return false

  if (a.largeImageText !== b.largeImageText) return false

  if (a.smallImageKey !== b.smallImageKey) return false

  if (a.smallImageText !== b.smallImageText) return false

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
  projectLanguage?: { key: string; name: string }
  buttonUrl?: string
  buttonText?: string
  root?: string
}): SetActivity {
  const dynamic = stateText(config.state, config.root)
  const recent = formatRecentFiles(config.recentFiles)
  const elapsed = `hace ${describeElapsed(config.sessionStartedAt)}`
  const status = recent ? `${dynamic} · ${recent} · ${elapsed}` : `${dynamic} · ${elapsed}`

  const language =
    config.state.type === "editing"
      ? languageForPath(config.state.file)
      : config.projectLanguage ?? languageForPath(config.recentFiles[0]?.path ?? "")

  const activity: SetActivity = {
    details: truncateText(config.sessionName),
    state: truncateText(status),
    startTimestamp: config.sessionStartedAt,
    instance: false,
    largeImageKey: language.key,
    largeImageText: language.name,
    smallImageKey: SMALL_IMAGE_KEY,
    smallImageText: SMALL_IMAGE_TEXT,
  }

  const buttons: { label: string; url: string }[] = []

  if (config.buttonUrl) {
    buttons.push({
      label: truncateText(config.buttonText ?? DEFAULT_BUTTON_TEXT, 64),
      url: config.buttonUrl,
    })
  }

  if (config.buttonUrl !== GITHUB_BUTTON_URL) {
    buttons.push({ label: GITHUB_BUTTON_TEXT, url: GITHUB_BUTTON_URL })
  }

  if (buttons.length > 0) activity.buttons = buttons.slice(0, PRESENCE_BUTTON_LIMIT)

  return activity
}

function toRpcClient(client: Client): RpcClientLike {
  return {
    connect: () => client.connect(),
    on: (event, listener) => {
      client.on(event, listener)
    },
    user: {
      setActivity: async (activity, pid) => {
        await client.user?.setActivity(activity, pid)
      },
      clearActivity: async (pid) => {
        await client.user?.clearActivity(pid)
      },
    },
    destroy: () => client.destroy(),
  }
}

export function createDiscordPresence(options: DiscordPresenceOptions): DiscordPresence {
  const createClient =
    options.createClient ??
    ((clientId: string) => toRpcClient(new Client({ clientId })))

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
  let projectRoot: string | undefined
  let projectLanguage: { key: string; name: string } | undefined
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
      projectLanguage,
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
    const current = client

    try {
      await current.user.setActivity(activity)
    } catch {
      // The IPC socket died or Discord restarted: drop the dead client and reconnect with the current context.
      if (client === current) {
        client = null
        enabled = false

        try {
          await current.destroy()
        } catch {
          // Ignore teardown errors.
        }

        scheduleReconnect()
      }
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
    isConnected() {
      return enabled && client !== null
    },
    setSession(name: string) {
      const trimmed = name?.trim()
      const next = trimmed || options.appName || DEFAULT_APP_NAME

      // Same session (a re-render or a mounted titlebar): keep the elapsed timer, do not churn the activity.
      if (next === sessionName) return
      sessionName = next
      sessionStartedAt = Date.now()
      lastSentAt = 0
      lastSentActivity = null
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
    setProject(root?: string) {
      const next = root?.trim() || undefined

      // Same project (a re-render or tab switch): keep the detected language and timer as they are.
      if (next === projectRoot) return
      projectRoot = next
      projectLanguage = next ? detectProjectLanguage(next) : undefined
      void send(true)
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
