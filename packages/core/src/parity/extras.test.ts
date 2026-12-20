import { mkdirSync, mkdtempSync, writeFileSync, rmSync, existsSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { attachImages, buildUserContent } from "./images.js"
import { createShare, readShare } from "./share.js"
import { createStepSnapshotStore } from "./stepsnapshots.js"
import { loadPrompts, parsePromptInput } from "./prompts.js"
import { loadModeRules, evaluateMode } from "./moderules.js"
import { FreeModelBuffer } from "./freebuffer.js"
import { OllamaClient } from "./ollama.js"
import { Telemetry } from "./telemetry.js"
import { installEntry, readCatalog, searchMarketplace, uninstallEntry } from "./marketplace.js"
import { loadSkills, selectSkills } from "./skills.js"
import { loadLocalPlugins, pluginToolNames } from "./plugins.js"
import { browserTools, validateBrowserConfig } from "./browser.js"

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-extras-"))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nXQAAAAASUVORK5CYII="

describe("images", () => {
  test("attaches an image and builds model content", () => {
    const path = join(root, "shot.png")
    writeFileSync(path, Buffer.from(png, "base64"))
    const [image] = attachImages([path])
    expect(image!.mime).toBe("image/png")
    expect(image!.dataUrl.startsWith("data:image/png;base64,")).toBe(true)
    const content = buildUserContent("look", [image!])
    expect(content[0]).toEqual({ type: "text", text: "look" })
    expect(content[1]).toEqual({ type: "image", image: image!.dataUrl })
  })
})

describe("shares", () => {
  test("creates and reads a share with a token", () => {
    const share = createShare({ messages: [1] }, "Shared session", { dir: join(root, "share") })
    expect(readShare(join(root, "share"), share.id, share.token)?.transcript).toEqual({ messages: [1] })
    expect(readShare(join(root, "share"), share.id, "wrong")).toBeUndefined()
  })

  test("expires shares", () => {
    const share = createShare("x", "Expired", { dir: join(root, "share"), expiresInMs: -1_000 })
    expect(readShare(join(root, "share"), share.id, share.token)).toBeUndefined()
  })
})

describe("step snapshots", () => {
  test("rewinds a step", () => {
    writeFileSync(join(root, "a.txt"), "before")
    const steps = createStepSnapshotStore(root)
    steps.beforeStep("step-1", ["a.txt"])
    writeFileSync(join(root, "a.txt"), "after")
    const result = steps.rewind("step-1")
    expect(result.restored).toEqual(["a.txt"])
    expect(readFileSync(join(root, "a.txt"), "utf8")).toBe("before")
    expect(steps.listSteps().some((step) => step.stepId === "step-1")).toBe(true)
  })
})

describe("prompts and mode rules", () => {
  test("loads prompts and expands arguments", () => {
    mkdirSync(join(root, ".craftcode", "prompts"), { recursive: true })
    writeFileSync(
      join(root, ".craftcode", "prompts", "fix.md"),
      "---\nname: fix\ndescription: Fix it\n---\nFix $ARGUMENTS in $1\n",
    )
    const prompts = loadPrompts(root)
    expect(parsePromptInput("/fix src/a.ts bug", prompts)?.content).toBe("Fix src/a.ts bug in src/a.ts")
  })

  test("applies per-mode rules", () => {
    mkdirSync(join(root, ".craftcode"), { recursive: true })
    writeFileSync(
      join(root, ".craftcode", "mode-rules.json"),
      JSON.stringify({ build: { rules: [{ tools: ["write"], action: "allow" }] }, plan: { denyTools: ["write"] } }),
    )
    const rules = loadModeRules(root)
    expect(evaluateMode({ tool: "write", input: {} }, "build", [], rules).action).toBe("allow")
    expect(evaluateMode({ tool: "write", input: {} }, "plan", [], rules).action).toBe("deny")
  })
})

describe("free models and local models", () => {
  test("selects a free model inside the reserved budget", () => {
    const buffer = new FreeModelBuffer(
      [
        { id: "free-small", contextTokens: 10_000, free: true },
        { id: "paid", contextTokens: 200_000, free: false },
      ],
      { reservedTokens: 2_000 },
    )
    expect(buffer.select(7_000)?.id).toBe("free-small")
    expect(buffer.select(1_000_000)?.id).toBeUndefined()
    buffer.markCooldown("free-small", 30)
    expect(buffer.select(1_000)).toBeUndefined()
  })

  test("talks to Ollama and LM Studio", async () => {
    const calls: string[] = []
    const fetchImpl = async (input: string) => {
      calls.push(String(input))
      if (String(input).endsWith("/api/tags")) return new Response(JSON.stringify({ models: [{ name: "llama3" }] }))
      return new Response(JSON.stringify({ message: { content: "hello" } }))
    }
    const ollama = new OllamaClient({ baseURL: "http://127.0.0.1:11434" }, fetchImpl)
    expect(await ollama.listModels()).toEqual(["llama3"])
    expect(await ollama.chat([{ role: "user", content: "hi" }])).toBe("hello")
    expect(calls).toContain("http://127.0.0.1:11434/api/tags")
    const openai = new OllamaClient({ baseURL: "http://127.0.0.1:1234/v1", compatible: "openai" }, fetchImpl)
    expect(await openai.chat([{ role: "user", content: "hi" }])).toBe("hello")
  })
})

describe("telemetry", () => {
  test("is disabled by default and writes only when enabled", async () => {
    const off = new Telemetry({ file: join(root, "off.jsonl") })
    off.track("test", { value: 1 })
    await off.flush()
    expect(existsSync(join(root, "off.jsonl"))).toBe(false)
    const file = join(root, "on.jsonl")
    const on = new Telemetry({ enabled: true, file })
    on.track("test", { value: 1, token: "secret" })
    await on.flush()
    expect(readFileSync(file, "utf8")).toContain('"name":"test"')
    expect(readFileSync(file, "utf8")).not.toContain("secret")
  })
})

describe("marketplace and local assets", () => {
  test("installs and uninstalls MCP servers", () => {
    writeFileSync(
      join(root, "catalog.json"),
      JSON.stringify([
        {
          id: "fs",
          name: "Filesystem",
          description: "File tools",
          repository: "https://example.com/fs",
          server: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem"] },
          tools: { read: { action: "allow" } },
        },
      ]),
    )
    const entries = searchMarketplace(readCatalog(join(root, "catalog.json")), "file")
    expect(entries).toHaveLength(1)
    const installed = installEntry(root, entries, "fs")
    const server = installed.servers?.fs
    expect(server && "command" in server && server.command).toBe("npx")
    expect(installed.tools?.["fs.read"]).toBeDefined()
    const uninstalled = uninstallEntry(root, "fs")
    expect(uninstalled.servers?.fs).toBeUndefined()
  })

  test("loads skills and plugins", () => {
    mkdirSync(join(root, ".craftcode", "skills", "review"), { recursive: true })
    writeFileSync(join(root, ".craftcode", "skills", "review", "SKILL.md"), "---\nname: review\ndescription: Review\n---\nReview carefully\n")
    mkdirSync(join(root, ".craftcode", "plugins", "demo"), { recursive: true })
    writeFileSync(join(root, ".craftcode", "plugins", "demo", "plugin.json"), JSON.stringify({ name: "demo", version: "1", entry: "index.js" }))
    writeFileSync(join(root, ".craftcode", "plugins", "demo", "index.js"), "")
    expect(loadSkills(root).map((skill) => skill.name)).toEqual(["review"])
    expect(selectSkills(loadSkills(root), ["review"])).toHaveLength(1)
    const plugins = loadLocalPlugins(root)
    expect(plugins[0]!.toolsAvailable).toBe(true)
    expect(pluginToolNames(plugins)).toEqual([])
  })
})

describe("browser", () => {
  test("validates config and exposes tools", async () => {
    expect(validateBrowserConfig({ cdpEndpoint: "http://localhost:9222" })).toBeUndefined()
    expect(validateBrowserConfig({ cdpEndpoint: "ws://x" })).toBe("cdpEndpoint must be an http(s) URL")
    expect(validateBrowserConfig({ cdpEndpoint: "x" })).toBe("cdpEndpoint must be an http(s) URL")
    const tools = browserTools({})
    expect(tools.map((tool) => tool.name)).toEqual(["browser_navigate", "browser_screenshot", "browser_click", "browser_text"])
    await expect(tools[0]!.execute({ url: "https://example.com" }, { root })).rejects.toThrow("browser tool failed")
  })
})