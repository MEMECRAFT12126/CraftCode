import { createHash, randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import type { ShareRecord } from "./types.js"

export interface CreateShareOptions {
  readonly baseURL?: string
  readonly expiresInMs?: number
  readonly dir?: string
}

export function createShare(
  transcript: unknown,
  title: string,
  options: CreateShareOptions = {},
): ShareRecord & { readonly token: string } {
  const dir = resolve(options.dir ?? ".craftcode/share")
  mkdirSync(dir, { recursive: true })
  const id = randomUUID()
  const token = randomUUID()
  const record: ShareRecord = {
    id,
    sessionID: id,
    title,
    createdAt: Date.now(),
    tokenHash: createHash("sha256").update(token).digest("hex"),
    url: `${options.baseURL ?? "https://craftcode.local/s"}/${id}#token=${token}`,
    expiresAt: options.expiresInMs ? Date.now() + options.expiresInMs : undefined,
    transcript,
  }
  writeFileSync(join(dir, `${id}.json`), `${JSON.stringify(record, null, 2)}\n`)
  return { ...record, token }
}

export function readShare(dir: string, id: string, token: string): ShareRecord | undefined {
  const path = join(resolve(dir), `${id}.json`)
  if (!existsSync(path)) return undefined
  const record = JSON.parse(readFileSync(path, "utf8")) as ShareRecord
  if (record.expiresAt && record.expiresAt < Date.now()) return undefined
  if (record.tokenHash !== createHash("sha256").update(token).digest("hex")) return undefined
  return record
}