import { existsSync } from "node:fs"
import { homedir, platform } from "node:os"
import { join } from "node:path"
import { Database } from "bun:sqlite"
import { defaultApiUrl, GatewayConfig, saveConfig } from "./config"
import { syncDevice as pushSync } from "./api"

const PAGE_SIZE = 400
const ID_CHUNK = 400
const UPLOAD_SIZE = 200
const SETTLE_MS = 2 * 60 * 1000

interface LocalSession {
  readonly id: string
  readonly title: string | null
  readonly directory: string
  readonly time_created: number
  readonly time_updated: number
}

interface LocalMessage {
  readonly rowid: number
  readonly id: string
  readonly session_id: string
  readonly type: string
  readonly seq: number
  readonly time_created: number
  readonly time_updated: number
  readonly data: string
}

interface LocalPart {
  readonly message_id: string
  readonly ordinal: number
  readonly type: string
  readonly call_id: string | null
  readonly time_created: number
  readonly time_updated: number
  readonly data: string
}

export interface SyncState {
  messageCursor: number
  sessionCursor: number
  partCursor: number
}

export interface SyncPayload {
  sessions: Array<{
    session_id: string
    title: string | null
    directory: string | null
    time_created: number
    time_updated: number
  }>
  messages: Array<{
    session_id: string
    message_id: string
    seq: number
    role: string | null
    data: string
    time_created: number
    parts: string
  }>
}

export interface SyncResult {
  sessions: number
  messages: number
  parts: number
  state: SyncState
}

function chunkArray<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size))
  return chunks
}

async function pushWithRetry(apiUrl: string, token: string, deviceId: string, payload: SyncPayload, attempts = 3): Promise<{ sessions: number; messages: number }> {
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      return await pushSync(apiUrl, token, deviceId, payload)
    } catch (error) {
      lastError = error
      if (attempt < attempts - 1) await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)))
    }
  }
  throw lastError
}

export function resolveDatabasePath(): string {
  const override = process.env.OPENCODE_DB
  const candidates = [override ?? "", join(homedir(), ".local", "share", "opencode", "opencode.db")]
  if (platform() === "win32") {
    candidates.push(join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "opencode", "opencode.db"))
  }
  for (const candidate of candidates) {
    if (candidate.length > 0 && existsSync(candidate)) return candidate
  }
  throw new Error("No encontré la base de datos local de OpenCode. Define OPENCODE_DB con la ruta a opencode.db.")
}

export function readSyncDelta(dbPath: string, state: SyncState, lookbackMs: number): { sessions: SyncPayload["sessions"]; messages: SyncPayload["messages"]; parts: number; state: SyncState } {
  const db = new Database(dbPath, { readonly: true })
  try {
    const now = Date.now()
    const settledBefore = now - SETTLE_MS
    const start = (cursor: number, fallback: number) => Math.min(cursor > 0 ? cursor : fallback, settledBefore)
    const sessionStart = start(state.sessionCursor, Math.max(0, now - lookbackMs))
    const messageStart = start(state.messageCursor, Math.max(0, now - lookbackMs))
    const partStart = start(state.partCursor, Math.max(0, now - lookbackMs))

    const sessionRows = db.prepare(
      `SELECT id, title, directory, time_created, time_updated
       FROM session_v2
       WHERE time_updated > ? AND time_updated <= ?
       ORDER BY time_updated ASC`,
    ).all(sessionStart, settledBefore) as LocalSession[]

    const messageRows: LocalMessage[] = []
    const partsByMessage = new Map<string, LocalPart[]>()
    let lastRowid = 0
    let messageCursor = messageStart
    let partCursor = partStart

    for (;;) {
      const rows = db.prepare(
        `SELECT m.rowid AS rowid, m.id, m.session_id, m.type, m.seq, m.time_created, m.time_updated, m.data
         FROM session_message m
         WHERE m.rowid > ?
           AND ((m.time_updated > ? AND m.time_updated <= ?)
             OR EXISTS (SELECT 1 FROM session_part p WHERE p.message_id = m.id AND p.time_updated > ? AND p.time_updated <= ?))
         ORDER BY m.rowid ASC
         LIMIT ?`,
      ).all(lastRowid, messageStart, settledBefore, partStart, settledBefore, PAGE_SIZE) as Array<LocalMessage & { rowid: number }>
      if (rows.length === 0) break

      const ids = rows.map((row) => row.id)
      const placeholders = ids.map(() => "?").join(", ")
      const partRows = db.prepare(
        `SELECT message_id, ordinal, type, call_id, time_created, time_updated, data
         FROM session_part
         WHERE message_id IN (${placeholders})
         ORDER BY message_id, ordinal`,
      ).all(...ids) as LocalPart[]

      for (const row of rows) {
        messageRows.push(row)
        messageCursor = Math.max(messageCursor, row.time_updated)
      }
      for (const part of partRows) {
        partCursor = Math.max(partCursor, part.time_updated)
        const parts = partsByMessage.get(part.message_id)
        if (parts === undefined) partsByMessage.set(part.message_id, [part])
        else parts.push(part)
      }
      lastRowid = rows[rows.length - 1]!.rowid
    }

    const knownSessions = new Set(sessionRows.map((session) => session.id))
    const missingSessionIds = [...new Set(messageRows.map((message) => message.session_id))].filter((id) => !knownSessions.has(id))
    for (const ids of chunkArray(missingSessionIds, ID_CHUNK)) {
      const placeholders = ids.map(() => "?").join(", ")
      const rows = db.prepare(
        `SELECT id, title, directory, time_created, time_updated FROM session_v2 WHERE id IN (${placeholders})`,
      ).all(...ids) as LocalSession[]
      sessionRows.push(...rows)
    }

    const messages: SyncPayload["messages"] = messageRows.map((row) => ({
      session_id: row.session_id,
      message_id: row.id,
      seq: row.seq,
      role: row.type,
      data: row.data,
      time_created: row.time_created,
      parts: JSON.stringify((partsByMessage.get(row.id) ?? []).map((part) => ({
        type: part.type,
        ordinal: part.ordinal,
        call_id: part.call_id,
        time_created: part.time_created,
        data: part.data,
      }))),
    }))

    const sessions: SyncPayload["sessions"] = sessionRows.map((session) => ({
      session_id: session.id,
      title: session.title,
      directory: session.directory,
      time_created: session.time_created,
      time_updated: session.time_updated,
    }))

    const parts = messages.reduce((total, message) => total + (JSON.parse(message.parts) as unknown[]).length, 0)
    return {
      sessions,
      messages,
      parts,
      state: {
        messageCursor: Math.max(messageStart, messageCursor),
        sessionCursor: Math.max(sessionStart, ...sessionRows.map((session) => session.time_updated)),
        partCursor: Math.max(partStart, partCursor),
      },
    }
  } finally {
    db.close()
  }
}

export async function runSync(config: GatewayConfig, options: { days?: number } = {}): Promise<SyncResult> {
  if (!config.deviceId) throw new Error("Este PC no está registrado. Ejecuta `craftcode-cloud-gateway register`.")
  if (!config.token) throw new Error("No hay sesión iniciada. Ejecuta `craftcode-cloud-gateway login`.")

  const dbPath = resolveDatabasePath()
  const state: SyncState = {
    messageCursor: config.syncCursor ?? 0,
    sessionCursor: config.sessionCursor ?? 0,
    partCursor: config.partCursor ?? 0,
  }
  const delta = readSyncDelta(dbPath, state, (options.days ?? 7) * 24 * 60 * 60 * 1000)
  if (delta.sessions.length === 0 && delta.messages.length === 0) return { sessions: 0, messages: 0, parts: 0, state }

  const apiUrl = defaultApiUrl(config.apiUrl)
  let uploadedSessions = 0
  let uploadedMessages = 0
  let uploadedParts = 0

  for (const chunk of chunkArray(delta.sessions, 200)) {
    await pushWithRetry(apiUrl, config.token, config.deviceId, { sessions: chunk, messages: [] })
    uploadedSessions += chunk.length
  }
  for (const chunk of chunkArray(delta.messages, UPLOAD_SIZE)) {
    uploadedParts += chunk.reduce((total, message) => total + (JSON.parse(message.parts) as unknown[]).length, 0)
    await pushWithRetry(apiUrl, config.token, config.deviceId, { sessions: [], messages: chunk })
    uploadedMessages += chunk.length
  }

  const nextState: SyncState = {
    messageCursor: Math.max(state.messageCursor, delta.state.messageCursor),
    sessionCursor: Math.max(state.sessionCursor, delta.state.sessionCursor),
    partCursor: Math.max(state.partCursor, delta.state.partCursor),
  }
  await saveConfig({
    ...config,
    syncCursor: nextState.messageCursor,
    sessionCursor: nextState.sessionCursor,
    partCursor: nextState.partCursor,
    lastSyncAt: Date.now(),
    lastSyncSessions: uploadedSessions,
    lastSyncMessages: uploadedMessages,
  })
  return { sessions: uploadedSessions, messages: uploadedMessages, parts: uploadedParts, state: nextState }
}