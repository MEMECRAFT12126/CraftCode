import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { dispatchHooks } from "./hooks.js"

let root: string
let log: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-hooks-"))
  log = join(root, "log.txt")
  writeFileSync(
    join(root, "hook.mjs"),
    'import { appendFileSync } from "node:fs"\nappendFileSync(process.env.HOOK_LOG, JSON.stringify({ event: process.env.CRAFTCODE_EVENT, tool: process.env.CRAFTCODE_TOOL, input: process.env.CRAFTCODE_INPUT }) + "\\n")\n',
  )
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("hooks", () => {
  test("runs matching hooks with environment variables", async () => {
    const results = await dispatchHooks(
      { "pre-tool": [{ command: "bun hook.mjs", matcher: "write" }] },
      "pre-tool",
      { tool: "write", input: { path: "a.ts" }, cwd: root, env: { HOOK_LOG: log } },
      root,
    )
    expect(results).toHaveLength(1)
    expect(results[0]!.ok).toBe(true)
    const lines = readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line))
    expect(lines[0]).toEqual({ event: "pre-tool", tool: "write", input: '{"path":"a.ts"}' })
  })

  test("supports session events and failOnError", async () => {
    const results = await dispatchHooks(
      { "session-start": [{ command: "bun hook.mjs" }], "post-tool": [{ command: "exit 3", failOnError: true }] },
      "session-start",
      { cwd: root, env: { HOOK_LOG: log } },
      root,
    )
    expect(results).toHaveLength(1)
    await expect(
      dispatchHooks(
        { "post-tool": [{ command: "exit 3", failOnError: true }] },
        "post-tool",
        { cwd: root },
        root,
      ),
    ).rejects.toThrow("hook failed")
  })
})