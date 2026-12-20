import { existsSync, statSync } from "node:fs"
import { readFileSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { extname, resolve } from "node:path"

const MAX_BYTES = 20 * 1024 * 1024

const MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
}

export interface AttachedImage {
  readonly path: string
  readonly mime: string
  readonly dataUrl: string
  readonly bytes: number
}

export function attachImages(paths: readonly string[]): readonly AttachedImage[] {
  return paths.map((input) => {
    const path = resolve(input)
    if (!existsSync(path)) throw new Error(`image not found: ${input}`)
    const bytes = statSync(path).size
    if (bytes > MAX_BYTES) throw new Error(`image too large (${bytes} bytes): ${input}`)
    const mime = MIME[extname(path).toLowerCase()] ?? "application/octet-stream"
    const dataUrl = `data:${mime};base64,${readFileSync(path).toString("base64")}`
    return { path, mime, dataUrl, bytes }
  })
}

export function buildUserContent(text: string, images: readonly AttachedImage[]): readonly Record<string, unknown>[] {
  const parts: Record<string, unknown>[] = [{ type: "text", text }]
  for (const image of images) parts.push({ type: "image", image: image.dataUrl })
  return parts
}

export function extractTextFromImage(path: string): string | null {
  const result = spawnSync("tesseract", [path, "stdout"], { encoding: "utf8" })
  if (result.error || result.status !== 0) return null
  return result.stdout.trim()
}

export const imageTool = {
  name: "read_image",
  description: "Read an image from disk and return it as a model-ready data URL.",
  inputSchema: {
    type: "object",
    properties: { path: { type: "string" } },
    required: ["path"],
    additionalProperties: false,
  },
  execute: async (input: { path: string }) => {
    const [image] = attachImages([input.path])
    return { ...image, text: extractTextFromImage(input.path) }
  },
}