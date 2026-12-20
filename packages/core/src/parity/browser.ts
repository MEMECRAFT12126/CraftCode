import { mkdirSync } from "node:fs"

export interface BrowserConfig {
  readonly headless?: boolean
  readonly cdpEndpoint?: string
  readonly screenshotsDir?: string
  readonly baseURL?: string
}

interface Locator {
  first(): Locator
  click(): Promise<void>
  innerText(): Promise<string>
}

interface Page {
  goto(url: string, options: { waitUntil: string }): Promise<unknown>
  getByRole(role: string, options: { name: string }): Locator
  locator(selector: string): Locator
  url(): string
  title(): Promise<string>
  screenshot(options: { path: string }): Promise<void>
}

interface BrowserContext {
  newPage(): Promise<Page>
}

interface Browser {
  newContext(): Promise<BrowserContext>
  close(): Promise<void>
}

type PlaywrightModule = {
  chromium: {
    launch(options: { headless: boolean }): Promise<Browser>
    connectOverCDP(url: string): Promise<Browser>
  }
}

export function validateBrowserConfig(config: BrowserConfig): string | undefined {
  if (config.cdpEndpoint && !/^https?:\/\//.test(config.cdpEndpoint)) return "cdpEndpoint must be an http(s) URL"
  if (config.screenshotsDir && config.screenshotsDir.length === 0) return "screenshotsDir cannot be empty"
  return undefined
}

export function browserTools(config: BrowserConfig): readonly {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  execute: (input: unknown, context: { root: string }) => Promise<unknown>
}[] {
  const run = async (input: Record<string, unknown>, action: "navigate" | "screenshot" | "click" | "text"): Promise<unknown> => {
    const error = validateBrowserConfig(config)
    if (error) throw new Error(error)
    try {
      const moduleName = "playwright"
      const playwright = (await import(moduleName)) as unknown as PlaywrightModule
      const browser: Browser = config.cdpEndpoint
        ? await playwright.chromium.connectOverCDP(config.cdpEndpoint)
        : await playwright.chromium.launch({ headless: config.headless ?? true })
      try {
        const context = await browser.newContext()
        const page = await context.newPage()
        if (config.baseURL && input.url && !/^https?:\/\//.test(String(input.url))) {
          ;(input as { url: string }).url = new URL(String(input.url), config.baseURL).toString()
        }
        if (action === "navigate") await page.goto(String(input.url), { waitUntil: "networkidle" })
        if (action === "click") await page.getByRole("link", { name: String(input.text ?? input.selector ?? "")}).first().click()
        if (action === "text") return await page.locator("body").innerText()
        if (action === "screenshot") {
          const dir = config.screenshotsDir ?? ".craftcode/screenshots"
          mkdirSync(dir, { recursive: true })
          const file = `${dir}/${Date.now()}.png`
          await page.screenshot({ path: file })
          return { path: file }
        }
        return { url: page.url(), title: await page.title() }
      } finally {
        if (!config.cdpEndpoint) await browser.close()
      }
    } catch (error) {
      throw new Error(`browser tool failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  return [
    {
      name: "browser_navigate",
      description: "Navigate the integrated browser to a URL",
      inputSchema: { type: "object", properties: { url: { type: "string" } }, required: ["url"], additionalProperties: false },
      execute: (input) => run(input as Record<string, unknown>, "navigate"),
    },
    {
      name: "browser_screenshot",
      description: "Capture a screenshot of the current page",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: (input) => run(input as Record<string, unknown>, "screenshot"),
    },
    {
      name: "browser_click",
      description: "Click a link or element by text or selector",
      inputSchema: {
        type: "object",
        properties: { text: { type: "string" }, selector: { type: "string" } },
        required: [],
        additionalProperties: false,
      },
      execute: (input) => run(input as Record<string, unknown>, "click"),
    },
    {
      name: "browser_text",
      description: "Extract the visible text of the current page",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: (input) => run(input as Record<string, unknown>, "text"),
    },
  ]
}