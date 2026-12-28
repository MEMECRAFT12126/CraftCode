// Local session safety: the desktop app always uses the stable `opencode.db`, merges chats from
// channel-specific databases left by earlier builds, and keeps daily backups of the database.
// Installing or updating the app never removes `~/.local/share/opencode`, so with a stable file
// name the user's sessions survive every version.

import { DatabaseSync, type SQLOutputValue } from "node:sqlite"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import path from "node:path"

const MERGE_TABLES = [
  "project",
  "project_directory",
  "workspace",
  "worktree",
  "session_v2",
  "session_message",
  "session_part",
  "session_inbox",
  "session_asset",
  "event_sequence",
]

const BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1000

const BACKUP_KEEP = 3

const BACKUP_DELAY_MS = 20_000

function dataDirectory() {
  const xdg = process.env.XDG_DATA_HOME

  if (xdg) return path.join(xdg, "opencode")

  return path.join(homedir(), ".local", "share", "opencode")
}

export function sessionDatabasePath(): string | undefined {
  const override = process.env.OPENCODE_DB

  if (override === ":memory:") return undefined
  const dir = dataDirectory()

  if (override) return path.resolve(dir, override)

  return path.join(dir, "opencode.db")
}

function quote(value: string) {
  return `'${value.replace(/'/g, "''")}'`
}

function identifier(value: string) {
  return `"${value.replace(/"/g, '""')}"`
}

type SqlRow = Record<string, SQLOutputValue>

function rowText(row: SqlRow, key: string): string | undefined {
  const value = row[key]

  return value === null || value === undefined ? undefined : String(value)
}

function tableColumns(db: DatabaseSync, schema: string, table: string) {
  return db
    .prepare(`PRAGMA ${schema}.table_info(${identifier(table)})`)
    .all()
    .map((row) => String(row.name))
}

function tableNames(db: DatabaseSync, schema: string) {
  return new Set(
    db
      .prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table'`)
      .all()
      .map((row) => String(row.name)),
  )
}

// Copies rows from the old `opencode-<channel>.db` files into the stable `opencode.db`:
// session data, project metadata, message sequence counters and saved provider credentials.
// Other settings, caches and blobs stay untouched.
export function mergeChannelDatabases(mainPath = sessionDatabasePath(), log = console.log) {
  if (!mainPath || !existsSync(mainPath)) return { tables: 0, rows: 0, credentials: 0 }

  const dir = path.dirname(mainPath)
  const legacyFiles = readdirSync(dir).filter((file) => /^opencode-.+\.db$/.test(file))

  if (legacyFiles.length === 0) return { tables: 0, rows: 0, credentials: 0 }

  const db = new DatabaseSync(mainPath)
  let tables = 0
  let rows = 0
  let credentials = 0

  try {
    db.exec("PRAGMA busy_timeout = 5000")
    const mainTables = tableNames(db, "main")
    const active = new Map<string, Array<{ id: string; updated: number }>>()

    const trackActive = (list: SqlRow[]) => {
      for (const row of list) {
        if (Number(row.active) !== 1) continue
        const id = rowText(row, "id")
        const integration = rowText(row, "integration_id")

        if (!id || !integration) continue
        const entries = active.get(integration) ?? []
        entries.push({ id, updated: Number(row.time_updated) || 0 })
        active.set(integration, entries)
      }
    }

    if (mainTables.has("credential")) {
      trackActive(db.prepare("SELECT id, integration_id, active, time_updated FROM main.credential WHERE active = 1").all())
    }

    let credentialsChanged = false

    for (const file of legacyFiles) {
      const legacyPath = path.join(dir, file)

      try {
        db.exec(`ATTACH DATABASE ${quote(legacyPath)} AS legacy`)
        const legacyTables = tableNames(db, "legacy")
        db.exec("BEGIN")
        let fileRows = 0
        let fileCredentials = 0

        for (const table of MERGE_TABLES) {
          if (!legacyTables.has(table) || !mainTables.has(table)) continue

          const legacyColumns = new Set(tableColumns(db, "legacy", table))
          const columns = tableColumns(db, "main", table).filter((column) => legacyColumns.has(column))

          if (columns.length === 0) continue

          const list = columns.map(identifier).join(", ")

          const changes = (() => {
            if (table === "event_sequence" && columns.includes("aggregate_id") && columns.includes("seq")) {
              // A copied session must continue after the highest sequence it already had, in either database.
              const inserted = Number(
                db
                  .prepare(
                    `INSERT OR IGNORE INTO main.${identifier(table)} (${list}) SELECT ${list} FROM legacy.${identifier(table)}`,
                  )
                  .run().changes,
              )

              const aggregate = identifier("aggregate_id")
              const seq = identifier("seq")

              const updated = Number(
                db
                  .prepare(
                    `UPDATE main.${identifier(table)} AS target SET ${seq} = (SELECT max(source.${seq}) FROM legacy.${identifier(table)} AS source WHERE source.${aggregate} = target.${aggregate}) WHERE EXISTS (SELECT 1 FROM legacy.${identifier(table)} AS source WHERE source.${aggregate} = target.${aggregate} AND source.${seq} > target.${seq})`,
                  )
                  .run().changes,
              )

              return inserted + updated
            }

            return Number(
              db
                .prepare(
                  `INSERT OR IGNORE INTO main.${identifier(table)} (${list}) SELECT ${list} FROM legacy.${identifier(table)}`,
                )
                .run().changes,
            )
          })()

          if (changes > 0) {
            fileRows += changes
            tables += 1
          }
        }

        if (mainTables.has("credential") && legacyTables.has("credential")) {
          const legacyColumns = new Set(tableColumns(db, "legacy", "credential"))
          const columns = tableColumns(db, "main", "credential").filter((column) => legacyColumns.has(column))

          if (columns.length > 0) {
            if (legacyColumns.has("active") && legacyColumns.has("id") && legacyColumns.has("integration_id")) {
              trackActive(
                db.prepare("SELECT id, integration_id, active, time_updated FROM legacy.credential WHERE active = 1").all(),
              )
            }

            const list = columns.map(identifier).join(", ")
            // Imported accounts stay inactive until one active account per provider is chosen below.
            const select = columns.map((column) => (column === "active" ? "0" : identifier(column))).join(", ")

            const changes = Number(
              db
                .prepare(
                  `INSERT OR IGNORE INTO main.credential (${list}) SELECT ${select} FROM legacy.credential`,
                )
                .run().changes,
            )

            if (changes > 0) {
              fileCredentials += changes
              credentialsChanged = true
            }
          }
        }

        db.exec("COMMIT")

        if (fileRows > 0) {
          rows += fileRows
          log(`[session-data] recovered ${fileRows} rows from ${file}`)
        }

        if (fileCredentials > 0) {
          credentials += fileCredentials
          log(`[session-data] recovered ${fileCredentials} credentials from ${file}`)
        }
      } catch (error) {
        try {
          db.exec("ROLLBACK")
        } catch {}

        console.error(`[session-data] could not merge ${file}`, error)
      } finally {
        try {
          db.exec("DETACH DATABASE legacy")
        } catch {}
      }
    }

    // Keep exactly one active account per provider: the most recently updated one across every database.
    if (mainTables.has("credential") && active.size > 0) {
      const current = db.prepare("SELECT id FROM main.credential WHERE integration_id = ? AND active = 1")
      const disable = db.prepare("UPDATE main.credential SET active = 0 WHERE integration_id = ? AND active <> 0")
      const enable = db.prepare("UPDATE main.credential SET active = 1 WHERE id = ?")
      db.exec("BEGIN")

      try {
        for (const [integration, entries] of active) {
          const best = entries.reduce((a, b) => (b.updated > a.updated ? b : a))
          const chosen = current.all(integration).map((row) => String(row.id))

          if (chosen.length === 1 && chosen[0] === best.id) continue
          disable.run(integration)
          const changes = Number(enable.run(best.id).changes)

          if (changes > 0) credentialsChanged = true
        }

        db.exec("COMMIT")
      } catch (error) {
        try {
          db.exec("ROLLBACK")
        } catch {}

        console.error("[session-data] could not select active credentials", error)
      }
    }

    if (credentialsChanged) log(`[session-data] provider credentials synchronized (${credentials} imported)`)
  } finally {
    db.close()
  }

  return { tables, rows, credentials }
}

type FileSignature = {
  mtimeMs: number
  size: number
  walMtimeMs: number
  walSize: number
}

type BackupState = {
  signature?: FileSignature | null
  backupAt?: number
}

function fileSignature(file: string): FileSignature {
  const main = statSync(file)
  const walFile = `${file}-wal`
  const wal = existsSync(walFile) ? statSync(walFile) : undefined

  return {
    mtimeMs: main.mtimeMs,
    size: main.size,
    walMtimeMs: wal?.mtimeMs ?? 0,
    walSize: wal?.size ?? 0,
  }
}

function sameSignature(previous: FileSignature | null | undefined, current: FileSignature) {
  if (!previous) return false

  return (
    previous.mtimeMs === current.mtimeMs &&
    previous.size === current.size &&
    previous.walMtimeMs === current.walMtimeMs &&
    previous.walSize === current.walSize
  )
}

function stamp(now: number) {
  return new Date(now)
    .toISOString()
    .replace(/\.\d+Z$/, "")
    .replace(/[-:]/g, "")
    .replace("T", "-")
}

// Daily consistent snapshot of the session database, kept next to it. Only runs when the
// database changed since the last snapshot. Errors never block the app.
export function backupSessionDatabase(now = Date.now()) {
  const mainPath = sessionDatabasePath()

  if (!mainPath || !existsSync(mainPath)) return undefined

  try {
    const signature = fileSignature(mainPath)
    const dir = path.join(path.dirname(mainPath), "backups")
    const statePath = path.join(dir, "backup-state.json")

    if (existsSync(statePath)) {
      try {
        const state: BackupState = JSON.parse(readFileSync(statePath, "utf8"))

        if (state.backupAt && now - state.backupAt < BACKUP_INTERVAL_MS) return undefined

        if (sameSignature(state.signature, signature)) return undefined
      } catch {}
    }

    mkdirSync(dir, { recursive: true })
    let target = path.join(dir, `opencode-${stamp(now)}.db`)

    for (let attempt = 1; existsSync(target) && attempt < 10; attempt++) {
      target = path.join(dir, `opencode-${stamp(now)}-${attempt}.db`)
    }

    if (existsSync(target)) rmSync(target, { force: true })

    const db = new DatabaseSync(mainPath)

    try {
      db.exec("PRAGMA busy_timeout = 10000")
      db.exec(`VACUUM INTO ${quote(target)}`)
    } finally {
      db.close()
    }

    writeFileSync(statePath, JSON.stringify({ signature, backupAt: now }))

    const snapshots = readdirSync(dir)
      .filter((file) => /^opencode-.+\.db$/.test(file))
      .map((file) => ({ file, time: statSync(path.join(dir, file)).mtimeMs }))
      .sort((a, b) => b.time - a.time)

    for (const old of snapshots.slice(BACKUP_KEEP)) rmSync(path.join(dir, old.file), { force: true })

    console.log(`[session-data] backup created at ${target}`)

    return target
  } catch (error) {
    console.error("[session-data] backup failed", error)

    return undefined
  }
}

export function prepareSessionData() {
  if (process.env.OPENCODE_DB === ":memory:") return

  try {
    mergeChannelDatabases()
  } catch (error) {
    console.error("[session-data] merge failed", error)
  }

  const timer = setTimeout(() => backupSessionDatabase(), BACKUP_DELAY_MS)
  timer.unref?.()
}
