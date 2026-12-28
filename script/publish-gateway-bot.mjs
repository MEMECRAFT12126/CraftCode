#!/usr/bin/env node
// Publishes the gateway Discord bot (app/discord_bot.py) to the craftcode-auto
// release next to the app installer. Gateways on any server read
// craftcode-bot.json and update the bot when the app version is newer.
//
// Source: CRAFTCODE_BOT_SOURCE, or F:/CraftCode/app/discord_bot.py when present.
// Token:  CRAFTCODE_GITHUB_TOKEN (same as the desktop release script).
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const token = process.env.CRAFTCODE_GITHUB_TOKEN || process.env.GITHUB_TOKEN
const owner = process.env.CRAFTCODE_RELEASE_OWNER || "MEMECRAFT12126"
const repo = process.env.CRAFTCODE_RELEASE_REPO || "CraftCode"
const tag = process.env.CRAFTCODE_RELEASE_TAG || "craftcode-auto"

function appVersion() {
  const configured = process.env.CRAFTCODE_APP_VERSION?.trim()
  if (configured) return configured
  return String(JSON.parse(readFileSync(path.join(root, "packages", "desktop", "package.json"), "utf8")).version ?? "")
}

const version = appVersion()
if (!/^\d+\.\d+\.\d+/.test(version)) {
  console.error("Cannot resolve the CraftCode app version.")
  process.exit(1)
}

const source =
  process.env.CRAFTCODE_BOT_SOURCE || (existsSync("F:/CraftCode/app/discord_bot.py") ? "F:/CraftCode/app/discord_bot.py" : "")
if (!source || !existsSync(source)) {
  console.log("Gateway bot source not found (set CRAFTCODE_BOT_SOURCE); skipping bot publish.")
  process.exit(0)
}
if (!token) {
  console.log("CRAFTCODE_GITHUB_TOKEN is not set; skipping bot publish.")
  process.exit(0)
}

const code = readFileSync(source, "utf8").replace(/\r\n/g, "\n")
if (!/class\s+CraftCodeBot\b/.test(code)) {
  console.error("Bot source does not define CraftCodeBot.")
  process.exit(1)
}
const sha256 = createHash("sha256").update(code, "utf8").digest("hex")
const manifest = {
  version,
  file: "craftcode-bot.py",
  sha256,
  size: Buffer.byteLength(code, "utf8"),
  published_at: new Date().toISOString(),
}

const work = mkdtempSync(path.join(tmpdir(), "cc-bot-publish-"))
writeFileSync(path.join(work, "craftcode-bot.py"), code)
writeFileSync(path.join(work, "craftcode-bot.json"), `${JSON.stringify(manifest, null, 2)}\n`)

const api = "https://api.github.com"
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
}

async function readRelease() {
  const response = await fetch(`${api}/repos/${owner}/${repo}/releases/tags/${tag}`, { headers })
  if (!response.ok) throw new Error(`Read release failed: ${response.status} ${await response.text()}`)
  return response.json()
}

async function uploadAsset(release, name, stagedName) {
  const uploadUrl = `${release.upload_url.replace(/\{\?.*\}/, "")}?name=${encodeURIComponent(stagedName)}`
  const body = readFileSync(path.join(work, name))
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/octet-stream", "Content-Length": String(body.length) },
    body,
  })
  if (!response.ok) throw new Error(`Upload ${name} failed: ${response.status} ${await response.text()}`)
  console.log(`Uploaded ${stagedName}`)
}

async function main() {
  const release = await readRelease()
  for (const asset of release.assets ?? []) {
    if (asset.name.startsWith("staged-craftcode-bot")) {
      await fetch(`${api}/repos/${owner}/${repo}/releases/assets/${asset.id}`, { method: "DELETE", headers })
    }
  }

  const files = ["craftcode-bot.py", "craftcode-bot.json"]
  for (const name of files) await uploadAsset(release, name, `staged-${name}`)

  const refreshed = await readRelease()
  for (const name of files) {
    const staged = (refreshed.assets ?? []).find((asset) => asset.name === `staged-${name}`)
    if (!staged) throw new Error(`Staged asset is missing after upload: staged-${name}`)
    const localSize = Buffer.byteLength(readFileSync(path.join(work, name)))
    if (staged.size !== undefined && staged.size !== localSize) {
      throw new Error(`Size mismatch for ${name}: ${staged.size} != ${localSize}`)
    }
    const current = (refreshed.assets ?? []).find((asset) => asset.name === name)
    if (current) {
      const removed = await fetch(`${api}/repos/${owner}/${repo}/releases/assets/${current.id}`, { method: "DELETE", headers })
      if (!removed.ok && removed.status !== 404) throw new Error(`Delete old ${name} failed: ${removed.status}`)
    }
    const renamed = await fetch(`${api}/repos/${owner}/${repo}/releases/assets/${staged.id}`, {
      method: "PATCH",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ name }),
    })
    if (!renamed.ok) throw new Error(`Rename ${name} failed: ${renamed.status} ${await renamed.text()}`)
    console.log(`Published ${name}`)
  }
  console.log(`Gateway bot ${version} published to ${tag} (sha256 ${sha256})`)
}

try {
  await main()
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
