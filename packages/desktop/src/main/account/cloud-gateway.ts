import { existsSync } from "node:fs"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { homedir, hostname, platform as osPlatform } from "node:os"
import { join } from "node:path"
import { DatabaseSync, type SQLOutputValue } from "node:sqlite"
import { Option, Schema } from "effect"
import { SidecarCredentials } from "../service/sidecar-credentials"

export type CloudGatewayStatus = {
  running: boolean
  lastSyncAt?: number
  lastSyncSessions?: number
  lastSyncMessages?: number
  error?: string
}

type SyncState = {
  messageCursor: number
  sessionCursor: number
  partCursor: number
}

type SyncSession = {
  session_id: string
  title: string | null
  directory: string | null
  time_created: number
  time_updated: number
}

type DbSession = {
  id: string
  title: string | null
  directory: string | null
  time_created: number
  time_updated: number
}

type SyncMessage = {
  session_id: string
  message_id: string
  seq: number
  role: string | null
  data: string
  time_created: number
  parts: string
}

type GatewayConfig = {
  apiUrl: string
  email?: string
  token?: string
  deviceId?: string
  deviceName?: string
  syncCursor?: number
  sessionCursor?: number
  partCursor?: number
  lastSyncAt?: number
  lastSyncSessions?: number
  lastSyncMessages?: number
}

type GatewayCommand = {
  id: string
  session_id: string
  text: string
  directory: string | null
}

const GatewayConfigSchema = Schema.Struct({
  apiUrl: Schema.String,
  email: Schema.optional(Schema.String),
  token: Schema.optional(Schema.String),
  deviceId: Schema.optional(Schema.String),
  deviceName: Schema.optional(Schema.String),
  syncCursor: Schema.optional(Schema.Number),
  sessionCursor: Schema.optional(Schema.Number),
  partCursor: Schema.optional(Schema.Number),
  lastSyncAt: Schema.optional(Schema.Number),
  lastSyncSessions: Schema.optional(Schema.Number),
  lastSyncMessages: Schema.optional(Schema.Number),
})

const decodeGatewayConfig = Schema.decodeUnknownOption(Schema.fromJsonString(GatewayConfigSchema))

const GatewayCommandSchema = Schema.Struct({
  id: Schema.String,
  session_id: Schema.String,
  text: Schema.String,
  directory: Schema.NullOr(Schema.String),
})

const CommandsPayloadSchema = Schema.Struct({ commands: Schema.optional(Schema.Array(Schema.Unknown)) })

const decodeCommandsPayload = Schema.decodeUnknownOption(CommandsPayloadSchema)

const decodeGatewayCommand = Schema.decodeUnknownOption(GatewayCommandSchema)

type PartPayload = {
  type: string
  ordinal: number
  call_id: string | null
  time_created: number
  data: string
}

type SqlRow = Record<string, SQLOutputValue>

function rowText(row: SqlRow, key: string): string | null {
  const value = row[key]

  return value === null || value === undefined ? null : String(value)
}

function rowNumber(row: SqlRow, key: string): number {
  return Number(row[key]) || 0
}

const PAGE_SIZE = 400

const ID_CHUNK = 400

const UPLOAD_SIZE = 200

const SETTLE_MS = 10_000

const TICK_MS = 4_000

const SYNC_INTERVAL_MS = 15_000

const LOOKBACK_DAYS = 7

const PROMPT_TIMEOUT_MS = 20_000

let timer: NodeJS.Timeout | null = null

let syncing = false

let lastSyncAttempt = 0

let lastError: string | undefined

const configPath = () =>
  process.env.CRAFTCODE_GATEWAY_CONFIG ??
  (osPlatform() === "win32"
    ? join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "CraftCode", "cloud-gateway.json")
    : join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "craftcode", "cloud-gateway.json"))

async function readConfig(): Promise<GatewayConfig | null> {
  try {
    return Option.getOrNull(decodeGatewayConfig(await readFile(configPath(), "utf8")))
  } catch {
    return null
  }
}

async function writeConfig(config: GatewayConfig): Promise<void> {
  await mkdir(join(configPath(), ".."), { recursive: true })
  await writeFile(configPath(), JSON.stringify(config, null, 2) + "\n")
}

async function register(apiUrl: string, token: string, deviceId: string) {
  const response = await fetch(`${apiUrl}/devices`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({
      id: deviceId,
      name: hostname(),
      hostname: hostname(),
      platform: osPlatform(),
      gatewayVersion: "desktop",
    }),
  })

  if (!response.ok && response.status !== 409) throw new Error(`register failed (${response.status})`)
}

async function heartbeat(apiUrl: string, token: string, deviceId: string) {
  await fetch(`${apiUrl}/devices/${encodeURIComponent(deviceId)}/heartbeat`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
  }).catch(() => {})
}

function resolveDatabasePath(): string {
  const candidates = [
    process.env.OPENCODE_DB ?? "",
    join(homedir(), ".local", "share", "opencode", "opencode.db"),
    ...(osPlatform() === "win32"
      ? [join(process.env.LOCALAPPDATA ?? join(homedir(), "AppData", "Local"), "opencode", "opencode.db")]
      : []),
  ]

  for (const candidate of candidates) {
    if (candidate.length > 0 && existsSync(candidate)) return candidate
  }

  throw new Error("No encontré la base de datos local de CraftCode.")
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = []

  for (let index = 0; index < items.length; index += size) chunks.push(items.slice(index, index + size))

  return chunks
}

function readSyncDelta(dbPath: string, state: SyncState, lookbackMs: number) {
  const db = new DatabaseSync(dbPath, { readOnly: true })

  try {
    const now = Date.now()
    const settledBefore = now - SETTLE_MS
    const start = (cursor: number, fallback: number) => Math.min(cursor > 0 ? cursor : fallback, settledBefore)
    const sessionStart = start(state.sessionCursor, Math.max(0, now - lookbackMs))
    const messageStart = start(state.messageCursor, Math.max(0, now - lookbackMs))
    const partStart = start(state.partCursor, Math.max(0, now - lookbackMs))

    const sessionRows: DbSession[] = db
      .prepare(
        `SELECT id, title, directory, time_created, time_updated
         FROM session_v2
         WHERE time_updated > ? AND time_updated <= ?
         ORDER BY time_updated ASC`,
      )
      .all(sessionStart, settledBefore)
      .map((row) => ({
        id: String(row.id),
        title: rowText(row, "title"),
        directory: rowText(row, "directory"),
        time_created: rowNumber(row, "time_created"),
        time_updated: rowNumber(row, "time_updated"),
      }))

    const messageRows: Array<{
      id: string
      session_id: string
      type: string
      seq: number
      time_created: number
      time_updated: number
      data: string
    }> = []

    const partsByMessage = new Map<string, PartPayload[]>()
    let lastRowid = 0
    let messageCursor = messageStart
    let partCursor = partStart

    for (;;) {
      const rows = db
        .prepare(
          `SELECT m.rowid AS rowid, m.id, m.session_id, m.type, m.seq, m.time_created, m.time_updated, m.data
           FROM session_message m
           WHERE m.rowid > ?
             AND ((m.time_updated > ? AND m.time_updated <= ?)
               OR EXISTS (SELECT 1 FROM session_part p WHERE p.message_id = m.id AND p.time_updated > ? AND p.time_updated <= ?))
           ORDER BY m.rowid ASC
           LIMIT ?`,
        )
        .all(lastRowid, messageStart, settledBefore, partStart, settledBefore, PAGE_SIZE)
        .map((row) => ({
          rowid: rowNumber(row, "rowid"),
          id: String(row.id),
          session_id: String(row.session_id),
          type: String(row.type),
          seq: rowNumber(row, "seq"),
          time_created: rowNumber(row, "time_created"),
          time_updated: rowNumber(row, "time_updated"),
          data: String(row.data),
        }))

      if (rows.length === 0) break

      const ids = rows.map((row) => row.id)
      const placeholders = ids.map(() => "?").join(", ")

      const partRows = db
        .prepare(
          `SELECT message_id, ordinal, type, call_id, time_created, time_updated, data
           FROM session_part
           WHERE message_id IN (${placeholders})
           ORDER BY message_id, ordinal`,
        )
        .all(...ids)
        .map((row) => ({
          message_id: String(row.message_id),
          ordinal: rowNumber(row, "ordinal"),
          type: String(row.type),
          call_id: rowText(row, "call_id"),
          time_created: rowNumber(row, "time_created"),
          time_updated: rowNumber(row, "time_updated"),
          data: String(row.data),
        }))

      for (const row of rows) {
        messageRows.push(row)
        messageCursor = Math.max(messageCursor, row.time_updated)
      }

      for (const part of partRows) {
        partCursor = Math.max(partCursor, part.time_updated)
        const parts = partsByMessage.get(part.message_id)

        const item = {
          type: part.type,
          ordinal: part.ordinal,
          call_id: part.call_id,
          time_created: part.time_created,
          data: part.data,
        }

        if (parts === undefined) partsByMessage.set(part.message_id, [item])
        else parts.push(item)
      }

      lastRowid = rows[rows.length - 1]!.rowid
    }

    const knownSessions = new Set(sessionRows.map((session) => session.id))
    const missingSessionIds = [...new Set(messageRows.map((message) => message.session_id))].filter((id) => !knownSessions.has(id))

    for (const ids of chunk(missingSessionIds, ID_CHUNK)) {
      const placeholders = ids.map(() => "?").join(", ")

      const rows: DbSession[] = db
        .prepare(`SELECT id, title, directory, time_created, time_updated FROM session_v2 WHERE id IN (${placeholders})`)
        .all(...ids)
        .map((row) => ({
          id: String(row.id),
          title: rowText(row, "title"),
          directory: rowText(row, "directory"),
          time_created: rowNumber(row, "time_created"),
          time_updated: rowNumber(row, "time_updated"),
        }))

      sessionRows.push(...rows)
    }

    const messages: SyncMessage[] = messageRows.map((row) => ({
      session_id: row.session_id,
      message_id: row.id,
      seq: row.seq,
      role: row.type,
      data: row.data,
      time_created: row.time_created,
      parts: JSON.stringify(partsByMessage.get(row.id) ?? []),
    }))

    const sessions: SyncSession[] = sessionRows.map((session) => ({
      session_id: session.id,
      title: session.title,
      directory: session.directory,
      time_created: session.time_created,
      time_updated: session.time_updated,
    }))

    return {
      sessions,
      messages,
      state: {
        messageCursor: Math.max(messageStart, messageCursor),
        sessionCursor: Math.max(sessionStart, ...sessionRows.map((session) => session.time_updated)),
        partCursor: Math.max(partStart, partCursor),
      } satisfies SyncState,
    }
  } finally {
    db.close()
  }
}

async function pushSync(
  apiUrl: string,
  token: string,
  deviceId: string,
  payload: { sessions: SyncSession[]; messages: SyncMessage[] },
) {
  const response = await fetch(`${apiUrl}/devices/${encodeURIComponent(deviceId)}/sync`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
  })

  if (!response.ok) throw new Error(`sync failed (${response.status})`)
}

async function runSync(config: GatewayConfig, lookbackDays: number) {
  if (!config.deviceId) throw new Error("Este PC no está registrado.")

  if (!config.token) throw new Error("No hay sesión iniciada.")

  const dbPath = resolveDatabasePath()

  const delta = readSyncDelta(
    dbPath,
    {
      messageCursor: config.syncCursor ?? 0,
      sessionCursor: config.sessionCursor ?? 0,
      partCursor: config.partCursor ?? 0,
    },
    lookbackDays * 24 * 60 * 60 * 1000,
  )

  let uploadedSessions = 0
  let uploadedMessages = 0

  for (const sessions of chunk(delta.sessions, 200)) {
    await pushSync(config.apiUrl, config.token, config.deviceId, { sessions, messages: [] })
    uploadedSessions += sessions.length
  }

  for (const messages of chunk(delta.messages, UPLOAD_SIZE)) {
    await pushSync(config.apiUrl, config.token, config.deviceId, { sessions: [], messages })
    uploadedMessages += messages.length
  }

  await writeConfig({
    ...config,
    syncCursor: Math.max(config.syncCursor ?? 0, delta.state.messageCursor),
    sessionCursor: Math.max(config.sessionCursor ?? 0, delta.state.sessionCursor),
    partCursor: Math.max(config.partCursor ?? 0, delta.state.partCursor),
    lastSyncAt: Date.now(),
    lastSyncSessions: uploadedSessions,
    lastSyncMessages: uploadedMessages,
  })
}

async function fetchCommands(apiUrl: string, token: string, deviceId: string): Promise<GatewayCommand[]> {
  const response = await fetch(`${apiUrl}/devices/${encodeURIComponent(deviceId)}/commands`, {
    headers: { authorization: `Bearer ${token}` },
  })

  if (!response.ok) throw new Error(`commands failed (${response.status})`)
  const data = Option.getOrNull(decodeCommandsPayload(await response.json()))
  const commands: GatewayCommand[] = []

  for (const item of data?.commands ?? []) {
    const command = Option.getOrNull(decodeGatewayCommand(item))

    if (command) commands.push(command)
  }

  return commands
}

async function acknowledgeCommand(
  apiUrl: string,
  token: string,
  deviceId: string,
  commandId: string,
  status: "delivered" | "failed",
  error?: string,
) {
  await fetch(`${apiUrl}/devices/${encodeURIComponent(deviceId)}/commands/${encodeURIComponent(commandId)}/ack`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ status, error }),
  }).catch(() => {})
}

function sessionDirectory(sessionId: string): string | null {
  const db = new DatabaseSync(resolveDatabasePath(), { readOnly: true })

  try {
    const row = db.prepare("SELECT directory FROM session_v2 WHERE id = ?").get(sessionId)

    return row ? rowText(row, "directory") : null
  } finally {
    db.close()
  }
}

async function runCommands(config: GatewayConfig) {
  if (!config.token || !config.deviceId) return
  const commands = await fetchCommands(config.apiUrl, config.token, config.deviceId)

  if (commands.length === 0) return
  const sidecar = SidecarCredentials.get()

  // The local app server is not ready yet; keep the commands queued and retry.
  if (!sidecar) return
  const authorization = SidecarCredentials.authorization(sidecar, sidecar.url)

  for (const command of commands) {
    const directory = command.directory ?? sessionDirectory(command.session_id)

    if (!directory) {
      await acknowledgeCommand(config.apiUrl, config.token, config.deviceId, command.id, "failed", "No encontré la carpeta de la sesión.")
      continue
    }

    const url = new URL(`/api/session/${encodeURIComponent(command.session_id)}/prompt`, sidecar.url)
    url.searchParams.set("location[directory]", directory)
    let response: Response

    const headers = new Headers({ "content-type": "application/json" })

    if (authorization) headers.set("authorization", authorization)

    try {
      response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({ id: command.id, text: command.text }),
        signal: AbortSignal.timeout(PROMPT_TIMEOUT_MS),
      })
    } catch {
      // Network or timeout: leave the command pending; the durable message id makes a retry idempotent.
      continue
    }

    if (response.ok) {
      await acknowledgeCommand(config.apiUrl, config.token, config.deviceId, command.id, "delivered")
      continue
    }

    const detail = await response.text().catch(() => "")
    await acknowledgeCommand(
      config.apiUrl,
      config.token,
      config.deviceId,
      command.id,
      "failed",
      detail.slice(0, 300) || `HTTP ${response.status}`,
    )
  }
}

async function tick() {
  if (syncing) return
  const config = await readConfig()

  if (!config?.token || !config.deviceId) return
  syncing = true

  try {
    await heartbeat(config.apiUrl, config.token, config.deviceId)
    await runCommands(config)

    if (Date.now() - lastSyncAttempt >= SYNC_INTERVAL_MS) {
      lastSyncAttempt = Date.now()
      await runSync(config, LOOKBACK_DAYS)
    }

    lastError = undefined
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error)
  } finally {
    syncing = false
  }
}

export async function start(token: string, apiUrl: string, email: string): Promise<CloudGatewayStatus> {
  if (timer !== null) return status()

  const existing = await readConfig()
  let deviceId = existing?.deviceId ?? ""

  if (!deviceId) deviceId = crypto.randomUUID()
  await register(apiUrl, token, deviceId)

  await writeConfig({
    ...existing,
    apiUrl,
    email,
    token,
    deviceId,
    deviceName: hostname(),
  })

  lastError = undefined
  lastSyncAttempt = 0
  timer = setInterval(() => void tick(), TICK_MS)
  timer.unref?.()
  await tick()

  return status()
}

export async function stop(): Promise<void> {
  if (timer !== null) clearInterval(timer)
  timer = null
  const existing = await readConfig()

  if (existing) {
    const next = { ...existing }
    delete next.token
    await writeConfig(next).catch(() => {})
  }
}

export async function status(): Promise<CloudGatewayStatus> {
  const config = await readConfig()

  return {
    running: timer !== null,
    lastSyncAt: config?.lastSyncAt,
    lastSyncSessions: config?.lastSyncSessions,
    lastSyncMessages: config?.lastSyncMessages,
    error: lastError,
  }
}
