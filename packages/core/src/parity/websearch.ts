export interface WebSearchResult {
  readonly title: string
  readonly url: string
  readonly snippet: string
}

export interface WebSearchConfig {
  readonly provider?: "duckduckgo" | "brave" | "searxng" | "custom"
  readonly apiKey?: string
  readonly baseURL?: string
  readonly timeoutMs?: number
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

const DEFAULT_TIMEOUT = 15_000

function normalizeResults(items: readonly { title?: string; url?: string; snippet?: string; description?: string; content?: string }[]): WebSearchResult[] {
  return items
    .filter((item) => Boolean(item.url))
    .map((item) => ({
      title: item.title ?? item.url ?? "",
      url: item.url ?? "",
      snippet: item.snippet ?? item.description ?? item.content ?? "",
    }))
}

export async function searchWeb(
  query: string,
  config: WebSearchConfig = {},
  fetchImpl: FetchLike = fetch,
): Promise<readonly WebSearchResult[]> {
  const provider = config.provider ?? "duckduckgo"
  const timeout = config.timeoutMs ?? DEFAULT_TIMEOUT
  if (provider === "brave") {
    if (!config.apiKey) throw new Error("brave provider requires apiKey")
    const response = await fetchImpl("https://api.search.brave.com/res/v1/web/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Subscription-Token": config.apiKey,
      },
      body: JSON.stringify({ q: query, count: 10 }),
      signal: AbortSignal.timeout(timeout),
    })
    if (!response.ok) throw new Error(`brave search failed: ${response.status}`)
    const data = (await response.json()) as { web?: { results?: readonly { title?: string; url?: string; description?: string }[] } }
    return normalizeResults(data.web?.results ?? [])
  }
  if (provider === "searxng") {
    const base = config.baseURL ?? "https://searxng"
    const url = `${base.replace(/\/$/, "")}/search?q=${encodeURIComponent(query)}&format=json`
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeout) })
    if (!response.ok) throw new Error(`searxng search failed: ${response.status}`)
    const data = (await response.json()) as { results?: readonly { title?: string; url?: string; content?: string }[] }
    return normalizeResults(data.results ?? [])
  }
  if (provider === "custom") {
    if (!config.baseURL) throw new Error("custom provider requires baseURL")
    const response = await fetchImpl(config.baseURL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(timeout),
    })
    if (!response.ok) throw new Error(`custom search failed: ${response.status}`)
    const data = (await response.json()) as { results?: readonly { title?: string; url?: string; snippet?: string }[] }
    return normalizeResults(data.results ?? [])
  }
  const response = await fetchImpl("https://html.duckduckgo.com/html/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ q: query }).toString(),
    signal: AbortSignal.timeout(timeout),
  })
  if (!response.ok) throw new Error(`duckduckgo search failed: ${response.status}`)
  const html = await response.text()
  const results: WebSearchResult[] = []
  const links = /<a rel="nofollow" class="result__a" href="([^"]+)">([\s\S]*?)<\/a>/g
  const snippets = /<a class="result__snippet" href="[^"]*">([\s\S]*?)<\/a>/g
  const urls = [...html.matchAll(links)]
  const snippetsText = [...html.matchAll(snippets)]
  for (let index = 0; index < urls.length; index++) {
    const link = urls[index]!
    results.push({
      title: stripTags(link[2] ?? ""),
      url: decodeHtml(link[1] ?? ""),
      snippet: stripTags(snippetsText[index]?.[1] ?? ""),
    })
  }
  return results.slice(0, 10)
}

function stripTags(value: string): string {
  return value.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
}

function decodeHtml(value: string): string {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
}

export const webSearchTool = {
  name: "web_search",
  description: "Search the web and return titles, URLs and snippets.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string" },
      provider: { type: "string", enum: ["duckduckgo", "brave", "searxng", "custom"] },
      apiKey: { type: "string" },
      baseURL: { type: "string" },
    },
    required: ["query"],
    additionalProperties: false,
  },
  execute: async (input: { query: string; provider?: WebSearchConfig["provider"]; apiKey?: string; baseURL?: string }) => ({
    results: await searchWeb(input.query, {
      provider: input.provider,
      apiKey: input.apiKey,
      baseURL: input.baseURL,
    }),
  }),
}