import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { craftcodeDir, parseFrontmatter } from "./config.js"

export interface MemoryEntry {
  readonly id: string
  readonly title: string
  readonly content: string
  readonly createdAt: string
  readonly tags: readonly string[]
  readonly path: string
}

export interface MemoryInput {
  readonly title: string
  readonly content: string
  readonly tags?: readonly string[]
}

export class MemoryBank {
  readonly #dir: string

  constructor(root: string) {
    this.#dir = join(craftcodeDir(root), "memory")
    mkdirSync(this.#dir, { recursive: true })
  }

  append(input: MemoryInput): MemoryEntry {
    const id = `${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}-${input.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`
    const path = join(this.#dir, `${id}.md`)
    const frontmatter = [
      "---",
      `title: ${JSON.stringify(input.title)}`,
      `createdAt: ${new Date().toISOString()}`,
      `tags: [${(input.tags ?? []).map((tag) => JSON.stringify(tag)).join(", ")}]`,
      "---",
      "",
      input.content,
      "",
    ].join("\n")
    writeFileSync(path, frontmatter)
    return { id, title: input.title, content: input.content, createdAt: new Date().toISOString(), tags: input.tags ?? [], path }
  }

  list(): readonly MemoryEntry[] {
    if (!existsSync(this.#dir)) return []
    return readdirSync(this.#dir)
      .filter((file) => file.endsWith(".md"))
      .sort()
      .map((file) => {
        const path = join(this.#dir, file)
        const { data, body } = parseFrontmatter(readFileSync(path, "utf8"))
        return {
          id: file.replace(/\.md$/, ""),
          title: typeof data.title === "string" ? data.title : file.replace(/\.md$/, ""),
          content: body,
          createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
          tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
          path,
        }
      })
      .reverse()
  }

  search(query: string, limit = 5): readonly MemoryEntry[] {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean)
    return this.list()
      .map((entry) => {
        const text = `${entry.title} ${entry.content} ${entry.tags.join(" ")}`.toLowerCase()
        const score = terms.reduce((total, term) => total + (text.includes(term) ? 1 : 0), 0)
        return { entry, score }
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || b.entry.createdAt.localeCompare(a.entry.createdAt))
      .slice(0, limit)
      .map((item) => item.entry)
  }

  render(query?: string): string {
    const entries = query ? this.search(query) : this.list().slice(0, 20)
    if (entries.length === 0) return "No memory entries yet."
    return entries
      .map((entry) => `### ${entry.title}\n${entry.content}`)
      .join("\n\n")
  }
}