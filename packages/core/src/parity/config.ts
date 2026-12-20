import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type {
  ParityAgentConfig,
  ParityConfig,
  ParityHooksConfig,
  ParityHook,
  ParityModeConfig,
  ParityMcpConfig,
  PermissionRule,
} from "./types.js"

export class ParityConfigError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(`${path}: ${message}`)
    this.name = "ParityConfigError"
  }
}

export const craftcodeDir = (root: string) => join(root, ".craftcode")

export const defaultConfig = (): ParityConfig => ({
  mcp: { servers: {}, tools: {} },
  hooks: {},
  agents: [],
  modes: [],
  permissions: [],
  compaction: { thresholdTokens: 128_000, reserveTokens: 16_000, keepMessages: 20 },
  tasks: { maxConcurrent: 2, retentionDays: 7 },
  telemetry: { enabled: false },
  router: { fallbacks: [] },
  freeBuffer: { enabled: true, reservedTokens: 8_000, rotationMinutes: 30 },
  ollama: {},
})

export function writeJsonFile(path: string, value: unknown): void {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

export function readJsonIfExists<T>(path: string, fallback: T): T {
  if (!existsSync(path)) return fallback
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T
  } catch (error) {
    throw new ParityConfigError(path, `invalid JSON: ${(error as Error).message}`)
  }
}

function readJson<T>(path: string, fallback: T): T {
  return readJsonIfExists(path, fallback)
}

export function parseFrontmatter(source: string): { data: Record<string, unknown>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(source)
  if (!match) return { data: {}, body: source }
  const data: Record<string, unknown> = {}
  for (const rawLine of match[1]!.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const colon = line.indexOf(":")
    if (colon < 0) continue
    const key = line.slice(0, colon).trim()
    let value: string | string[] = line.slice(colon + 1).trim()
    if (value.startsWith("[") && value.endsWith("]")) {
      value = value
        .slice(1, -1)
        .split(",")
        .map((item) => item.trim().replace(/^"|"$/g, ""))
        .filter(Boolean)
    } else if (
      (value.startsWith("\"") && value.endsWith("\"")) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    data[key] = value
  }
  return { data, body: match[2]!.trim() }
}

function stringArray(value: unknown, fallback: readonly string[] = []): readonly string[] {
  if (Array.isArray(value)) return value.map((item) => String(item))
  if (typeof value === "string" && value.length > 0) return [value]
  return fallback
}

function permissions(value: unknown): readonly PermissionRule[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null)
    .map((item) => {
      const action = item.action
      if (action !== "allow" && action !== "ask" && action !== "deny") {
        throw new ParityConfigError("(permissions)", `invalid action ${String(action)}`)
      }
      return {
        tools: stringArray(item.tools),
        paths: stringArray(item.paths),
        action,
        reason: typeof item.reason === "string" ? item.reason : undefined,
      }
    })
}

export function loadMcpConfig(root: string): ParityMcpConfig {
  const path = join(craftcodeDir(root), "mcp.json")
  if (!existsSync(path)) return { servers: {}, tools: {} }
  const parsed = readJson<Record<string, unknown>>(path, {})
  const servers: Record<string, ParityMcpConfig["servers"] extends Record<string, infer T> | undefined ? T : never> = {}
  for (const [name, value] of Object.entries(parsed.servers ?? {})) {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new ParityConfigError(path, `server "${name}" must be an object`)
    }
    const server = value as Record<string, unknown>
    if (typeof server.command === "string") {
      servers[name] = {
        command: server.command,
        args: stringArray(server.args),
        env: server.env as Record<string, string> | undefined,
        cwd: typeof server.cwd === "string" ? server.cwd : undefined,
        timeoutMs: typeof server.timeoutMs === "number" ? server.timeoutMs : undefined,
      }
    } else if (typeof server.url === "string") {
      servers[name] = {
        url: server.url,
        headers: server.headers as Record<string, string> | undefined,
        timeoutMs: typeof server.timeoutMs === "number" ? server.timeoutMs : undefined,
      }
    } else {
      throw new ParityConfigError(path, `server "${name}" needs command or url`)
    }
  }
  const tools: ParityMcpConfig["tools"] = {}
  for (const [name, value] of Object.entries(parsed.tools ?? {})) {
    if (typeof value !== "object" || value === null) throw new ParityConfigError(path, `tool rule "${name}" must be an object`)
    const rule = value as Record<string, unknown>
    const action = rule.action
    if (action !== "allow" && action !== "ask" && action !== "deny") {
      throw new ParityConfigError(path, `tool rule "${name}" has invalid action`)
    }
    tools[name] = {
      action,
      reason: typeof rule.reason === "string" ? rule.reason : undefined,
    }
  }
  return {
    servers,
    tools,
    startupTimeoutMs:
      typeof parsed.startupTimeoutMs === "number" ? parsed.startupTimeoutMs : undefined,
  }
}

export function loadAgents(root: string): readonly ParityAgentConfig[] {
  const dir = join(craftcodeDir(root), "agents")
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => {
      const path = join(dir, file)
      const { data, body } = parseFrontmatter(readFileSync(path, "utf8"))
      const name = typeof data.name === "string" ? data.name : file.replace(/\.md$/, "")
      const prompt = typeof data.prompt === "string" ? data.prompt : body
      if (!name) throw new ParityConfigError(path, "missing agent name")
      return {
        name,
        description: typeof data.description === "string" ? data.description : undefined,
        mode: typeof data.mode === "string" ? data.mode : undefined,
        model: typeof data.model === "string" ? data.model : undefined,
        tools: stringArray(data.tools),
        permissions: permissions(data.permissions),
        prompt,
      }
    })
}

export function loadHooks(root: string): ParityHooksConfig {
  const path = join(craftcodeDir(root), "hooks.json")
  if (!existsSync(path)) return {}
  const parsed = readJson<Record<string, unknown>>(path, {})
  const hooks: Record<string, ParityHook[]> = {}
  for (const [event, value] of Object.entries(parsed)) {
    if (!Array.isArray(value)) throw new ParityConfigError(path, `hooks.${event} must be an array`)
    hooks[event] = value.map((item, index) => {
      if (typeof item !== "object" || item === null || Array.isArray(item)) {
        throw new ParityConfigError(path, `hooks.${event}[${index}] must be an object`)
      }
      const hook = item as Record<string, unknown>
      if (typeof hook.command !== "string" || !hook.command) {
        throw new ParityConfigError(path, `hooks.${event}[${index}] needs command`)
      }
      return {
        command: hook.command,
        matcher: typeof hook.matcher === "string" ? hook.matcher : undefined,
        timeoutMs: typeof hook.timeoutMs === "number" ? hook.timeoutMs : undefined,
        failOnError: typeof hook.failOnError === "boolean" ? hook.failOnError : undefined,
      }
    })
  }
  return hooks
}

export function loadModes(root: string): readonly ParityModeConfig[] {
  const path = join(craftcodeDir(root), "modes.json")
  if (!existsSync(path)) return []
  const parsed = readJson<unknown>(path, [])
  if (!Array.isArray(parsed)) throw new ParityConfigError(path, "modes must be an array")
  return parsed.map((item, index) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new ParityConfigError(path, `modes[${index}] must be an object`)
    }
    const mode = item as Record<string, unknown>
    if (typeof mode.name !== "string" || !mode.name) throw new ParityConfigError(path, `modes[${index}] needs name`)
    return {
      name: mode.name,
      description: typeof mode.description === "string" ? mode.description : undefined,
      prompt: typeof mode.prompt === "string" ? mode.prompt : undefined,
      tools: stringArray(mode.tools),
      denyTools: stringArray(mode.denyTools),
      permissions: permissions(mode.permissions),
    }
  })
}

export function loadPermissions(root: string): readonly PermissionRule[] {
  const path = join(craftcodeDir(root), "permissions.json")
  if (!existsSync(path)) return []
  const parsed = readJson<unknown>(path, [])
  if (!Array.isArray(parsed)) throw new ParityConfigError(path, "permissions must be an array")
  return permissions(parsed)
}

export function loadParityConfig(root: string): ParityConfig {
  const mcp = loadMcpConfig(root)
  return {
    mcp,
    hooks: loadHooks(root),
    agents: loadAgents(root),
    modes: loadModes(root),
    permissions: loadPermissions(root),
    compaction: defaultConfig().compaction,
    tasks: defaultConfig().tasks,
    telemetry: defaultConfig().telemetry,
    router: defaultConfig().router,
    freeBuffer: defaultConfig().freeBuffer,
    ollama: defaultConfig().ollama,
  }
}