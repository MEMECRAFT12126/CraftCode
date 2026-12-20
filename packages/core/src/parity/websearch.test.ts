import { describe, expect, test } from "bun:test"
import { searchWeb } from "./websearch.js"

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })

describe("web search", () => {
  test("searches Brave", async () => {
    const fetchImpl = async () =>
      jsonResponse({
        web: {
          results: [
            { title: "Bun", url: "https://bun.sh", description: "Fast runtime" },
            { title: "Effect", url: "https://effect.website", description: "Effects" },
          ],
        },
      })
    const results = await searchWeb("bun runtime", { provider: "brave", apiKey: "key" }, fetchImpl)
    expect(results).toEqual([
      { title: "Bun", url: "https://bun.sh", snippet: "Fast runtime" },
      { title: "Effect", url: "https://effect.website", snippet: "Effects" },
    ])
  })

  test("searches SearXNG", async () => {
    const fetchImpl = async () =>
      jsonResponse({ results: [{ title: "Docs", url: "https://example.com", content: "Example docs" }] })
    const results = await searchWeb("docs", { provider: "searxng", baseURL: "https://searx.example" }, fetchImpl)
    expect(results[0]?.url).toBe("https://example.com")
  })

  test("parses DuckDuckGo HTML", async () => {
    const html = `
      <div><a rel="nofollow" class="result__a" href="https://a.example/?x=1&amp;y=2">First</a></div>
      <div><a class="result__snippet" href="https://a.example">A snippet</a></div>
      <div><a rel="nofollow" class="result__a" href="https://b.example">Second</a></div>
      <div><a class="result__snippet" href="https://b.example">Second snippet</a></div>
    `
    const fetchImpl = async () => new Response(html, { status: 200 })
    const results = await searchWeb("query", { provider: "duckduckgo" }, fetchImpl)
    expect(results).toHaveLength(2)
    expect(results[0]!.title).toBe("First")
    expect(results[0]!.url).toBe("https://a.example/?x=1&y=2")
    expect(results[0]!.snippet).toBe("A snippet")
  })

  test("requires credentials for Brave and custom", async () => {
    await expect(searchWeb("q", { provider: "brave" })).rejects.toThrow("requires apiKey")
    await expect(searchWeb("q", { provider: "custom" })).rejects.toThrow("requires baseURL")
  })
})