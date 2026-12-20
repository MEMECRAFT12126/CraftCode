import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { createParity } from "./index.js"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-parity-e2e-"))
  mkdirSync(join(root, ".craftcode", "commands"), { recursive: true })
  mkdirSync(join(root, ".craftcode", "agents"), { recursive: true })
  writeFileSync(join(root, ".craftcode", "commands", "review.md"), "---\nname: review\ndescription: Review\n---\nReview $ARGUMENTS\n")
  writeFileSync(join(root, ".craftcode", "agents", "docs.md"), "---\nname: docs\ndescription: Docs\nmode: build\nprompt: Update docs.\n---\n")
  writeFileSync(join(root, "a.txt"), "one")
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe("parity runtime e2e", () => {
  test("loads config, exposes tools and drives sessions, tasks and memory", async () => {
    const parity = await createParity(root)
    try {
      const names = parity.tools.map((tool) => tool.name)
      expect(names).toContain("edit_files")
      expect(names).toContain("agent")
      expect(names).toContain("web_search")
      expect(names).toContain("read_image")
      expect(names).toContain("git_status")
      expect(names).toContain("browser_navigate")
      expect(parity.modes.map((mode) => mode.name)).toContain("architect")
      expect(parity.config.agents?.map((agent) => agent.name)).toContain("docs")

      const edit = parity.tools.find((tool) => tool.name === "edit_files")!
      const result = (await edit.execute({ edits: [{ path: "a.txt", content: "two" }] }, { root })) as {
        edits: readonly { status: string }[]
      }
      expect(result.edits[0]?.status).toBe("applied")

      const session = parity.sessions.create({ title: "E2E", directory: root })
      parity.sessions.appendMessage(session.id, "user", "hello")
      expect(parity.sessions.resume(session.id).messages).toHaveLength(1)

      const task = parity.tasks.enqueue("e2e task")
      const ran = await parity.tasks.run(task.id, async (current, update) => {
        update(50)
        return `done ${current.prompt}`
      })
      expect(ran.status).toBe("succeeded")
      expect(ran.result).toBe("done e2e task")

      const memory = parity.memory.append({ title: "Decision", content: "Use SQLite for local state" })
      expect(parity.memory.search("SQLite").map((item) => item.id)).toContain(memory.id)
    } finally {
      await parity.close()
    }
  })
})