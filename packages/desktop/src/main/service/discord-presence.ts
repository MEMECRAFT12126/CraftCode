import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import {
  createDiscordPresence,
  type DiscordPresence,
} from "../rpc/discord-rpc"
import type { PresenceState } from "../../shared/ipc-contract"

const ENV_KEYS = ["DISCORD_CLIENT_ID", "DISCORD_RPC_BUTTON_URL", "SESSION_NAME", "DISCORD_RPC_ROOT"] as const

function loadDotenv(): void {
  const candidates = [join(process.cwd(), ".env"), join(process.cwd(), ".env.local")]
  for (const file of candidates) {
    if (!existsSync(file)) continue
    for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
      const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line)
      if (!match) continue
      const [, key, raw] = match
      if (!ENV_KEYS.includes(key as (typeof ENV_KEYS)[number])) continue
      if (process.env[key] !== undefined) continue
      process.env[key] = raw.replace(/^["']|["']$/g, "")
    }
    if (process.env.DISCORD_CLIENT_ID?.trim()) return
  }
}

function config() {
  return {
    clientId: process.env.DISCORD_CLIENT_ID?.trim() ?? "",
    buttonUrl: process.env.DISCORD_RPC_BUTTON_URL?.trim() || undefined,
    appName: process.env.SESSION_NAME?.trim() || "CraftCode",
    root: process.env.DISCORD_RPC_ROOT?.trim() || undefined,
  }
}

let presence: DiscordPresence | null = null
let enabled = false
let connected = false
let initializing: Promise<void> | null = null

async function ensure(): Promise<void> {
  if (presence) return
  loadDotenv()
  const { clientId, buttonUrl, appName, root } = config()
  if (!clientId) {
    enabled = false
    return
  }
  enabled = true
  presence = createDiscordPresence({ clientId, appName, buttonUrl, root })
  initializing = (async () => {
    try {
      await presence.connect()
      connected = true
    } catch {
      connected = false
    }
  })()
  await initializing
}

export function setSession(name: string): void {
  void ensure().then(() => presence?.setSession(name))
}

export function setState(state: PresenceState): void {
  void ensure().then(() => presence?.setState(state))
}

export function pushRecentFile(path: string): void {
  void ensure().then(() => presence?.pushRecentFile(path))
}

export function getStatus(): { enabled: boolean; connected: boolean } {
  return { enabled, connected }
}

export async function dispose(): Promise<void> {
  await presence?.disconnect()
  presence = null
  enabled = false
  connected = false
  initializing = null
}