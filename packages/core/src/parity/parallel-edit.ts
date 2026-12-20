import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { isAbsolute, dirname, relative, resolve, sep } from "node:path"
import { CheckpointStore } from "./checkpoints.js"

export interface FileEdit {
  readonly path: string
  readonly content: string
  readonly expectedHash?: string
}

export interface ParallelEditResult {
  readonly edits: readonly (FileEdit & { readonly status: "applied" | "conflict"; readonly error?: string })[]
}

export interface ParallelEditOptions {
  readonly concurrency?: number
  readonly root?: string
}

function hash(content: string): string {
  return createHash("sha256").update(content).digest("hex")
}

function safePath(root: string, path: string): string {
  const absolute = resolve(root, path)
  const relativePath = relative(root, absolute)
  if (relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    throw new Error(`edit path outside workspace: ${path}`)
  }
  return absolute
}

export async function applyParallelEdits(
  root: string,
  edits: readonly FileEdit[],
  options: ParallelEditOptions = {},
): Promise<ParallelEditResult> {
  const workspace = resolve(options.root ?? root)
  const concurrency = Math.max(1, options.concurrency ?? 4)
  const seen = new Set<string>()
  for (const edit of edits) {
    const normalized = edit.path.split("\\").join("/")
    if (seen.has(normalized)) throw new Error(`duplicate edit path: ${edit.path}`)
    seen.add(normalized)
    safePath(workspace, edit.path)
  }
  const checkpoint = new CheckpointStore(workspace).create({
    label: "before parallel edit",
    files: edits.map((edit) => edit.path),
  })
  const results: (FileEdit & { status: "applied" | "conflict"; error?: string })[] = []
  let next = 0
  const workers = Array.from({ length: Math.min(concurrency, edits.length) }, async () => {
    while (next < edits.length) {
      const edit = edits[next++]
      if (!edit) continue
      try {
        const absolute = safePath(workspace, edit.path)
        if (edit.expectedHash) {
          const current = exists(absolute) ? hash(readFileSync(absolute, "utf8")) : undefined
          if (current !== edit.expectedHash) {
            results.push({ ...edit, status: "conflict", error: "file changed since the edit was planned" })
            continue
          }
        }
        mkdirSync(dirname(absolute), { recursive: true })
        writeFileSync(absolute, edit.content)
        results.push({ ...edit, status: "applied" })
      } catch (error) {
        results.push({
          ...edit,
          status: "conflict",
          error: error instanceof Error ? error.message : String(error),
        })
      }
    }
  })
  await Promise.all(workers)
  const failed = results.filter((edit) => edit.status !== "applied")
  if (failed.length > 0) {
    new CheckpointStore(workspace).restore(checkpoint.id)
    return { edits: results }
  }
  return { edits: results }
}

function exists(path: string): boolean {
  try {
    readFileSync(path)
    return true
  } catch {
    return false
  }
}

export const parallelEditTool = {
  name: "edit_files",
  description: "Apply multiple file edits in one tool call. Each edit includes a path and content; optional expectedHash detects concurrent changes.",
  inputSchema: {
    type: "object",
    properties: {
      edits: {
        type: "array",
        items: {
          type: "object",
          properties: {
            path: { type: "string" },
            content: { type: "string" },
            expectedHash: { type: "string" },
          },
          required: ["path", "content"],
          additionalProperties: false,
        },
      },
    },
    required: ["edits"],
    additionalProperties: false,
  },
  execute: async (input: { edits: FileEdit[] }, context: { root?: string }) => {
    const result = await applyParallelEdits(context.root ?? process.cwd(), input.edits)
    return result
  },
}