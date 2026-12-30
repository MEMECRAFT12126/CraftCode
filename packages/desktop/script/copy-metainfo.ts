import { resolveChannel } from "./utils"

const arg = process.argv[2]

const channel = arg === "dev" || arg === "beta" || arg === "prod" ? arg : resolveChannel()

const appId = channel === "prod" ? "ai.craftcode.desktop" : `ai.craftcode.desktop.${channel}`

const productName = channel === "prod" || channel === "dev" ? "CraftCode" : "CraftCode Beta"

const summary = `CraftCode desktop app${channel !== "prod" ? ` (${channel})` : ""}`

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<component type="desktop-application">
  <id>${appId}</id>

  <metadata_license>CC0-1.0</metadata_license>
  <project_license>MIT</project_license>

  <name>${productName}</name>
  <summary>${summary}</summary>

  <developer id="ai.craftcode">
    <name>CraftCode contributors</name>
  </developer>

  <description>
    <p>
      CraftCode is a modified desktop build of opencode, the open source coding agent originally developed by Anomaly Innovations, Inc.
    </p>
  </description>

  <launchable type="desktop-id">${appId}.desktop</launchable>

  <content_rating type="oars-1.1" />

  <url type="bugtracker">https://github.com/MEMECRAFT12126/CraftCode/issues</url>
  <url type="homepage">https://craftcode-website.pages.dev</url>
  <url type="vcs-browser">https://craftcode-website.pages.dev</url>
</component>
`

await Bun.write(`resources/${appId}.metainfo.xml`, xml)

console.log(`Generated metainfo for ${channel} at resources/${appId}.metainfo.xml`)
