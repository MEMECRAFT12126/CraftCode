import { Database } from "bun:sqlite"
import { mkdirSync } from "node:fs"
import { dirname, resolve } from "node:path"
import { randomUUID } from "node:crypto"
import type { TaskRecord } from "./types.js"

interface Row {
  id: string
  prompt: string
  status: TaskRecord["status"]
  progress: number
  result: string | null
  error: string | null
  created_at: number
  started_at: number | null
  finished_at: number | null
  parent_id: string | null
  metadata: string | null
}

function toRecord(row: Row): TaskRecord {
  return {
    id: row.id,
    prompt: row.prompt,
    status: row.status,
    progress: row.progress,
    result: row.result ?? undefined,
    error: row.error ?? undefined,
    createdAt: row.created_at,
    startedAt: row.started_at ?? undefined,
    finishedAt: row.finished_at ?? undefined,
    parentID: row.parent_id ?? undefined,
    metadata: row.metadata ? (JSON.parse(row.metadata) as Record<string, unknown>) : undefined,
  }
}

export type TaskExecutor = (
  task: TaskRecord,
  update: (progress: number, patch?: { result?: string; error?: string }) => void,
  signal: AbortSignal,
) => Promise<string>

export class TaskQueue {
  readonly #db: Database

  constructor(dbPath = process.env.CRAFTCODE_TASKS_DB ?? ".craftcode/tasks.db") {
    const resolved = resolve(dbPath)
    mkdirSync(dirname(resolved), { recursive: true })
    this.#db = new Database(resolved, { create: true })
    this.#db.exec(`
      CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        prompt TEXT NOT NULL,
        status TEXT NOT NULL,
        progress INTEGER NOT NULL DEFAULT 0,
        result TEXT,
        error TEXT,
        created_at INTEGER NOT NULL,
        started_at INTEGER,
        finished_at INTEGER,
        parent_id TEXT,
        metadata TEXT
      );
      CREATE INDEX IF NOT EXISTS tasks_status ON tasks(status, created_at);
    `)
  }

  enqueue(prompt: string, metadata?: Record<string, unknown>, parentID?: string): TaskRecord {
    const now = Date.now()
    const record: TaskRecord = {
      id: randomUUID(),
      prompt,
      status: "queued",
      progress: 0,
      createdAt: now,
      parentID,
      metadata,
    }
    this.#db.run(
      "INSERT INTO tasks (id, prompt, status, progress, created_at, parent_id, metadata) VALUES (?, ?, 'queued', 0, ?, ?, ?)",
      [record.id, prompt, now, parentID ?? null, metadata ? JSON.stringify(metadata) : null],
    )
    return record
  }

  list(input: { status?: TaskRecord["status"]; limit?: number } = {}): readonly TaskRecord[] {
    const where = input.status ? "WHERE status = ?" : ""
    const values = input.status ? [input.status] : []
    const rows = this.#db
      .query(`SELECT * FROM tasks ${where} ORDER BY created_at ASC LIMIT ?`)
      .all(...values, Math.max(1, input.limit ?? 100)) as Row[]
    return rows.map(toRecord)
  }

  get(id: string): TaskRecord | undefined {
    const row = this.#db.query("SELECT * FROM tasks WHERE id = ?").get(id) as Row | undefined
    return row ? toRecord(row) : undefined
  }

  #children(parentID: string): Row[] {
    return this.#db
      .query("SELECT * FROM tasks WHERE parent_id = ? AND status = 'queued' ORDER BY created_at ASC")
      .all(parentID) as Row[]
  }

  async #runChildren(parentID: string, executor: TaskExecutor): Promise<void> {
    for (const child of this.#children(parentID)) {
      const current = this.get(child.id)
      if (current?.status === "queued") {
        await this.run(current.id, executor)
      }
    }
  }

  chain(parentID: string, prompt: string, metadata?: Record<string, unknown>): TaskRecord {
    return this.enqueue(prompt, metadata, parentID)
  }

  async run(id: string, executor: TaskExecutor): Promise<TaskRecord> {
    const existing = this.get(id)
    if (!existing) throw new Error(`task not found: ${id}`)
    if (existing.status !== "queued") throw new Error(`task is not queued: ${existing.status}`)
    const now = Date.now()
    this.#db.run("UPDATE tasks SET status = 'running', started_at = ? WHERE id = ?", [now, id])
    const signal = AbortSignal.timeout(24 * 60 * 60 * 1000)
    try {
      const result = await executor(
        { ...existing, status: "running", startedAt: now },
        (progress, patch) => {
          this.#db.run(
            "UPDATE tasks SET progress = ?, result = COALESCE(?, result), error = COALESCE(?, error) WHERE id = ?",
            [Math.max(0, Math.min(100, Math.round(progress))), patch?.result ?? null, patch?.error ?? null, id],
          )
        },
        signal,
      )
      const finishedAt = Date.now()
      this.#db.run("UPDATE tasks SET status = 'succeeded', progress = 100, result = ?, finished_at = ? WHERE id = ?", [
        result,
        finishedAt,
        id,
      ])
      const record: TaskRecord = { ...existing, status: "succeeded", progress: 100, result, finishedAt, startedAt: now }
      await this.#runChildren(id, executor)
      return record
    } catch (error) {
      const finishedAt = Date.now()
      const message = error instanceof Error ? error.message : String(error)
      this.#db.run("UPDATE tasks SET status = 'failed', error = ?, finished_at = ? WHERE id = ?", [
        message,
        finishedAt,
        id,
      ])
      return { ...existing, status: "failed", error: message, finishedAt, startedAt: now }
    }
  }

  async drain(
    executor: TaskExecutor,
    options: { concurrency?: number; signal?: AbortSignal } = {},
  ): Promise<readonly TaskRecord[]> {
    const concurrency = Math.max(1, options.concurrency ?? 2)
    const results: TaskRecord[] = []
    const queued = this.list({ status: "queued" }).filter((task) => {
      if (!task.parentID) return true
      const parent = this.get(task.parentID)
      return parent?.status === "succeeded"
    })
    let index = 0
    const workers = Array.from({ length: Math.min(concurrency, queued.length) }, async () => {
      while (index < queued.length) {
        const current = queued[index++]
        if (!current) return
        if (options.signal?.aborted) {
          this.#db.run("UPDATE tasks SET status = 'cancelled', finished_at = ? WHERE id = ? AND status = 'queued'", [
            Date.now(),
            current.id,
          ])
          continue
        }
        results.push(await this.run(current.id, executor))
      }
    })
    await Promise.all(workers)
    return results
  }

  cancel(id: string): boolean {
    const existing = this.get(id)
    if (!existing || existing.status !== "queued") return false
    this.#db.run("UPDATE tasks SET status = 'cancelled', finished_at = ? WHERE id = ?", [Date.now(), id])
    return true
  }

  close(): void {
    this.#db.close()
  }
}