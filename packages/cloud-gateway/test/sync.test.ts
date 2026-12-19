import { mkdtempSync } from "node:fs"
import { rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Database } from "bun:sqlite"
import { afterEach, describe, expect, test } from "bun:test"
import { readSyncDelta, type SyncState } from "../src/sync"

const SCHEMA = `
CREATE TABLE session_v2 (id TEXT PRIMARY KEY, title TEXT, directory TEXT, time_created INTEGER, time_updated INTEGER);
CREATE TABLE session_message (id TEXT PRIMARY KEY, session_id TEXT, type TEXT, seq INTEGER, time_created INTEGER, time_updated INTEGER, data TEXT);
CREATE TABLE session_part (message_id TEXT, session_id TEXT, ordinal INTEGER, type TEXT, call_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT);
`

const HOUR = 60 * 60 * 1000
const WEEK = 7 * 24 * HOUR

function emptyState(): SyncState {
  return { messageCursor: 0, sessionCursor: 0, partCursor: 0 }
}

async function removeDirectory(directory: string): Promise<void> {
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      await rm(directory, { recursive: true, force: true })
      return
    } catch (error) {
      if ((error as { code?: string }).code !== "EBUSY") throw error
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
}

function run(db: Database, sql: string, params: unknown[]): void {
  db.prepare(sql).run(...params)
}

function insertMessage(db: Database, id: string, sessionId: string, timeUpdated: number, seq = 1): void {
  run(
    db,
    "INSERT INTO session_message (id, session_id, type, seq, time_created, time_updated, data) VALUES (?, ?, 'user', ?, ?, ?, ?)",
    [id, sessionId, seq, timeUpdated - 60_000, timeUpdated, JSON.stringify({ text: `texto ${id}` })],
  )
}

function insertPart(db: Database, messageId: string, sessionId: string, ordinal: number, timeUpdated: number, text: string): void {
  run(
    db,
    "INSERT INTO session_part (message_id, session_id, ordinal, type, call_id, time_created, time_updated, data) VALUES (?, ?, ?, 'text', NULL, ?, ?, ?)",
    [messageId, sessionId, ordinal, timeUpdated - 30_000, timeUpdated, JSON.stringify({ type: "text", text })],
  )
}

describe("readSyncDelta", () => {
  const directories: string[] = []
  const databases: Database[] = []

afterEach(async () => {
    for (const db of databases.splice(0)) db.close()
    await Promise.all(directories.splice(0).map(removeDirectory))
  })

  function setup(): { dbPath: string; db: Database } {
    const directory = mkdtempSync(join(tmpdir(), "craftcode-sync-"))
    directories.push(directory)
    const dbPath = join(directory, "opencode.db")
    const db = new Database(dbPath)
    db.exec(SCHEMA)
    databases.push(db)
    return { dbPath, db }
  }

  test("uploads recent sessions, messages and complete parts on the first sync", () => {
    const now = Date.now()
    const { dbPath, db } = setup()

    run(db, "INSERT INTO session_v2 (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)", ["s1", "Sesión uno", "/tmp/uno", now - 3 * HOUR, now - 2 * HOUR])
    run(db, "INSERT INTO session_v2 (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)", ["s2", "Sesión dos", "/tmp/dos", now - 4 * HOUR, now - 3 * HOUR])
    run(db, "INSERT INTO session_v2 (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)", ["s3", "Vieja", "/tmp/vieja", now - 10 * 24 * HOUR, now - 10 * 24 * HOUR])

    insertMessage(db, "m1", "s1", now - 2 * HOUR, 1)
    insertMessage(db, "m2", "s1", now - HOUR, 2)
    insertMessage(db, "m3", "s2", now - 3 * HOUR, 3)
    insertMessage(db, "m4", "s2", now - 10 * 24 * HOUR, 4)
    insertPart(db, "m1", "s1", 0, now - 2 * HOUR, "parte 1")
    insertPart(db, "m1", "s1", 1, now - 2 * HOUR + 1000, "parte 2")
    insertPart(db, "m2", "s1", 0, now - HOUR, "parte de m2")

    const delta = readSyncDelta(dbPath, emptyState(), WEEK)
    const messageIds = delta.messages.map((message) => message.message_id)

    expect(delta.sessions.map((session) => session.session_id).sort()).toEqual(["s1", "s2"])
    expect(messageIds.sort()).toEqual(["m1", "m2", "m3"])
    expect(delta.parts).toBe(3)

    const m1 = delta.messages.find((message) => message.message_id === "m1")
    expect(m1).toBeDefined()
    expect(JSON.parse(m1!.parts)).toHaveLength(2)

    
  })

  test("picks up changed messages and new parts on old messages incrementally", () => {
    const now = Date.now()
    const { dbPath, db } = setup()

    run(db, "INSERT INTO session_v2 (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)", ["s1", "Sesión", "/tmp/uno", now - 10 * 24 * HOUR, now - 2 * HOUR])
    insertMessage(db, "old", "s1", now - 10 * 24 * HOUR, 1)
    insertPart(db, "old", "s1", 0, now - 10 * 24 * HOUR, "viejo")
    insertMessage(db, "changed", "s1", now - 2 * HOUR, 2)
    insertPart(db, "changed", "s1", 0, now - 2 * HOUR, "original")

    const first = readSyncDelta(dbPath, emptyState(), WEEK)
    expect(first.messages.map((message) => message.message_id)).toEqual(["changed"])
    expect(first.parts).toBe(1)

run(db, "UPDATE session_message SET time_updated = ? WHERE id = ?", [now - 30 * 60 * 1000, "changed"])
    insertPart(db, "old", "s1", 1, now - 20 * 60 * 1000, "nuevo en la vieja")

    const second = readSyncDelta(dbPath, first.state, WEEK)
    const ids = second.messages.map((message) => message.message_id)
    expect(ids).toContain("changed")
    expect(ids).toContain("old")

    const old = second.messages.find((message) => message.message_id === "old")
    expect(old).toBeDefined()
    expect(JSON.parse(old!.parts)).toHaveLength(2)

    
  })

  test("excludes messages that are still being updated", () => {
    const now = Date.now()
    const { dbPath, db } = setup()

    run(db, "INSERT INTO session_v2 (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)", ["s1", "Sesión", "/tmp/uno", now - HOUR, now - HOUR])
    insertMessage(db, "settled", "s1", now - 5 * 60 * 1000)
    insertMessage(db, "streaming", "s1", now - 30 * 1000)

    const delta = readSyncDelta(dbPath, emptyState(), WEEK)
    expect(delta.messages.map((message) => message.message_id)).toEqual(["settled"])

    
  })

  test("reports no changes when the cursors are current", () => {
    const now = Date.now()
    const { dbPath, db } = setup()

    run(db, "INSERT INTO session_v2 (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)", ["s1", "Sesión", "/tmp/uno", now - HOUR, now - HOUR])
    insertMessage(db, "m1", "s1", now - HOUR)

    const first = readSyncDelta(dbPath, emptyState(), WEEK)
    expect(first.messages).toHaveLength(1)

    const second = readSyncDelta(dbPath, first.state, WEEK)
    expect(second.sessions).toHaveLength(0)
    expect(second.messages).toHaveLength(0)
    expect(second.parts).toBe(0)

    
  })
})