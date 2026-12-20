import { Database } from "bun:sqlite"
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { randomUUID } from "node:crypto"
import type { SessionRecord } from "./types.js"

export const DEFAULT_DB = ".craftcode/craftcode.db"

interface Row {
  id: string
  title: string
  directory: string
  model: string
  mode: string
  parent_id: string | null
  created_at: number
  updated_at: number
  message_count: number
  summary: string | null
  metadata: string | null
}

function rowToRecord(row: Row): SessionRecord {
  return {
    id: row.id,
    title: row.title,
    directory: row.directory,
    model: row.model,
    mode: row.mode,
    parentID: row.parent_id ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: row.message_count,
    summary: row.summary ?? undefined,
    metadata: row.metadata ? (JSON.parse(row.metadata) as Record<string, unknown>) : undefined,
  }
}

export class SessionCatalog {
  readonly #db: Database
  readonly #dir: string

  constructor(dbPath = process.env.CRAFTCODE_SESSIONS_DB ?? DEFAULT_DB) {
    this.#dir = dirname(resolve(dbPath))
    mkdirSync(this.#dir, { recursive: true })
    this.#db = new Database(resolve(dbPath), { create: true })
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        directory TEXT NOT NULL,
        model TEXT NOT NULL,
        mode TEXT NOT NULL,
        parent_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        message_count INTEGER NOT NULL DEFAULT 0,
        summary TEXT,
        metadata TEXT
      );
      CREATE TABLE IF NOT EXISTS messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS messages_session ON messages(session_id, id);
    `)
  }

  create(input: {
    title?: string
    directory: string
    model?: string
    mode?: string
    parentID?: string
    metadata?: Record<string, unknown>
  }): SessionRecord {
    const now = Date.now()
    const record: SessionRecord = {
      id: randomUUID(),
      title: input.title ?? "New session",
      directory: resolve(input.directory),
      model: input.model ?? "default",
      mode: input.mode ?? "build",
      parentID: input.parentID,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
      metadata: input.metadata,
    }
    this.#db.run(
      "INSERT INTO sessions (id, title, directory, model, mode, parent_id, created_at, updated_at, message_count, summary, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?)",
      [
        record.id,
        record.title,
        record.directory,
        record.model,
        record.mode,
        record.parentID ?? null,
        record.createdAt,
        record.updatedAt,
        record.metadata ? JSON.stringify(record.metadata) : null,
      ],
    )
    return record
  }

  list(input: { directory?: string; search?: string; limit?: number } = {}): readonly SessionRecord[] {
    const limit = Math.max(1, input.limit ?? 50)
    const where: string[] = []
    const values: string[] = []
    if (input.directory) {
      where.push("directory = ?")
      values.push(resolve(input.directory))
    }
    if (input.search) {
      where.push("title LIKE ?")
      values.push(`%${input.search}%`)
    }
    const whereSQL = where.length > 0 ? `WHERE ${where.join(" AND ")}` : ""
    const rows = this.#db
      .query(`SELECT * FROM sessions ${whereSQL} ORDER BY updated_at DESC LIMIT ?`)
      .all(...values, limit) as Row[]
    return rows.map(rowToRecord)
  }

  get(id: string): SessionRecord | undefined {
    const row = this.#db.query("SELECT * FROM sessions WHERE id = ?").get(id) as Row | undefined
    return row ? rowToRecord(row) : undefined
  }

  appendMessage(id: string, role: string, content: string): SessionRecord {
    const existing = this.get(id)
    if (!existing) throw new Error(`session not found: ${id}`)
    const transcript = this.transcriptPath(id)
    mkdirSync(dirname(transcript), { recursive: true })
    writeFileSync(transcript, `${JSON.stringify({ role, content, createdAt: Date.now() })}\n`, { flag: "a" })
    const updatedAt = Date.now()
    this.#db.run("UPDATE sessions SET updated_at = ?, message_count = message_count + 1 WHERE id = ?", [updatedAt, id])
    return { ...existing, updatedAt, messageCount: existing.messageCount + 1 }
  }

  setSummary(id: string, summary: string): SessionRecord | undefined {
    const existing = this.get(id)
    if (!existing) return undefined
    this.#db.run("UPDATE sessions SET summary = ?, updated_at = ? WHERE id = ?", [summary, Date.now(), id])
    return { ...existing, summary }
  }

  delete(id: string): boolean {
    const existing = this.get(id)
    if (!existing) return false
    this.#db.run("DELETE FROM messages WHERE session_id = ?", [id])
    this.#db.run("DELETE FROM sessions WHERE id = ?", [id])
    rmSync(this.transcriptPath(id), { force: true })
    return true
  }

  resume(id: string): { session: SessionRecord; messages: readonly { role: string; content: string; createdAt: number }[] } {
    const session = this.get(id)
    if (!session) throw new Error(`session not found: ${id}`)
    const path = this.transcriptPath(id)
    const messages = existsSync(path)
      ? (readFileSync(path, "utf8")
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => JSON.parse(line) as { role: string; content: string; createdAt: number }))
      : []
    return { session, messages }
  }

  transcriptPath(id: string): string {
    return join(this.#dir, "transcripts", `${id}.jsonl`)
  }

  close(): void {
    this.#db.close()
  }
}