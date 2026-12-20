import { describe, expect, test } from "bun:test"
import { autoCompact, compact, estimateTokens, shouldCompact, type ChatMessage } from "./compaction.js"

const messages = (count: number): ChatMessage[] =>
  Array.from({ length: count }, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    content: `message ${index} ${"x".repeat(200)}`,
  }))

describe("compaction", () => {
  test("estimates tokens and detects overflow", () => {
    expect(estimateTokens("")).toBe(0)
    expect(estimateTokens("hello world")).toBeGreaterThan(0)
    expect(shouldCompact(messages(10), 500, 100)).toBe(true)
    expect(shouldCompact(messages(1), 100_000, 1_000)).toBe(false)
  })

  test("keeps the first user message, recent messages and a summary", async () => {
    const input = messages(30)
    const result = await compact(input, {
      thresholdTokens: 1_000,
      keepMessages: 5,
      summarize: ({ messages: toSummarize }) =>
        `summary of ${toSummarize.length} messages`,
    })
    expect(result.compacted).toBe(true)
    expect(result.messages[0]).toEqual(input[0])
    const summary = result.messages.find((message) => message.content.startsWith("Context summary:"))
    expect(summary?.content).toBe("Context summary: summary of 24 messages")
    const recent = input.slice(-5)
    for (const message of recent) expect(result.messages).toContainEqual(message)
    expect(result.messages.some((message) => message.content === input[2]!.content)).toBe(false)
  })

  test("autoCompact only compacts when needed", async () => {
    const small: ChatMessage[] = [{ role: "user", content: "hi" }]
    const skipped = await autoCompact(small, { thresholdTokens: 100_000, summarize: () => "x" })
    expect(skipped.compacted).toBe(false)
    const compacted = await autoCompact(messages(40), {
      thresholdTokens: 1_000,
      keepMessages: 5,
      summarize: () => "summary",
    })
    expect(compacted.compacted).toBe(true)
    expect(estimateTokens(compacted.messages)).toBeLessThan(1_000)
  })
})