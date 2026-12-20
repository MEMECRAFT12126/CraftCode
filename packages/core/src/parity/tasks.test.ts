import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { TaskQueue } from "./tasks.js"

let queue: TaskQueue
let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-tasks-"))
  queue = new TaskQueue(join(root, "tasks.db"))
})

afterEach(() => {
  queue.close()
  rmSync(root, { recursive: true, force: true })
})

describe("task queue", () => {
  test("enqueues, runs and tracks progress", async () => {
    const first = queue.enqueue("one")
    queue.enqueue("two")
    expect(queue.list()).toHaveLength(2)
    const results = await queue.drain(
      async (task, update) => {
        update(50)
        return `done:${task.prompt}`
      },
      { concurrency: 2 },
    )
    expect(results).toHaveLength(2)
    expect(results.every((result) => result.status === "succeeded")).toBe(true)
    expect(results.every((result) => result.progress === 100)).toBe(true)
    expect(results.map((result) => result.result)).toEqual(["done:one", "done:two"])
    expect(queue.get(first.id)?.startedAt).toBeGreaterThanOrEqual(first.createdAt)
  })

  test("marks failures and cancels queued tasks", async () => {
    const bad = queue.enqueue("bad")
    const cancelled = queue.enqueue("cancelled")
    expect(queue.cancel(cancelled.id)).toBe(true)
    const results = await queue.drain(async (task) => {
      if (task.prompt === "bad") throw new Error("boom")
      return "ok"
    })
    expect(results.find((result) => result.id === bad.id)?.error).toBe("boom")
    expect(queue.get(cancelled.id)?.status).toBe("cancelled")
  })
})