import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { loadCommands, parseCommand } from "./commands.js"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-commands-"))
  mkdirSync(join(root, ".craftcode", "commands"), { recursive: true })
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("custom commands", () => {
  test("loads markdown commands and expands arguments", () => {
    writeFileSync(
      join(root, ".craftcode", "commands", "review.md"),
      "---\nname: review\ndescription: Review a change\nargumentHint: <path>\n---\nReview $ARGUMENTS for correctness. Focus on $1 and $2.\n",
    )
    const commands = loadCommands(root)
    expect(commands).toHaveLength(1)
    const parsed = parseCommand("/review src/index.ts extra", commands)
    expect(parsed?.prompt).toBe("Review src/index.ts extra for correctness. Focus on src/index.ts and extra.")
  })

  test("returns undefined for unknown commands", () => {
    writeFileSync(join(root, ".craftcode", "commands", "test.md"), "---\nname: test\n---\nrun tests\n")
    expect(parseCommand("/nope", loadCommands(root))).toBeUndefined()
    expect(parseCommand("plain text", loadCommands(root))).toBeUndefined()
  })
})