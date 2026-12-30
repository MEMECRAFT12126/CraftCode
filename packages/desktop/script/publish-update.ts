#!/usr/bin/env bun
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import path from "node:path"

type ReleaseAsset = {
  readonly id: number
  readonly name: string
  readonly size?: number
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

const latestPath = path.join(dir, "latest.yml")

const tag = process.env.CRAFTCODE_RELEASE_TAG ?? "craftcode-auto"

const owner = process.env.CRAFTCODE_RELEASE_OWNER ?? "MEMECRAFT12126"

const repo = process.env.CRAFTCODE_RELEASE_REPO ?? "CraftCode"

const token = process.env.CRAFTCODE_GITHUB_TOKEN

const required = [installer, blockmap]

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

// Guard against publishing a new manifest over an installer built from an older version.
// That mismatch makes every app restart into the old build and show the same update again.
const installerVersion = readWindowsProductVersion(path.join(dir, installer))

if (process.platform === "win32") {
  if (!installerVersion) {
    console.error(`Could not read the version of ${installer}; refusing to publish an unverified installer`)
    process.exit(1)
  }

  if (installerVersion !== version && installerVersion !== `${version}.0`) {
    console.error(`Installer version mismatch: ${installerVersion} != ${version}`)
    process.exit(1)
  }

  console.log(`Installer version verified: ${installerVersion}`)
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

// New files are uploaded under a staging name and only replace the live assets once
// every upload is complete. A failed upload therefore leaves the previous feed intact.
const stagedPrefix = "staged-"

const stagedName = (file: string) => `${stagedPrefix}${file}`

await removeStagedAssets(release.id)

await uploadAll(release)

const refreshed = await readReleaseById(release.id)

const stagedIds = new Map<string, number>()

for (const file of uploads) {
  const staged = refreshed.assets.find((asset) => asset.name === stagedName(file))

  if (!staged) throw new Error(`Staged asset ${stagedName(file)} is missing after upload`)

  const localSize = (await stat(path.join(dir, file))).size

  if (staged.size !== undefined && staged.size !== localSize) {
    throw new Error(`Size mismatch for ${stagedName(file)}: ${staged.size} != ${localSize}`)
  }

  stagedIds.set(file, staged.id)
}

// Swap each file in order, with latest.yml last. The new manifest only becomes live
// after the new installer and blockmap are already in place under their final names.
for (const file of uploads) {
  const current = refreshed.assets.find((asset) => asset.name === file)

  if (current) await deleteAsset(current)

  await renameAsset(stagedIds.get(file)!, file)

  console.log(`Published ${file}`)
}

// electron-updater's GitHub feed reads /releases/latest, which ignores prereleases.
// Mark this release as the latest stable one so every installed app sees the new version.
const published = await fetch(`${api}/releases/${release.id}`, {
  method: "PATCH",
  headers,
  body: JSON.stringify({ prerelease: false, make_latest: "true" }),
})

if (!published.ok) throw new Error(`Mark release latest failed: ${published.status} ${await published.text()}`)

console.log(`Published ${version} to ${release.html_url}`)

console.log(`Update release: https://github.com/${owner}/${repo}/releases/tag/${tag}`)

console.log(`Update asset: https://github.com/${owner}/${repo}/releases/download/${tag}/latest.yml`)

function readWindowsProductVersion(file: string): string | null {
  if (process.platform !== "win32") return null
  const escaped = file.replaceAll("'", "''")

  const proc = Bun.spawnSync(
    [
      "powershell.exe",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `(Get-Item -LiteralPath '${escaped}').VersionInfo.ProductVersion`,
    ],
    { stdout: "pipe", stderr: "pipe" },
  )

  if (proc.exitCode !== 0) return null
  const raw = proc.stdout.toString().trim()

  return /\d+\.\d+\.\d+(?:\.\d+)?/.exec(raw)?.[0] ?? null
}

async function uploadAll(release: Release) {
  try {
    for (const file of uploads) await uploadAsset(release, file, stagedName(file))
  } catch (error) {
    await removeStagedAssets(release.id).catch(() => undefined)
    throw error
  }
}

async function uploadAsset(release: Release, file: string, name: string) {
  const asset = path.join(dir, file)
  const expectedSize = (await stat(asset)).size
  const upload = release.upload_url.replace(/\{\?.*\}/, "") + `?name=${encodeURIComponent(name)}`
  const attempts = 6
  let detail = ""

  for (let attempt = 1; attempt <= attempts; attempt++) {
    const proc = Bun.spawnSync({
      cmd: [
        "curl.exe",
        "-L",
        "-sS",
        "--fail-with-body",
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

    if (proc.exitCode === 0) {
      console.log(`Uploaded ${name}`)

      return
    }

    detail = proc.stderr.toString().trim() || proc.stdout.toString().trim() || String(proc.exitCode)
    // A reset can arrive after GitHub already stored the asset. Check before sending it again.
    const stored = (await readReleaseById(release.id)).assets.find((item) => item.name === name)

    if (stored?.size === expectedSize) {
      console.log(`Uploaded ${name} (stored before the connection dropped)`)

      return
    }

    if (attempt < attempts) {
      console.log(`Upload of ${name} failed (attempt ${attempt}/${attempts}): ${detail}. Retrying...`)
      await Bun.sleep(5000)
    }
  }

  throw new Error(`Upload ${name} failed: ${detail}`)
}

async function deleteAsset(asset: ReleaseAsset) {
  const removed = await fetch(`${api}/releases/assets/${asset.id}`, { method: "DELETE", headers })

  if (!removed.ok && removed.status !== 404) {
    throw new Error(`Delete asset ${asset.name} failed: ${removed.status} ${await removed.text()}`)
  }
}

async function renameAsset(id: number, name: string) {
  const renamed = await fetch(`${api}/releases/assets/${id}`, {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  })

  if (!renamed.ok) throw new Error(`Rename asset ${id} to ${name} failed: ${renamed.status} ${await renamed.text()}`)
}

async function removeStagedAssets(releaseId: number) {
  const stale = (await readReleaseById(releaseId)).assets.filter((asset) => asset.name.startsWith(stagedPrefix))

  for (const asset of stale) await deleteAsset(asset)
}

async function readReleaseById(id: number): Promise<Release> {
  const response = await fetch(`${api}/releases/${id}`, { headers })

  if (!response.ok) throw new Error(`Read release ${id} failed: ${response.status} ${await response.text()}`)

  return parseRelease(response)
}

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
        prerelease: false,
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
    assets: (body.assets ?? []).map((asset) => ({ id: asset.id, name: asset.name, size: asset.size })),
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