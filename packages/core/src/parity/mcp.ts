import { spawn } from "node:child_process"
import { createInterface } from "node:readline"
import type { McpServerSpec, ParityMcpConfig } from "./types.js"

export interface McpTool {
  readonly name: string
  readonly description: string
  readonly inputSchema: unknown
  readonly server: string
}

export interface McpToolContext {
  readonly approve: (tool: string, input: unknown) => Promise<boolean>
  readonly signal?: AbortSignal
}

export interface McpToolDefinition {
  readonly name: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
  readonly execute: (input: unknown, context: McpToolContext) => Promise<unknown>
}

export interface McpSession {
  readonly tools: readonly McpToolDefinition[]
  readonly close: () => Promise<void>
}

export class McpError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = "McpError"
  }
}

interface Pending {
  readonly resolve: (value: unknown) => void
  readonly reject: (reason: unknown) => void
  readonly timer: ReturnType<typeof setTimeout>
}

type Transport = {
  readonly request: (method: string, params: unknown, timeoutMs?: number) => Promise<unknown>
  readonly close: () => Promise<void>
}

const DEFAULT_TIMEOUT = 30_000

class StdioTransport implements Transport {
  readonly #child: ReturnType<typeof spawn>
  readonly #pending = new Map<string, Pending>()
  #nextId = 1
  #stderr = ""
  #closed = false

  constructor(spec: { command: string; args?: readonly string[]; env?: Record<string, string>; cwd?: string }) {
    this.#child = spawn(spec.command, [...(spec.args ?? [])], {
      cwd: spec.cwd,
      env: { ...process.env, ...spec.env },
      stdio: ["pipe", "pipe", "pipe"],
    })
    createInterface({ input: this.#child.stdout as never }).on("line", (line) => {
      const trimmed = line.trim()
      if (!trimmed) return
      let message: unknown
      try {
        message = JSON.parse(trimmed)
      } catch {
        return
      }
      this.#handle(message)
    })
    this.#child.stderr?.on("data", (chunk: Buffer) => {
      this.#stderr = (this.#stderr + chunk.toString()).slice(-8_192)
    })
    this.#child.on("exit", (code, signal) => {
      if (this.#closed) return
      const error = new McpError("server-exited", `MCP server exited (${signal ?? code}). ${this.#stderr.trim()}`)
      this.#failAll(error)
    })
  }

  #handle(message: unknown) {
    if (typeof message !== "object" || message === null) return
    const record = message as { id?: number | string; error?: unknown }
    if (record.id === undefined) return
    const pending = this.#pending.get(String(record.id))
    if (!pending) return
    clearTimeout(pending.timer)
    this.#pending.delete(String(record.id))
    if (record.error) pending.reject(new McpError("rpc-error", JSON.stringify(record.error)))
    else pending.resolve((message as { result?: unknown }).result)
  }

  #failAll(error: Error) {
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer)
      pending.reject(error)
    }
    this.#pending.clear()
  }

  request(method: string, params: unknown, timeoutMs = DEFAULT_TIMEOUT): Promise<unknown> {
    if (this.#closed) return Promise.reject(new McpError("closed", "MCP client is closed"))
    const id = String(this.#nextId++)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new McpError("timeout", `MCP request "${method}" timed out`))
      }, timeoutMs)
      this.#pending.set(id, { resolve, reject, timer })
      this.#child.stdin?.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n")
    })
  }

  async close() {
    if (this.#closed) return
    this.#closed = true
    this.#child.stdin?.end()
    this.#child.kill()
    await new Promise<void>((resolve) => this.#child.once("exit", () => resolve()))
  }
}

type Reader = {
  read(): Promise<{ done: boolean; value?: Uint8Array }>
  cancel(): Promise<void>
}

class SseTransport implements Transport {
  readonly #url: string
  readonly #headers: Record<string, string>
  readonly #pending = new Map<string, Pending>()
  #nextId = 1
  readonly #ready: Promise<void>
  #resolveReady!: () => void
  #rejectReady!: (error: unknown) => void
  #endpoint: string | undefined
  #reader: Reader | undefined
  #closed = false

  constructor(url: string, headers: Record<string, string> = {}) {
    this.#url = url
    this.#headers = headers
    this.#ready = new Promise((resolve, reject) => {
      this.#resolveReady = resolve
      this.#rejectReady = reject
    })
    void this.#open()
  }

  async #open() {
    try {
      const response = await fetch(this.#url, { headers: { Accept: "text/event-stream", ...this.#headers } })
      if (!response.body) throw new McpError("transport", "SSE response has no body")
      this.#reader = response.body.getReader() as unknown as Reader
      const decoder = new TextDecoder()
      let buffer = ""
      while (true) {
        const { value, done } = await this.#reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let index: number
        while ((index = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, index).trim()
          buffer = buffer.slice(index + 1)
          if (line.startsWith("endpoint:")) {
            const path = line.slice("endpoint:".length).trim()
            this.#endpoint = new URL(path, this.#url).toString()
            this.#resolveReady()
          } else if (line.startsWith("data:")) {
            const payload = line.slice("data:".length).trim()
            if (!payload) continue
            try {
              this.#handle(JSON.parse(payload))
            } catch {
              // ignore malformed frames
            }
          }
        }
      }
      this.#rejectReady(new McpError("transport", "SSE stream closed before endpoint"))
    } catch (error) {
      this.#rejectReady(error)
    }
  }

  #handle(message: unknown) {
    if (typeof message !== "object" || message === null) return
    const record = message as { id?: number | string; error?: unknown }
    if (record.id === undefined) return
    const pending = this.#pending.get(String(record.id))
    if (!pending) return
    clearTimeout(pending.timer)
    this.#pending.delete(String(record.id))
    if (record.error) pending.reject(new McpError("rpc-error", JSON.stringify(record.error)))
    else pending.resolve((message as { result?: unknown }).result)
  }

  async request(method: string, params: unknown, timeoutMs = DEFAULT_TIMEOUT): Promise<unknown> {
    await this.#ready
    const endpoint = this.#endpoint
    if (this.#closed || !endpoint) throw new McpError("transport", "SSE endpoint is not ready")
    const id = String(this.#nextId++)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new McpError("timeout", `MCP request "${method}" timed out`))
      }, timeoutMs)
      this.#pending.set(id, { resolve, reject, timer })
      fetch(endpoint, {
        method: "POST",
        headers: { Accept: "application/json, text/event-stream", "Content-Type": "application/json", ...this.#headers },
        body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      }).catch((error: unknown) => {
        clearTimeout(timer)
        this.#pending.delete(id)
        reject(new McpError("transport", (error as Error).message))
      })
    })
  }

  async close() {
    if (this.#closed) return
    this.#closed = true
    await this.#reader?.cancel()
  }
}

function transport(spec: McpServerSpec): Transport {
  if ("command" in spec) return new StdioTransport(spec)
  return new SseTransport(spec.url, spec.headers ?? {})
}

export class McpClient {
  readonly #transport: Transport
  readonly #timeoutMs: number
  #tools: readonly McpTool[] | undefined

  constructor(spec: McpServerSpec, timeoutMs = DEFAULT_TIMEOUT) {
    this.#transport = transport(spec)
    this.#timeoutMs = timeoutMs
  }

  async #initialize(): Promise<void> {
    await this.#transport.request(
      "initialize",
      {
        protocolVersion: "2024-11-05",
        capabilities: {},
        clientInfo: { name: "craftcode", version: "1.0.0" },
      },
      this.#timeoutMs,
    )
  }

  async listTools(): Promise<readonly McpTool[]> {
    if (this.#tools) return this.#tools
    await this.#initialize()
    const tools: McpTool[] = []
    let cursor: string | undefined
    do {
      const result = (await this.#transport.request(
        "tools/list",
        cursor ? { cursor } : {},
        this.#timeoutMs,
      )) as { tools?: readonly { name: string; description?: string; inputSchema?: unknown }[]; nextCursor?: string }
      for (const tool of result.tools ?? []) {
        tools.push({
          name: tool.name,
          description: tool.description ?? "",
          inputSchema: tool.inputSchema ?? { type: "object" },
          server: "",
        })
      }
      cursor = result.nextCursor
    } while (cursor)
    this.#tools = tools
    return tools
  }

  async callTool(name: string, input: unknown): Promise<unknown> {
    await this.#initialize()
    return this.#transport.request("tools/call", { name, arguments: input }, this.#timeoutMs)
  }

  async close(): Promise<void> {
    await this.#transport.close()
  }
}

export function configServers(config: ParityMcpConfig): Record<string, McpServerSpec> {
  return config.servers ?? {}
}

export async function createMcpTools(
  config: ParityMcpConfig,
  options: {
    readonly approve?: (tool: string, input: unknown) => Promise<boolean>
    readonly timeoutMs?: number
  } = {},
): Promise<McpSession> {
  const clients = new Map<string, McpClient>()
  const definitions: McpToolDefinition[] = []
  for (const [server, spec] of Object.entries(configServers(config))) {
    const client = new McpClient(spec, options.timeoutMs)
    clients.set(server, client)
    const tools = await client.listTools()
    for (const tool of tools) {
      const toolName = `mcp__${server}__${tool.name}`
      const rule = config.tools?.[tool.name] ?? config.tools?.[toolName]
      definitions.push({
        name: toolName,
        description: `${tool.description} [MCP ${server}]`,
        inputSchema: tool.inputSchema as Record<string, unknown>,
        execute: async (input, context) => {
          const allowed =
            rule?.action === "deny"
              ? false
              : rule?.action === "allow"
                ? true
                : await (options.approve ?? context.approve)(toolName, input)
          if (!allowed) throw new McpError("approval-denied", `Tool approval denied: ${toolName}`)
          return client.callTool(tool.name, input)
        },
      })
    }
  }
  return {
    tools: definitions,
    close: async () => {
      await Promise.all([...clients.values()].map((client) => client.close()))
    },
  }
}