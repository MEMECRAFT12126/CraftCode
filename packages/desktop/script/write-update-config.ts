#!/usr/bin/env bun
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { getConfig } from "../electron-builder.config"

// Writes resources/app-update.yml the same way electron-builder does for an installer.
// `--prepackaged` packaging skips it, which disables the auto updater in the installed app.
const resources = process.argv[2]

if (!resources) {
  console.error("Usage: bun script/write-update-config.ts <resources dir>")
  process.exit(1)
}

const publish = getConfig().publish

if (!publish) {
  console.log("No update feed configured; app-update.yml was not written")
  process.exit(0)
}

const config = {
  ...publish,
  updaterCacheDirName: "craftcode-desktop-updater",
}

await mkdir(resources, { recursive: true })

await Bun.write(
  path.join(resources, "app-update.yml"),
  Object.entries(config)
    .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
    .join("\n") + "\n",
)

console.log(`Wrote app-update.yml in ${resources}`, config)
