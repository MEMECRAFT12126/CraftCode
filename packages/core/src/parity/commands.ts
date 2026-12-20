import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { craftcodeDir, parseFrontmatter, ParityConfigError } from "./config.js"

export interface CommandDefinition {
  readonly name: string
  readonly description: string
  readonly argumentHint?: string
  readonly prompt: string
}

export interface ParsedCommand {
  readonly name: string
  readonly args: readonly string[]
  readonly prompt: string
}

export function expandArguments(template: string, args: readonly string[]): string {
  let result = template.replace(/\$ARGUMENTS/g, args.join(" "))
  result = result.replace(/\$\{(\w+)\}/g, (_match, name: string) => args[Number(name) - 1] ?? "")
  for (let index = 1; index <= 9; index++) {
    result = result.replace(new RegExp(`\\$${index}\\b`, "g"), args[index - 1] ?? "")
  }
  return result
}

export function loadCommands(root: string): readonly CommandDefinition[] {
  const dir = join(craftcodeDir(root), "commands")
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((file) => file.endsWith(".md"))
    .sort()
    .map((file) => {
      const path = join(dir, file)
      const { data, body } = parseFrontmatter(readFileSync(path, "utf8"))
      const name = typeof data.name === "string" ? data.name : file.replace(/\.md$/, "")
      if (!name) throw new ParityConfigError(path, "missing command name")
      return {
        name,
        description: typeof data.description === "string" ? data.description : "",
        argumentHint: typeof data.argumentHint === "string" ? data.argumentHint : undefined,
        prompt: body,
      }
    })
}

export function parseCommand(
  input: string,
  commands: readonly CommandDefinition[],
): ParsedCommand | undefined {
  if (!input.startsWith("/")) return undefined
  const [name, ...rest] = input.slice(1).split(/\s+/)
  if (!name) return undefined
  const command = commands.find((item) => item.name === name)
  if (!command) return undefined
  return {
    name: command.name,
    args: rest.filter((part) => part.length > 0),
    prompt: expandArguments(command.prompt, rest.filter((part) => part.length > 0)),
  }
}

export function commandNames(commands: readonly CommandDefinition[]): readonly string[] {
  return commands.map((command) => command.name)
}