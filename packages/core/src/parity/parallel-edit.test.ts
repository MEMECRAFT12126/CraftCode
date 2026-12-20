import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { applyParallelEdits, parallelEditTool } from "./parallel-edit.js"
import { listCheckpoints } from "./checkpoints.js"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-parallel-"))
  mkdirSync(join(root, "src"), { recursive: true })
  writeFileSync(join(root, "a.txt"), "one")
  writeFileSync(join(root, "b.txt"), "two")
  writeFileSync(join(root, "src/c.txt"), "three")
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("parallel edits", () => {
  test("applies multiple files in one call and checkpoints", async () => {
    const result = await applyParallelEdits(
      root,
      [
        { path: "a.txt", content: "one changed" },
        { path: "b.txt", content: "two changed" },
        { path: "src/c.txt", content: "three changed" },
      ],
    )
    expect(result.edits.every((edit) => edit.status === "applied")).toBe(true)
    expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("one changed")
    expect(readFileSync(join(root, "b.txt"), "utf8")).toBe("two changed")
    expect(readFileSync(join(root, "src/c.txt"), "utf8")).toBe("three changed")
    expect(listCheckpoints(root)).toHaveLength(1)
  })

  test("rolls back when one expected hash conflicts", async () => {
    const result = await applyParallelEdits(root, [
      { path: "a.txt", content: "bad", expectedHash: "stale" },
      { path: "b.txt", content: "should not remain" },
    ])
    expect(result.edits[0]!.status).toBe("conflict")
    expect(result.edits[1]!.status).toBe("applied")
    expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("one")
    expect(readFileSync(join(root, "b.txt"), "utf8")).toBe("two")
  })

  test("exposes the tool schema", () => {
    expect(parallelEditTool.name).toBe("edit_files")
    expect(parallelEditTool.inputSchema.required).toEqual(["edits"])
  })
})