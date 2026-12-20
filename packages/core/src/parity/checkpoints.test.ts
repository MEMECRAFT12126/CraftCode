import { mkdirSync, writeFileSync, readFileSync } from "node:fs"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { CheckpointStore, createCheckpoint, listCheckpoints, restoreCheckpoint } from "./checkpoints.js"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-checkpoints-"))
  mkdirSync(join(root, "src"), { recursive: true })
  writeFileSync(join(root, "src", "a.txt"), "one")
  writeFileSync(join(root, "src", "b.txt"), "two")
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("checkpoints", () => {
  test("snapshots files and restores them", () => {
    const checkpoint = createCheckpoint(root, "before edit")
    writeFileSync(join(root, "src", "a.txt"), "changed")
    writeFileSync(join(root, "src", "new.txt"), "new")
    const result = restoreCheckpoint(root, checkpoint.id)
    expect(result.restored).toEqual(["src/a.txt", "src/b.txt"])
    expect(result.removed).toEqual(["src/new.txt"])
    expect(readFileSync(join(root, "src", "a.txt"), "utf8")).toBe("one")
    expect(readFileSync(join(root, "src", "b.txt"), "utf8")).toBe("two")
    expect(() => readFileSync(join(root, "src", "new.txt"), "utf8")).toThrow()
  })

  test("removes files that were added after the snapshot", () => {
    const checkpoint = createCheckpoint(root, "before new file")
    writeFileSync(join(root, "src", "c.txt"), "added later")
    const result = restoreCheckpoint(root, checkpoint.id)
    expect(result.restored).toEqual(["src/a.txt", "src/b.txt"])
    expect(result.removed).toEqual(["src/c.txt"])
    expect(() => readFileSync(join(root, "src", "c.txt"), "utf8")).toThrow()
  })

  test("lists checkpoints and prunes to the configured maximum", () => {
    const store = new CheckpointStore(root, { max: 2 })
    const first = store.create({ label: "one", files: ["src/a.txt"] })
    store.create({ label: "two", files: ["src/a.txt"] })
    store.create({ label: "three", files: ["src/a.txt"] })
    expect(listCheckpoints(root).map((item) => item.label)).toEqual(["three", "two"])
    expect(store.get(first.id)).toBeUndefined()
  })
})