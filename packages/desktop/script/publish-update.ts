#!/usr/bin/env bun
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"

type ReleaseAsset = {
  readonly id: number
  readonly name: string
}

type Release = {
  readonly id: number
  readonly tag_name: string
  readonly html_url: string
  readonly upload_url: string
  readonly assets: readonly ReleaseAsset[]
}

type ReleaseJson = {
  readonly id: number
  readonly tag_name: string
  readonly html_url: string
  readonly upload_url: string
  readonly assets?: readonly ReleaseAsset[]
}

const dir = path.resolve(
  import.meta.dir,
  "..",
  process.env.CRAFTCODE_UPDATE_BUILD_DIR ?? "dist/craftcode-account-installer",
)

const installer = "craftcode-desktop-win-x64.exe"

const blockmap = "craftcode-desktop-win-x64.exe.blockmap"

const portable = "craftcode-desktop-win-x64-portable.zip"

const latestPath = path.join(dir, "latest.yml")

const tag = process.env.CRAFTCODE_RELEASE_TAG ?? "craftcode-auto"

const owner = process.env.CRAFTCODE_RELEASE_OWNER ?? "MEMECRAFT12126"

const repo = process.env.CRAFTCODE_RELEASE_REPO ?? "CraftCode"

const token = process.env.CRAFTCODE_GITHUB_TOKEN

const required = [installer, blockmap, portable]

const missing = required.filter((file) => !existsSync(path.join(dir, file)))

if (missing.length > 0) {
  console.error(`Missing update artifacts in ${dir}: ${missing.join(", ")}`)
  process.exit(1)
}

const version = await readVersion()

if (!version) {
  console.error("Set CRAFTCODE_APP_VERSION or OPENCODE_VERSION before publishing an update")
  process.exit(1)
}

if (!existsSync(latestPath)) await writeLatestYml()

const latest = await Bun.file(latestPath).text()

const manifestVersion = latest.match(/^version:\s*(.+)$/m)?.[1]?.trim()

if (manifestVersion !== version) {
  console.error(`Version mismatch: ${manifestVersion ?? "missing"} != ${version}`)
  process.exit(1)
}

const uploads = [...required, "latest.yml"]

if (!token) {
  console.log(`Update artifacts are ready in ${dir}`)
  console.log("Set CRAFTCODE_GITHUB_TOKEN to upload them to GitHub Releases")
  process.exit(0)
}

const api = `https://api.github.com/repos/${owner}/${repo}`

const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
}

const release = await readRelease()

const assets = release.assets ?? []

for (const asset of assets) {
  if (!uploads.includes(asset.name)) continue

  const removed = await fetch(`${api}/releases/assets/${asset.id}`, { method: "DELETE", headers })

  if (!removed.ok) throw new Error(`Delete asset ${asset.name} failed: ${removed.status} ${await removed.text()}`)
}

for (const file of uploads) {
  const asset = path.join(dir, file)

  const upload = release.upload_url.replace(/\{\?.*\}/, "") + `?name=${encodeURIComponent(file)}`

  const proc = Bun.spawnSync({
    cmd: [
      "curl.exe",
      "-L",
      "-sS",
      "-X",
      "POST",
      "-H",
      `Authorization: Bearer ${token}`,
      "-H",
      "Accept: application/vnd.github+json",
      "-H",
      "Content-Type: application/octet-stream",
      "--data-binary",
      `@${asset}`,
      upload,
    ],
    stdout: "pipe",
    stderr: "pipe",
  })

  if (proc.exitCode !== 0) {
    throw new Error(`Upload ${file} failed: ${proc.stderr.toString().trim() || proc.exitCode}`)
  }

  console.log(`Uploaded ${file}`)
}

console.log(`Published ${version} to ${release.html_url}`)

console.log(`Update release: https://github.com/${owner}/${repo}/releases/tag/${tag}`)

console.log(`Update asset: https://github.com/${owner}/${repo}/releases/download/${tag}/latest.yml`)

async function readRelease(): Promise<Release> {
  const existing = await fetch(`${api}/releases/tags/${tag}`, { headers })

  if (existing.status === 404) {
    const created = await fetch(`${api}/releases`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: "main",
        name: `CraftCode ${version}`,
        prerelease: true,
        generate_release_notes: false,
      }),
    })

    if (created.ok) return parseRelease(created)

    throw new Error(`Create release failed: ${created.status} ${await created.text()}`)
  }

  if (existing.ok) return parseRelease(existing)

  throw new Error(`Read release failed: ${existing.status} ${await existing.text()}`)
}

async function parseRelease(response: Response): Promise<Release> {
  const body: ReleaseJson = await response.json()

  if (!body) {
    throw new Error("GitHub returned a malformed release")
  }

  return {
    id: body.id,
    tag_name: body.tag_name,
    html_url: body.html_url,
    upload_url: body.upload_url,
    assets: body.assets ?? [],
  }
}

async function writeLatestYml() {
  const bytes = await readFile(path.join(dir, installer))

  const sha512 = createHash("sha512").update(bytes).digest("base64")

  const manifest = [
    `version: ${version}`,
    `path: ${installer}`,
    `sha512: ${sha512}`,
    "files:",
    `  - url: ${installer}`,
    `    sha512: ${sha512}`,
    `    size: ${bytes.length}`,
    `releaseDate: ${JSON.stringify(new Date().toISOString())}`,
    "",
  ]

  await Bun.write(latestPath, manifest.join("\n"))
}

async function readVersion() {
  const configured = process.env.CRAFTCODE_APP_VERSION ?? process.env.OPENCODE_VERSION

  if (configured) return configured

  const file = path.join(dir, "..", "craftcode-account", "win-unpacked", "resources", "opencode-cli.version")

  if (existsSync(file)) return (await Bun.file(file).text()).trim()

  return undefined
}