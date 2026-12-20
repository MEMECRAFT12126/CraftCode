import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { craftcodeDir, parseFrontmatter } from "./config.js"
import { expandArguments } from "./commands.js"

export interface PromptDefinition {
  readonly name: string
  readonly description: string
  readonly argumentHint?: string
  readonly content: string
}

export function loadPrompts(root: string): readonly PromptDefinition[] {
  const dir = join(craftcodeDir(root), "prompts")
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => {
      const path = join(dir, file)
      const { data, body } = parseFrontmatter(readFileSync(path, "utf8"))
      const name = typeof data.name === "string" ? data.name : file.replace(/\.md$/, "")
      return {
        name,
        description: typeof data.description === "string" ? data.description : "",
        argumentHint: typeof data.argumentHint === "string" ? data.argumentHint : undefined,
        content: body,
      }
    })
}

export function parsePromptInput(
  input: string,
  prompts: readonly PromptDefinition[],
): { name: string; args: readonly string[]; content: string } | undefined {
  if (!input.startsWith("/")) return undefined
  const [name, ...rest] = input.slice(1).split(/\s+/)
  const prompt = prompts.find((item) => item.name === name)
  if (!prompt) return undefined
  const args = rest.filter((part) => part.length > 0)
  return { name: prompt.name, args, content: expandArguments(prompt.content, args) }
}