import { Option, Schema } from "effect"
import type { ServerCtx } from "@/runtime/server/runtime"

export type SecretEntry = {
  id: string
  name: string
  value: string
  created_at: number
}

export type SecretVault = Record<string, SecretEntry[]>

export type ProjectOption = {
  worktree: string
  name: string
  ctx: ServerCtx
}

const StoredSecretSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  value: Schema.String,
  created_at: Schema.optional(Schema.Number),
})

const StoredVaultSchema = Schema.Record(Schema.String, Schema.Array(StoredSecretSchema))

const SecretsFileSchema = Schema.Struct({
  secrets: Schema.Record(Schema.String, Schema.String),
})

const decodeStoredVault = Schema.decodeUnknownOption(StoredVaultSchema)

const decodeSecretsFile = Schema.decodeUnknownOption(SecretsFileSchema)

const STORAGE_KEY = "craftcode_secrets_v1"

export const SECRETS_FILE = ".craftcode/secrets.json"

export const GITIGNORE_FILE = ".craftcode/.gitignore"

const encoder = new TextEncoder()

const decoder = new TextDecoder()

// Normaliza el nombre del secreto para que el comando que lo use pueda leerlo como $NOMBRE.
export function envName(raw: string) {
  let result = raw
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase()

  if (!result) return ""

  if (/^[0-9]/.test(result)) result = `SECRET_${result}`

  return result
}

export function loadVault(): SecretVault {
  try {
    const decoded = Option.getOrNull(decodeStoredVault(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")))

    if (!decoded) return {}

    return Object.fromEntries(
      Object.entries(decoded).map(([project, entries]) => [
        project,
        entries.map((entry) => ({
          id: entry.id,
          name: entry.name,
          value: entry.value,
          created_at: entry.created_at ?? Date.now(),
        })),
      ]),
    )
  } catch {
    return {}
  }
}

export function saveVault(vault: SecretVault) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vault))
  } catch {
    // Si el almacenamiento está lleno o bloqueado, los secretos siguen en memoria.
  }
}

export function newId() {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`
  }
}

export function parseSecretsFile(text: string): SecretEntry[] | undefined {
  try {
    const decoded = Option.getOrNull(decodeSecretsFile(JSON.parse(text)))

    if (!decoded) return []
    const entries: SecretEntry[] = []

    for (const [rawName, rawValue] of Object.entries(decoded.secrets)) {
      if (rawValue.length === 0) continue
      const name = envName(rawName)

      if (!name) continue
      entries.push({ id: newId(), name, value: rawValue, created_at: Date.now() })
    }

    return entries
  } catch {
    return undefined
  }
}

export async function readProjectSecrets(project: ProjectOption): Promise<SecretEntry[] | undefined> {
  try {
    const bytes = await project.ctx.sdk.api.file.read({
      location: { directory: project.worktree },
      path: SECRETS_FILE,
    })

    return parseSecretsFile(decoder.decode(bytes))
  } catch {
    // El archivo aún no existe (o el servidor no está disponible): se usa la caché local.
    return undefined
  }
}

export async function writeProjectSecrets(project: ProjectOption, entries: SecretEntry[]) {
  const secrets: Record<string, string> = {}

  for (const entry of entries) {
    const name = envName(entry.name)

    if (name) secrets[name] = entry.value
  }

  const body = `${JSON.stringify({ version: 1, secrets }, null, 2)}\n`
  await project.ctx.sdk.api.experimental.file.write({
    location: { directory: project.worktree },
    path: SECRETS_FILE,
    payload: encoder.encode(body),
  })
}

// Los secretos no deben subirse a git: añade secrets.json al .gitignore de .craftcode.
export async function ensureGitignore(project: ProjectOption) {
  try {
    const api = project.ctx.sdk.api
    let current = ""

    try {
      current = decoder.decode(await api.file.read({ location: { directory: project.worktree }, path: GITIGNORE_FILE }))
    } catch {
      // Sin .gitignore previo: se crea.
    }

    const lines = current.split(/\r?\n/).map((line) => line.trim())

    if (lines.includes("secrets.json") || lines.includes("/secrets.json")) return
    const prefix = current.length > 0 && !current.endsWith("\n") ? `${current}\n` : current
    await api.experimental.file.write({
      location: { directory: project.worktree },
      path: GITIGNORE_FILE,
      payload: encoder.encode(`${prefix}secrets.json\n`),
    })
  } catch {
    // El secreto ya está guardado; el .gitignore es una protección extra.
  }
}

export async function persistProjectSecrets(project: ProjectOption, entries: SecretEntry[]) {
  await writeProjectSecrets(project, entries)
  await ensureGitignore(project)
}

// Añade o reemplaza un secreto del proyecto y devuelve la lista final.
export async function upsertProjectSecret(project: ProjectOption, rawName: string, rawValue: string) {
  const name = envName(rawName)
  const value = rawValue.trim()

  if (!name) throw new Error("invalid secret name")

  if (!value) throw new Error("invalid secret value")

  const loaded = (await readProjectSecrets(project)) ?? []
  const existing = loaded.find((entry) => entry.name === name)

  const next = existing
    ? loaded.map((entry) => (entry.name === name ? { ...entry, value, created_at: Date.now() } : entry))
    : [{ id: newId(), name, value, created_at: Date.now() }, ...loaded]

  await persistProjectSecrets(project, next)
  const vault = loadVault()
  saveVault({ ...vault, [project.worktree]: next })

  return next
}

export async function removeProjectSecret(project: ProjectOption, rawName: string) {
  const name = envName(rawName)
  const loaded = (await readProjectSecrets(project)) ?? []
  const next = loaded.filter((entry) => entry.name !== name)

  await persistProjectSecrets(project, next)
  const vault = loadVault()
  saveVault({ ...vault, [project.worktree]: next })

  return next
}
