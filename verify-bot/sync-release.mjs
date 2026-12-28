#!/usr/bin/env node
// Syncs CraftBot (this bot) with the published CraftCode app version.
//
// Run automatically by `packages/desktop` release:update after publishing an app
// update. It bumps the bot version to the app version, writes VERSION, restarts
// CraftBot if it is running, and asks the local CraftCode gateway to reload its
// Discord bot (writing the app version into the server VERSION file first).
//
// Flags: --check (only compare versions, exit 1 on mismatch), --no-restart.
import { execFileSync, spawn } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const dir = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(dir, "..")
const flags = new Set(process.argv.slice(2))
const checkOnly = flags.has("--check")
const noRestart = flags.has("--no-restart")

function readAppVersion() {
  const configured = process.env.CRAFTCODE_APP_VERSION?.trim()
  if (configured) return configured
  const desktop = JSON.parse(readFileSync(path.join(root, "packages", "desktop", "package.json"), "utf8"))
  return String(desktop.version ?? "").trim()
}

const version = readAppVersion()
if (!/^\d+\.\d+\.\d+/.test(version)) {
  console.error("Cannot resolve the CraftCode app version (packages/desktop/package.json or CRAFTCODE_APP_VERSION).")
  process.exit(1)
}

const botPkgPath = path.join(dir, "package.json")
const botPkg = JSON.parse(readFileSync(botPkgPath, "utf8"))
const previous = String(botPkg.version ?? "")

if (checkOnly) {
  const synced = previous === version
  console.log(JSON.stringify({ craftbotVersion: previous, appVersion: version, synced }))
  process.exit(synced ? 0 : 1)
}

if (previous !== version) {
  botPkg.version = version
  writeFileSync(botPkgPath, `${JSON.stringify(botPkg, null, 2)}\n`)
}
writeFileSync(path.join(dir, "VERSION"), `${version}\n`)

function findRunningBotPids() {
  if (process.platform !== "win32") return []
  try {
    const script =
      "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | " +
      "Where-Object { $_.CommandLine -and $_.CommandLine -match 'index\\.js' -and $_.CommandLine -like '*verify-bot*' } | " +
      "Select-Object -ExpandProperty ProcessId"
    const output = execFileSync("powershell.exe", ["-NoProfile", "-Command", script], {
      encoding: "utf8",
      timeout: 10_000,
    })
    return output
      .split(/\r?\n/)
      .map((line) => Number.parseInt(line.trim(), 10))
      .filter((pid) => Number.isFinite(pid) && pid > 0)
  } catch {
    return []
  }
}

let restarted = false
if (!noRestart) {
  const pids = findRunningBotPids()
  if (pids.length > 0) {
    for (const pid of pids) {
      try {
        process.kill(pid)
      } catch {
        // The bot may already be stopping.
      }
    }
    const child = spawn(process.execPath, ["index.js"], {
      cwd: dir,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
    })
    child.unref()
    restarted = true
  }
}

// Ask the local CraftCode gateway (F:\CraftCode) to reload its Discord bot with
// the new app version. Missing server or stopped gateway is not a release error.
const serverDir = process.env.CRAFTCODE_SERVER_DIR || (existsSync("F:/CraftCode/app/discord_bot.py") ? "F:/CraftCode" : "")
let gateway = { server: serverDir || null, versionWritten: false, synced: false }

function readEnvValue(file, key, fallback = "") {
  if (!existsSync(file)) return fallback
  const line = readFileSync(file, "utf8")
    .split(/\r?\n/)
    .find((item) => new RegExp(`^\\s*${key}\\s*=`).test(item))
  if (!line) return fallback
  return line.replace(new RegExp(`^\\s*${key}\\s*=`), "").trim().replace(/^["']|["']$/g, "") || fallback
}

if (serverDir) {
  writeFileSync(path.join(serverDir, "VERSION"), `${version}\n`)
  gateway.versionWritten = true
  const envFile = path.join(serverDir, "Config", ".env")
  const port = readEnvValue(envFile, "API_PORT", "8080")
  const apiKey = readEnvValue(envFile, "CRAFTCODE_API_KEY")
  if (apiKey) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/v1/bot/sync`, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(8_000),
      })
      const data = await response.json().catch(() => ({}))
      gateway.synced = response.ok && data?.synced === true
      if (!gateway.synced) gateway.note = data?.error?.message ?? `HTTP ${response.status}`
    } catch (error) {
      gateway.note = error instanceof Error ? error.message : String(error)
    }
  } else {
    gateway.note = "CRAFTCODE_API_KEY is not set in Config/.env"
  }
}

console.log(
  JSON.stringify(
    {
      craftbot: { previousVersion: previous, version: previous === version ? previous : version, restarted },
      appVersion: version,
      gateway,
    },
    null,
    2,
  ),
)
