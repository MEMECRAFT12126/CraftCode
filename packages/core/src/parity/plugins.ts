import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { craftcodeDir } from "./config.js"

export interface PluginManifest {
  readonly name: string
  readonly version: string
  readonly entry: string
  readonly tools?: readonly string[]
  readonly modes?: readonly string[]
  readonly hooks?: readonly string[]
}

export interface LoadedPlugin extends PluginManifest {
  readonly directory: string
  readonly toolsAvailable: boolean
}

export function loadLocalPlugins(root: string): readonly LoadedPlugin[] {
  const dir = join(craftcodeDir(root), "plugins")
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(dir, entry.name, "plugin.json"))
    .filter((path) => existsSync(path))
    .sort()
    .map((path) => {
      const manifest = JSON.parse(readFileSync(path, "utf8")) as PluginManifest
      if (!manifest.name || !manifest.entry) throw new Error(`${path}: plugin needs name and entry`)
      return {
        ...manifest,
        directory: join(path, ".."),
        toolsAvailable: existsSync(join(path, "..", manifest.entry)),
      }
    })
}

export function pluginToolNames(plugins: readonly LoadedPlugin[]): readonly string[] {
  return plugins.flatMap((plugin) => plugin.tools ?? [])
}