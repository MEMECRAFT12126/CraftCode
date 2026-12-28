import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const dir = path.dirname(fileURLToPath(import.meta.url))
const downloads = path.resolve(dir, "../public/downloads")
const installer = path.join(downloads, "CraftCode-win-x64.exe")
const portable = path.join(downloads, "CraftCode-win-x64-portable.zip")
const installerSource = process.env.CRAFTCODE_DOWNLOAD_URL
const portableSource = process.env.CRAFTCODE_PORTABLE_URL
const CHUNK_SIZE = 20 * 1024 * 1024

await mkdir(downloads, { recursive: true })

async function download(source, file, label) {
  console.log(`Downloading ${label} from ${source}`)
  const response = await fetch(source, { redirect: "follow" })
  if (!response.ok) throw new Error(`${label} download failed: ${response.status} ${response.statusText}`)

  const bytes = await response.arrayBuffer()
  if (bytes.byteLength < 50_000_000) throw new Error(`${label} download is unexpectedly small; check ${label.replace(" ", "_").toUpperCase()}_URL`)

  await writeFile(file, Buffer.from(bytes))
}

if (installerSource) await download(installerSource, installer, "the CraftCode installer")
if (portableSource) await download(portableSource, portable, "the CraftCode portable build")

async function sha256(file) {
  const hash = createHash("sha256")

  for await (const chunk of createReadStream(file, { highWaterMark: 1024 * 1024 })) hash.update(chunk)

  return hash.digest("hex")
}

const partsDir = path.join(downloads, "parts")
const shaFile = path.join(downloads, "installer.sha256")

// The installer is larger than the Cloudflare Pages file limit, so it is split into 20 MB parts.
// The page downloads and joins the parts, then checks the SHA-256 before running the installer.
if (existsSync(installer)) {
  console.log("Chunking the CraftCode installer into 20 MB parts")
  const bytes = await readFile(installer)
  await rm(partsDir, { recursive: true, force: true })
  await mkdir(partsDir, { recursive: true })
  let index = 0
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const part = bytes.subarray(offset, Math.min(offset + CHUNK_SIZE, bytes.length))
    await writeFile(path.join(partsDir, `part-${String(index).padStart(3, "0")}.bin`), part)
    index += 1
  }
  await writeFile(shaFile, `${await sha256(installer)}\n`)
  // Keep the full installer out of the deployed folder; the page uses the parts instead.
  await unlink(installer)
}

const hasInstaller = existsSync(installer)
const hasPortable = existsSync(portable)
const partFiles = existsSync(partsDir) ? readdirSync(partsDir).filter((name) => name.endsWith(".bin")).sort() : []
const chunkedSha = existsSync(shaFile) ? readFileSync(shaFile, "utf8").trim() : undefined
const chunked = partFiles.length > 0 && !!chunkedSha
const RELEASE_BASE = "https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto"
// A public URL is required so the download buttons resolve; env vars override, the GitHub
// release is the default because the installers are published there.
const publicInstallerUrl =
  process.env.CRAFTCODE_PUBLIC_DOWNLOAD_URL || `${RELEASE_BASE}/craftcode-desktop-win-x64.exe`
const publicPortableUrl =
  process.env.CRAFTCODE_PUBLIC_PORTABLE_URL || `${RELEASE_BASE}/craftcode-desktop-win-x64-portable.zip`

let version = process.env.CRAFTCODE_VERSION
if (!version) {
  try {
    version = JSON.parse(readFileSync(path.resolve(dir, "../../../packages/desktop/package.json"), "utf8")).version
  } catch {
    version = undefined
  }
}

const manifest = {
  available: chunked || hasInstaller || !!publicInstallerUrl,
  version,
  chunked,
  parts: chunked
    ? partFiles.map((name) => ({ url: `/downloads/parts/${name}`, size: statSync(path.join(partsDir, name)).size }))
    : undefined,
  url: publicInstallerUrl ?? (hasInstaller ? "/downloads/CraftCode-win-x64.exe" : undefined),
  portableAvailable: hasPortable || !!publicPortableUrl,
  portableUrl: publicPortableUrl ?? (hasPortable ? "/downloads/CraftCode-win-x64-portable.zip" : undefined),
  installerSha256: chunked ? chunkedSha : hasInstaller ? await sha256(installer) : undefined,
  portableSha256: hasPortable ? await sha256(portable) : undefined,
}

await writeFile(path.join(downloads, "available.json"), `${JSON.stringify(manifest, null, 2)}\n`)

if (manifest.installerSha256) console.log(`CraftCode installer is ready with SHA-256 ${manifest.installerSha256}`)
if (manifest.portableSha256) console.log(`CraftCode portable build is ready with SHA-256 ${manifest.portableSha256}`)
if (!manifest.available && !manifest.portableAvailable)
  console.log("No local download found; set CRAFTCODE_DOWNLOAD_URL or CRAFTCODE_PORTABLE_URL before deploying")
