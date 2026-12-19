import { homedir, platform } from "node:os"
import { join } from "node:path"

export interface GatewayConfig {
  apiUrl: string
  email?: string
  token?: string
  deviceId?: string
  deviceName?: string
  syncCursor?: number
  sessionCursor?: number
  partCursor?: number
  lastSyncAt?: number
  lastSyncSessions?: number
  lastSyncMessages?: number
}

function configPath(): string {
  const override = process.env.CRAFTCODE_GATEWAY_CONFIG
  if (override) return override
  if (platform() === "win32") {
    const base = process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local")
    return join(base, "CraftCode", "cloud-gateway.json")
  }
  const base = process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config")
  return join(base, "craftcode", "cloud-gateway.json")
}

function isConfig(value: unknown): value is GatewayConfig {
  return typeof value === "object" && value !== null && typeof (value as { apiUrl?: unknown }).apiUrl === "string"
}

export async function loadConfig(): Promise<GatewayConfig | null> {
  try {
    const raw = await Bun.file(configPath()).json()
    return isConfig(raw) ? raw : null
  } catch {
    return null
  }
}

export async function saveConfig(config: GatewayConfig): Promise<void> {
  const path = configPath()
  await Bun.write(path, JSON.stringify(config, null, 2) + "\n")
}

export async function clearConfig(): Promise<void> {
  await Bun.file(configPath()).delete().catch(() => {})
}

export function defaultApiUrl(existing?: string): string {
  return existing ?? process.env.ACCOUNT_API_URL ?? "http://localhost:8787"
}