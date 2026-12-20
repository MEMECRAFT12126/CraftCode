import { mkdtempSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createMcpTools, McpClient, type McpSession } from "./mcp.js"

let root: string
let session: McpSession | undefined

const serverScript = (toolResponse: unknown) => `import { createInterface } from "node:readline"

const lines = createInterface({ input: process.stdin })
lines.on("line", (line) => {
  const message = JSON.parse(line)
  if (message.method === "initialize") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { protocolVersion: "2024-11-05", capabilities: {}, serverInfo: { name: "fake", version: "1" } } }) + "\\n")
  } else if (message.method === "tools/list") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "echo", description: "echo input", inputSchema: { type: "object", properties: { value: { type: "string" } }, required: ["value"] } }] } }) + "\\n")
  } else if (message.method === "tools/call") {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: ${JSON.stringify(toolResponse)} }) + "\\n")
  }
})
`

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-mcp-"))
  writeFileSync(join(root, "server.mjs"), serverScript({ content: [{ type: "text", text: "pong" }], isError: false }))
})

afterEach(() => {
  void session?.close()
  rmSync(root, { recursive: true, force: true })
})

describe("MCP client", () => {
  test("lists and calls tools over stdio", async () => {
    const client = new McpClient({ command: "bun", args: [join(root, "server.mjs")] })
    const tools = await client.listTools()
    expect(tools.map((tool) => tool.name)).toEqual(["echo"])
    const result = await client.callTool("echo", { value: "hi" })
    expect(result).toEqual({ content: [{ type: "text", text: "pong" }], isError: false })
    await client.close()
  })

  test("exposes namespaced tools with per-tool approval", async () => {
    session = await createMcpTools(
      { servers: { test: { command: "bun", args: [join(root, "server.mjs")] } }, tools: { echo: { action: "deny" } } },
      { approve: async () => true },
    )
    expect(session.tools.map((tool) => tool.name)).toEqual(["mcp__test__echo"])
    await expect(session.tools[0]!.execute({ value: "x" }, { approve: async () => true })).rejects.toThrow("approval denied")
  })

  test("approves allowed tools", async () => {
    session = await createMcpTools({ servers: { test: { command: "bun", args: [join(root, "server.mjs")] } } }, {
      approve: async (tool) => tool === "mcp__test__echo",
    })
    const result = await session.tools[0]!.execute({ value: "x" }, { approve: async () => true })
    expect(result).toEqual({ content: [{ type: "text", text: "pong" }], isError: false })
  })
})