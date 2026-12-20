import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { craftcodeDir, parseFrontmatter } from "./config.js"

export interface Skill {
  readonly name: string
  readonly description: string
  readonly instructions: string
  readonly path: string
}

export function loadSkills(root: string): readonly Skill[] {
  const rootDir = join(craftcodeDir(root), "skills")
  if (!existsSync(rootDir)) return []
  return readdirSync(rootDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(rootDir, entry.name, "SKILL.md"))
    .filter((path) => existsSync(path))
    .sort()
    .map((path) => {
      const { data, body } = parseFrontmatter(readFileSync(path, "utf8"))
      const name = typeof data.name === "string" ? data.name : path.split(/[\\/]/).slice(-2)[0]!
      return {
        name,
        description: typeof data.description === "string" ? data.description : "",
        instructions: body,
        path,
      }
    })
}

export function selectSkills(skills: readonly Skill[], names: readonly string[]): readonly Skill[] {
  if (names.length === 0) return skills
  const selected = new Set(names)
  return skills.filter((skill) => selected.has(skill.name))
}

export function skillsPrompt(skills: readonly Skill[]): string {
  if (skills.length === 0) return ""
  return [
    "Available skills:",
    ...skills.map((skill) => `- ${skill.name}: ${skill.description}`),
    "",
    "Load a skill with `/skill <name>` to include its instructions.",
  ].join("\n")
}