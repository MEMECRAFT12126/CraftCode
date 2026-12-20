import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { analyzeAfterEdits, LspClient } from "./lsp.js"

let root: string

const serverScript = `let buffer = ""
process.stdin.on("data", (chunk) => {
  buffer += chunk.toString()
  while (true) {
    const headerEnd = buffer.indexOf("\\r\\n\\r\\n")
    if (headerEnd < 0) break
    const header = buffer.slice(0, headerEnd)
    const length = Number(/Content-Length: (\\d+)/.exec(header)[1])
    const body = buffer.slice(headerEnd + 4, headerEnd + 4 + length)
    buffer = buffer.slice(headerEnd + 4 + length)
    const message = JSON.parse(body)
    const send = (result) => {
      const response = JSON.stringify({ jsonrpc: "2.0", id: message.id, result })
      process.stdout.write("Content-Length: " + Buffer.byteLength(response) + "\\r\\n\\r\\n" + response)
    }
    if (message.method === "initialize") send({ capabilities: {} })
    else if (message.method === "shutdown") send(null)
    else if (message.method === "textDocument/didOpen") {
      const uri = message.params.textDocument.uri
      const bad = message.params.textDocument.text.includes("error")
      const notification = JSON.stringify({
        jsonrpc: "2.0",
        method: "textDocument/publishDiagnostics",
        params: {
          uri,
          diagnostics: bad
            ? [{ range: { start: { line: 0, character: 0 }, end: { line: 0, character: 5 } }, message: "simulated error", severity: 1, code: "FAKE" }]
            : [],
        },
      })
      process.stdout.write("Content-Length: " + Buffer.byteLength(notification) + "\\r\\n\\r\\n" + notification)
    }
  }
})
`

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-lsp-"))
  writeFileSync(join(root, "server.mjs"), serverScript)
  writeFileSync(join(root, "bad.ts"), "const value: number = error\n")
  writeFileSync(join(root, "good.ts"), "const value: number = 1\n")
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("LSP", () => {
  test("reports diagnostics after opening files", async () => {
    const output = await analyzeAfterEdits(root, [join(root, "bad.ts"), join(root, "good.ts")], {
      command: "bun",
      args: [join(root, "server.mjs")],
    })
    expect(output).toHaveLength(1)
    expect(output[0]).toContain("bad.ts")
    expect(output[0]).toContain("simulated error")
  })

  test("client can initialize and read diagnostics", async () => {
    const client = new LspClient({ command: "bun", args: [join(root, "server.mjs")] })
    try {
      await client.initialize(root)
      await client.didOpen(join(root, "bad.ts"))
      const diagnostics = await client.diagnostics(join(root, "bad.ts"))
      expect(diagnostics).toHaveLength(1)
      expect(diagnostics[0]!.message).toBe("simulated error")
    } finally {
      await client.stop()
    }
  })
})