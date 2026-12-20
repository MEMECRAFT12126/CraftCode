import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { craftcodeDir, loadMcpConfig, writeJsonFile } from "./config.js"
import type { McpServerSpec, McpToolApproval, ParityMcpConfig } from "./types.js"

export interface MarketplaceEntry {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly repository: string
  readonly server: McpServerSpec
  readonly tools?: Record<string, string>
}

export function searchMarketplace(catalog: readonly MarketplaceEntry[], query: string): readonly MarketplaceEntry[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
  return catalog.filter((entry) => {
    const text = `${entry.id} ${entry.name} ${entry.description} ${entry.repository}`.toLowerCase()
    return terms.every((term) => text.includes(term))
  })
}

export function readCatalog(path: string): readonly MarketplaceEntry[] {
  if (!existsSync(path)) return []
  const parsed = JSON.parse(readFileSync(path, "utf8")) as MarketplaceEntry[]
  return Array.isArray(parsed) ? parsed : []
}

export function installEntry(root: string, catalog: readonly MarketplaceEntry[], id: string): ParityMcpConfig {
  const entry = catalog.find((item) => item.id === id)
  if (!entry) throw new Error(`marketplace entry not found: ${id}`)
  const config = loadMcpConfig(root)
  return {
    ...config,
    servers: {
      ...config.servers,
      [entry.id]: entry.server,
    },
    tools: {
      ...config.tools,
      ...Object.fromEntries(Object.keys(entry.tools ?? {}).map((tool) => [`${entry.id}.${tool}`, { action: "ask" as const, reason: `MCP tool ${tool} from ${entry.name}` }])),
    },
  }
}

export function writeMcpConfig(root: string, config: ParityMcpConfig): void {
  const path = join(craftcodeDir(root), "mcp.json")
  mkdirSync(dirname(path), { recursive: true })
  writeJsonFile(path, {
    servers: config.servers,
    tools: config.tools,
    startupTimeoutMs: config.startupTimeoutMs,
  })
}

export function uninstallEntry(root: string, id: string): ParityMcpConfig {
  const config = loadMcpConfig(root)
  const servers = { ...config.servers }
  delete servers[id]
  const tools: Record<string, McpToolApproval> = {}
  for (const [key, value] of Object.entries(config.tools ?? {})) {
    if (!key.startsWith(`${id}.`)) tools[key] = value
  }
  const next = { ...config, servers, tools }
  writeMcpConfig(root, next)
  return next
}