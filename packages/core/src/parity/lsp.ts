import { spawn } from "node:child_process"
import { pathToFileURL } from "node:url"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

export interface LspDiagnostic {
  readonly range: { readonly start: { line: number; character: number }; readonly end: { line: number; character: number } }
  readonly message: string
  readonly severity?: number
  readonly code?: string | number
  readonly source?: string
}

export interface LspServerSpec {
  readonly command: string
  readonly args?: readonly string[]
  readonly env?: Record<string, string>
  readonly cwd?: string
  readonly timeoutMs?: number
}

export interface Diagnostic {
  readonly uri: string
  readonly diagnostics: readonly LspDiagnostic[]
}

interface Pending {
  readonly resolve: (value: unknown) => void
  readonly reject: (reason: unknown) => void
  readonly timer: ReturnType<typeof setTimeout>
}

const LANGUAGE_IDS: Record<string, string> = {
  ".ts": "typescript",
  ".tsx": "typescriptreact",
  ".js": "javascript",
  ".jsx": "javascriptreact",
  ".json": "json",
  ".css": "css",
  ".scss": "scss",
  ".rs": "rust",
  ".py": "python",
  ".go": "go",
  ".java": "java",
  ".c": "c",
  ".cpp": "cpp",
  ".hpp": "cpp",
  ".sh": "shellscript",
  ".html": "html",
  ".md": "markdown",
}

export function languageId(filePath: string): string {
  const index = filePath.lastIndexOf(".")
  return index >= 0 ? LANGUAGE_IDS[filePath.slice(index)] ?? "plaintext" : "plaintext"
}

export class LspClient {
  readonly #child: ReturnType<typeof spawn>
  readonly #pending = new Map<string, Pending>()
  readonly #diagnostics = new Map<string, readonly LspDiagnostic[]>()
  #nextId = 1
  #buffer = ""
  readonly #timeoutMs: number
  #closed = false

  constructor(spec: LspServerSpec) {
    this.#timeoutMs = spec.timeoutMs ?? 30_000
    this.#child = spawn(spec.command, [...(spec.args ?? [])], {
      cwd: spec.cwd,
      env: { ...process.env, ...spec.env },
      stdio: ["pipe", "pipe", "pipe"],
    })
    this.#child.stderr?.on("data", () => undefined)
    this.#child.stdout?.on("data", (chunk: Buffer) => this.#feed(chunk.toString()))
  }

  #feed(text: string): void {
    this.#buffer += text
    while (true) {
      const headerEnd = this.#buffer.indexOf("\r\n\r\n")
      if (headerEnd < 0) break
      const header = this.#buffer.slice(0, headerEnd)
      const lengthMatch = /Content-Length:\s*(\d+)/i.exec(header)
      if (!lengthMatch) {
        this.#buffer = this.#buffer.slice(headerEnd + 4)
        continue
      }
      const bodyStart = headerEnd + 4
      const total = bodyStart + Number(lengthMatch[1])
      if (this.#buffer.length < total) break
      const body = this.#buffer.slice(bodyStart, total)
      this.#buffer = this.#buffer.slice(total)
      this.#handle(JSON.parse(body))
    }
  }

  #handle(message: unknown) {
    if (typeof message !== "object" || message === null) return
    const record = message as { id?: number | string; method?: string; params?: unknown; result?: unknown; error?: unknown }
    if (record.id !== undefined) {
      const pending = this.#pending.get(String(record.id))
      if (!pending) return
      clearTimeout(pending.timer)
      this.#pending.delete(String(record.id))
      if (record.error) pending.reject(new Error(JSON.stringify(record.error)))
      else pending.resolve(record.result)
      return
    }
    if (record.method === "textDocument/publishDiagnostics") {
      const params = record.params as { uri: string; diagnostics?: LspDiagnostic[] }
      this.#diagnostics.set(params.uri, params.diagnostics ?? [])
    }
  }

  #send(message: Record<string, unknown>): void {
    const body = JSON.stringify(message)
    this.#child.stdin?.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }

  #request(method: string, params: unknown, timeoutMs = this.#timeoutMs): Promise<unknown> {
    if (this.#closed) return Promise.reject(new Error("LSP client is closed"))
    const id = this.#nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(String(id))
        reject(new Error(`LSP request "${method}" timed out`))
      }, timeoutMs)
      this.#pending.set(String(id), { resolve, reject, timer })
      this.#send({ jsonrpc: "2.0", id, method, params })
    })
  }

  #notify(method: string, params: unknown): void {
    this.#send({ jsonrpc: "2.0", method, params })
  }

  async initialize(root: string): Promise<void> {
    await this.#request("initialize", {
      processId: process.pid,
      rootUri: pathToFileURL(resolve(root)).toString(),
      capabilities: {
        textDocumentSync: { openClose: true, change: 2 },
        diagnostics: true,
      },
    })
    this.#notify("initialized", {})
  }

  async didOpen(filePath: string): Promise<void> {
    const uri = pathToFileURL(resolve(filePath)).toString()
    this.#diagnostics.delete(uri)
    this.#notify("textDocument/didOpen", {
      textDocument: { uri, languageId: languageId(filePath), version: 1, text: readFileSync(filePath, "utf8") },
    })
  }

  async diagnostics(filePath: string, timeoutMs = 5_000): Promise<readonly LspDiagnostic[]> {
    const uri = pathToFileURL(resolve(filePath)).toString()
    const start = Date.now()
    while (Date.now() - start < timeoutMs) {
      const diagnostics = this.#diagnostics.get(uri)
      if (diagnostics) return diagnostics
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    return []
  }

  async stop(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    try {
      await this.#request("shutdown", null, 2_000)
    } catch {
      // ignore shutdown errors
    }
    this.#notify("exit", null)
    this.#child.kill()
  }
}

export async function diagnosticsForFile(
  root: string,
  filePath: string,
  server: LspServerSpec,
  timeoutMs = 5_000,
): Promise<Diagnostic> {
  const client = new LspClient(server)
  try {
    await client.initialize(root)
    await client.didOpen(filePath)
    return { uri: pathToFileURL(resolve(filePath)).toString(), diagnostics: await client.diagnostics(filePath, timeoutMs) }
  } finally {
    await client.stop()
  }
}

export function formatDiagnostics(diagnostic: LspDiagnostic, filePath: string): string {
  const severity = diagnostic.severity === 1 ? "error" : diagnostic.severity === 2 ? "warning" : "info"
  const code = diagnostic.code === undefined ? "" : ` [${diagnostic.code}]`
  return `${filePath}:${diagnostic.range.start.line + 1}:${diagnostic.range.start.character + 1}: ${severity}: ${diagnostic.message}${code}`
}

export async function analyzeAfterEdits(
  root: string,
  files: readonly string[],
  server: LspServerSpec,
  timeoutMs = 5_000,
): Promise<readonly string[]> {
  const client = new LspClient(server)
  try {
    await client.initialize(root)
    for (const file of files) await client.didOpen(file)
    const output: string[] = []
    for (const file of files) {
      const diagnostics = await client.diagnostics(file, timeoutMs)
      for (const diagnostic of diagnostics) output.push(formatDiagnostics(diagnostic, file))
    }
    return output
  } finally {
    await client.stop()
  }
}