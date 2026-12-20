import { mkdtempSync, rmSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { SessionCatalog } from "./sessions.js"

let catalog: SessionCatalog
let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-sessions-"))
  catalog = new SessionCatalog(join(root, "sessions.db"))
})

afterEach(() => {
  catalog.close()
  rmSync(root, { recursive: true, force: true })
})

describe("session catalog", () => {
  test("creates, lists and resumes sessions", () => {
    const first = catalog.create({ title: "Fix bug", directory: root, model: "test-model" })
    catalog.appendMessage(first.id, "user", "hello")
    catalog.appendMessage(first.id, "assistant", "hi")
    const second = catalog.create({ title: "Other", directory: root })
    const listed = catalog.list()
    expect(listed.map((session) => session.id)).toEqual([second.id, first.id])
    expect(listed[0]!.messageCount).toBe(0)
    expect(listed[1]!.messageCount).toBe(2)
    const resumed = catalog.resume(first.id)
    expect(resumed.session.title).toBe("Fix bug")
    expect(resumed.messages.map((message) => message.content)).toEqual(["hello", "hi"])
  })

  test("supports search, filters and deletes", () => {
    const a = catalog.create({ title: "Alpha", directory: root })
    catalog.create({ title: "Beta", directory: join(root, "other") })
    expect(catalog.list({ search: "alp" }).map((session) => session.id)).toEqual([a.id])
    expect(catalog.list({ directory: join(root, "other") })).toHaveLength(1)
    expect(catalog.delete(a.id)).toBe(true)
    expect(catalog.get(a.id)).toBeUndefined()
    expect(existsRead(a.id)).toBe(false)
  })

  test("stores summaries and metadata", () => {
    const session = catalog.create({ title: "Sum", directory: root, metadata: { tag: "test" } })
    catalog.appendMessage(session.id, "user", "context")
    catalog.setSummary(session.id, "Decided to use SQLite")
    const loaded = catalog.get(session.id)
    expect(loaded?.summary).toBe("Decided to use SQLite")
    expect(loaded?.metadata).toEqual({ tag: "test" })
    expect(readFileSync(catalog.transcriptPath(session.id), "utf8")).toContain("context")
  })
})

function existsRead(id: string): boolean {
  try {
    readFileSync(catalog.transcriptPath(id))
    return true
  } catch {
    return false
  }
}