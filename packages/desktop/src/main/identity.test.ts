import { expect, test } from "bun:test"
import { isCollidingDevShortcut, resolveIdentity } from "./identity"

test.each([
  {
    channel: "dev",
    packaged: true,
    appName: "CraftCode",
    appID: "ai.craftcode.desktop.dev",
    appUserModelID: "ai.craftcode.desktop.dev",
  },
  {
    channel: "beta",
    packaged: true,
    appName: "CraftCode Beta",
    appID: "ai.craftcode.desktop.beta",
    appUserModelID: "ai.craftcode.desktop.beta",
  },
  {
    channel: "prod",
    packaged: true,
    appName: "CraftCode",
    appID: "ai.craftcode.desktop",
    appUserModelID: "ai.craftcode.desktop",
  },
  {
    channel: "local",
    packaged: false,
    appName: "CraftCode",
    appID: "ai.craftcode.desktop.dev",
    appUserModelID: "ai.craftcode.desktop.local",
  },
  {
    channel: "dev",
    packaged: false,
    appName: "CraftCode",
    appID: "ai.craftcode.desktop.dev",
    appUserModelID: "ai.craftcode.desktop.local",
  },
] as const)(
  "identity for $channel (packaged=$packaged) isolates unpackaged AUMID from installed channels",
  ({ channel, packaged, appName, appID, appUserModelID }) => {
    expect(resolveIdentity(channel, packaged)).toEqual({ appName, appID, appUserModelID })
  },
)

const installedExe = "C:\\Users\\user\\AppData\\Local\\Programs\\ai.craftcode.desktop.dev\\CraftCode.exe"

const devElectron = "D:\\repo\\node_modules\\electron\\dist\\electron.exe"

test.each([
  {
    name: "unpackaged Electron.lnk claiming the installed dev AUMID",
    shortcut: { appUserModelId: "ai.craftcode.desktop.dev", target: devElectron },
    expected: true,
  },
  {
    name: "case-insensitive AUMID match",
    shortcut: { appUserModelId: "AI.CraftCode.Desktop.Dev", target: devElectron },
    expected: true,
  },
  {
    name: "unpackaged Electron.lnk with the isolated local AUMID",
    shortcut: { appUserModelId: "ai.craftcode.desktop.local", target: devElectron },
    expected: false,
  },
  {
    name: "unrelated app shortcut",
    shortcut: { appUserModelId: "com.example.other", target: devElectron },
    expected: false,
  },
  {
    name: "shortcut without an AUMID",
    shortcut: { target: devElectron },
    expected: false,
  },
  {
    name: "shortcut targeting the installed executable itself",
    shortcut: { appUserModelId: "ai.craftcode.desktop.dev", target: installedExe.toLowerCase() },
    expected: false,
  },
])("isCollidingDevShortcut returns $expected for $name", ({ shortcut, expected }) => {
  expect(isCollidingDevShortcut(shortcut, "ai.craftcode.desktop.dev", installedExe)).toBe(expected)
})
