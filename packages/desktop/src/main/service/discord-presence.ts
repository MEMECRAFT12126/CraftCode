import { existsSync, readFileSync } from "node:fs"
import { Option, Schema } from "effect"
import { join } from "node:path"
import {
  createDiscordPresence,
  type DiscordPresence,
} from "../rpc/discord-rpc"
import type { PresenceState } from "../../shared/ipc-contract"
import {
  DISCORD_PRESENCE_BUTTON_URL_KEY,
  DISCORD_PRESENCE_CLIENT_ID_KEY,
  DISCORD_PRESENCE_ENABLED_KEY,
} from "../storage/keys"
import { getStore } from "../storage/store"

const ENV_KEYS = ["DISCORD_CLIENT_ID", "DISCORD_RPC_BUTTON_URL", "SESSION_NAME", "DISCORD_RPC_ROOT"] as const

const DEFAULT_BUTTON_URL = "https://discord.gg/zDWVqyPyfW"

const DEFAULT_CLIENT_ID = "1582052031005204603"

const DISCORD_BUTTON_TEXT = "Únete a Discord"

export type DiscordPresenceConfig = {
  enabled: boolean
  clientId: string
  buttonUrl: string
}

function loadDotenv(): void {
  const candidates = [join(process.cwd(), ".env"), join(process.cwd(), ".env.local")]

  for (const file of candidates) {
    if (!existsSync(file)) continue

    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)

      if (!match) continue
      const [, key, raw] = match

      // SAFETY: the key comes from the dotenv file and is matched against ENV_KEYS.
      if (!ENV_KEYS.includes(key as (typeof ENV_KEYS)[number])) continue

      if (process.env[key] !== undefined) continue
      process.env[key] = raw.replace(/^["']|["']$/g, "")
    }

    if (process.env.DISCORD_CLIENT_ID?.trim()) return
  }
}

function envConfig() {
  return {
    clientId: process.env.DISCORD_CLIENT_ID?.trim() ?? "",
    buttonUrl: process.env.DISCORD_RPC_BUTTON_URL?.trim() || "",
    appName: process.env.SESSION_NAME?.trim() || "CraftCode",
    root: process.env.DISCORD_RPC_ROOT?.trim() || undefined,
  }
}

function readConfig(): DiscordPresenceConfig {
  loadDotenv()
  const store = getStore()
  const env = envConfig()
  const storedId = Option.getOrNull(Schema.decodeUnknownOption(Schema.String)(store.get(DISCORD_PRESENCE_CLIENT_ID_KEY)))
  const storedUrl = Option.getOrNull(Schema.decodeUnknownOption(Schema.String)(store.get(DISCORD_PRESENCE_BUTTON_URL_KEY)))
  const storedEnabled = Option.getOrNull(Schema.decodeUnknownOption(Schema.Boolean)(store.get(DISCORD_PRESENCE_ENABLED_KEY)))
  const clientId = storedId?.trim() || env.clientId || DEFAULT_CLIENT_ID
  const buttonUrl = storedUrl?.trim() || env.buttonUrl || DEFAULT_BUTTON_URL
  const enabled = storedEnabled ?? true

  return { enabled, clientId, buttonUrl }
}

let presence: DiscordPresence | null = null

let active = false

let lastSession = "CraftCode"

let lastState: PresenceState = { type: "idle" }

let lastProject: string | undefined

let syncing: Promise<void> | null = null

let generation = 0

async function applyConfig(): Promise<void> {
  const token = ++generation
  const current = presence
  presence = null
  active = false

  if (current) await current.disconnect()

  if (token !== generation) return
  const config = readConfig()

  if (!config.enabled || !config.clientId) return
  const env = envConfig()

  const next = createDiscordPresence({
    clientId: config.clientId,
    appName: env.appName,
    buttonUrl: config.buttonUrl || undefined,
    buttonText: config.buttonUrl === DEFAULT_BUTTON_URL ? DISCORD_BUTTON_TEXT : undefined,
    root: env.root,
  })

  presence = next
  active = true
  await next.connect()

  if (token !== generation) {
    await next.disconnect()

    return
  }

  next.setSession(lastSession)
  next.setState(lastState)
  next.setProject(lastProject)
}

function sync(): Promise<void> {
  if (syncing) return syncing
  syncing = applyConfig().finally(() => {
    syncing = null
  })

  return syncing
}

function ensure(): void {
  if (presence || syncing) return
  const config = readConfig()

  if (!config.enabled || !config.clientId) return
  void sync()
}

export function setSession(name: string): void {
  loadDotenv()
  lastSession = name?.trim() || envConfig().appName
  ensure()
  presence?.setSession(lastSession)
}

export function setState(state: PresenceState): void {
  lastState = state
  ensure()
  presence?.setState(state)
}

export function pushRecentFile(path: string): void {
  ensure()
  presence?.pushRecentFile(path)
}

export function setProject(root?: string): void {
  lastProject = root?.trim() || undefined
  ensure()
  presence?.setProject(lastProject)
}

export function getConfig(): DiscordPresenceConfig {
  return readConfig()
}

export type PresenceStatus = { enabled: boolean; connected: boolean }

export function getStatus(): PresenceStatus {
  ensure()

  return { enabled: active, connected: active && (presence?.isConnected?.() ?? true) }
}

export async function configure(input: DiscordPresenceConfig): Promise<DiscordPresenceConfig> {
  const store = getStore()
  store.set(DISCORD_PRESENCE_ENABLED_KEY, input.enabled)
  store.set(DISCORD_PRESENCE_CLIENT_ID_KEY, input.clientId.trim())
  store.set(DISCORD_PRESENCE_BUTTON_URL_KEY, input.buttonUrl.trim())

  // Wait for any startup connection to settle, then reconnect with the new configuration.
  if (syncing) await syncing.catch(() => undefined)
  await sync()

  return readConfig()
}

export async function dispose(): Promise<void> {
  generation += 1

  if (syncing) await syncing.catch(() => undefined)
  await presence?.disconnect()
  presence = null
  active = false
  syncing = null
}
