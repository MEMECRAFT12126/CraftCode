import { createHash, randomUUID } from "node:crypto"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { join, relative, resolve } from "node:path"
import type { CheckpointRecord } from "./types.js"

export const CHECKPOINT_DIR = ".craftcode/checkpoints"
const MAX_CHECKPOINTS = 50
const SKIP_DIRS = new Set([".git", "node_modules", ".craftcode", "dist", "build", "coverage", ".next", ".turbo"])
const MAX_FILES = 20_000
const MAX_FILE_BYTES = 5 * 1024 * 1024

interface SnapshotFile {
  readonly path: string
  readonly sha256: string
  readonly size: number
  readonly existed: boolean
}

interface Manifest {
  readonly id: string
  readonly label: string
  readonly createdAt: number
  readonly full: boolean
  readonly files: readonly SnapshotFile[]
}

export interface CheckpointOptions {
  readonly max?: number
}

export interface RestoreOptions {
  readonly removeMissing?: boolean
}

export interface RestoreResult {
  readonly restored: readonly string[]
  readonly removed: readonly string[]
}

export class CheckpointStore {
  readonly #workspace: string
  readonly #root: string
  readonly #max: number

  constructor(root: string, options: CheckpointOptions = {}) {
    this.#workspace = resolve(root)
    this.#root = join(this.#workspace, CHECKPOINT_DIR)
    this.#max = options.max ?? MAX_CHECKPOINTS
  }

  create(input: { readonly label: string; readonly files?: readonly string[] }): CheckpointRecord {
    const id = `${Date.now().toString(36)}-${randomUUID().slice(0, 8)}`
    const directory = join(this.#root, id)
    mkdirSync(directory, { recursive: true })
    const files = input.files && input.files.length > 0 ? input.files : collectWorkspaceFiles(this.#workspace)
    const full = input.files === undefined || input.files.length === 0
    const snapshot: SnapshotFile[] = []
    for (const inputPath of files) {
      const absolute = resolve(this.#workspace, inputPath)
      const path = relative(this.#workspace, absolute).split("\\").join("/")
      if (path.startsWith("..")) throw new Error(`checkpoint file outside workspace: ${inputPath}`)
      const snapshotPath = join(directory, path)
      mkdirSync(join(snapshotPath, ".."), { recursive: true })
      if (existsSync(absolute)) {
        copyFileSync(absolute, snapshotPath)
        snapshot.push({
          path,
          sha256: createHash("sha256").update(readFileSync(absolute)).digest("hex"),
          size: statSync(absolute).size,
          existed: true,
        })
      } else {
        snapshot.push({ path, sha256: "", size: 0, existed: false })
      }
    }
    const manifest: Manifest = { id, label: input.label, createdAt: Date.now(), full, files: snapshot }
    writeFileSync(join(directory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`)
    this.#prune()
    return {
      id,
      label: input.label,
      createdAt: manifest.createdAt,
      files: snapshot.map((file) => file.path),
      root: this.#workspace,
      directory,
      full,
    }
  }

  list(): readonly CheckpointRecord[] {
    if (!existsSync(this.#root)) return []
    return readdirSync(this.#root)
      .sort()
      .map((id): CheckpointRecord | undefined => {
        const manifestPath = join(this.#root, id, "manifest.json")
        if (!existsSync(manifestPath)) return undefined
        const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest
        return {
          id: manifest.id,
          label: manifest.label,
          createdAt: manifest.createdAt,
          files: manifest.files.map((file) => file.path),
          root: this.#workspace,
          directory: join(this.#root, id),
          full: manifest.full,
        }
      })
      .filter((checkpoint): checkpoint is CheckpointRecord => checkpoint !== undefined)
      .reverse()
  }

  get(id: string): CheckpointRecord | undefined {
    return this.list().find((checkpoint) => checkpoint.id === id)
  }

  restore(id: string, options: RestoreOptions = {}): RestoreResult {
    const checkpoint = this.get(id)
    if (!checkpoint) throw new Error(`checkpoint not found: ${id}`)
    const manifest = JSON.parse(readFileSync(join(checkpoint.directory, "manifest.json"), "utf8")) as Manifest
    const restored: string[] = []
    const removed: string[] = []
    for (const file of manifest.files) {
      const absolute = resolve(this.#workspace, file.path)
      const source = join(checkpoint.directory, file.path)
      if (file.existed) {
        mkdirSync(join(absolute, ".."), { recursive: true })
        copyFileSync(source, absolute)
        restored.push(file.path)
      } else if (options.removeMissing !== false && existsSync(absolute)) {
        rmSync(absolute)
        removed.push(file.path)
      }
    }
    if (checkpoint.full && options.removeMissing !== false) {
      const known = new Set(manifest.files.map((file) => file.path))
      for (const file of collectWorkspaceFiles(this.#workspace)) {
        if (known.has(file)) continue
        rmSync(resolve(this.#workspace, file), { force: true })
        removed.push(file)
      }
    }
    return { restored, removed }
  }

  prune(keep = this.#max): void {
    const checkpoints = this.list()
    for (const checkpoint of checkpoints.slice(keep)) rmSync(checkpoint.directory, { recursive: true, force: true })
  }

  #prune() {
    this.prune(this.#max)
  }
}

export function createCheckpoint(
  root: string,
  label: string,
  files?: readonly string[],
  options?: CheckpointOptions,
): CheckpointRecord {
  return new CheckpointStore(root, options).create({ label, files })
}

export function restoreCheckpoint(root: string, id: string, options?: RestoreOptions): RestoreResult {
  return new CheckpointStore(root).restore(id, options)
}

export function listCheckpoints(root: string): readonly CheckpointRecord[] {
  return new CheckpointStore(root).list()
}

export function collectWorkspaceFiles(root: string): readonly string[] {
  const result: string[] = []
  const walk = (directory: string): void => {
    if (result.length >= MAX_FILES) return
    let entries: { name: string; isDirectory(): boolean; isFile(): boolean }[] | undefined
    try {
      entries = readdirSync(directory, { withFileTypes: true }) as { name: string; isDirectory(): boolean; isFile(): boolean }[]
    } catch {
      return
    }
    for (const entry of entries) {
      if (result.length >= MAX_FILES) return
      const absolute = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        walk(absolute)
        continue
      }
      if (!entry.isFile()) continue
      if (statSync(absolute).size > MAX_FILE_BYTES) continue
      result.push(relative(root, absolute).split("\\").join("/"))
    }
  }
  walk(resolve(root))
  return result
}