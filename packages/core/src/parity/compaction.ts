export interface ChatMessage {
  readonly role: "system" | "user" | "assistant" | "tool"
  readonly content: string
}

export interface CompactionOptions {
  readonly thresholdTokens?: number
  readonly reserveTokens?: number
  readonly keepMessages?: number
  readonly summarize: (input: {
    readonly existingSummary?: string
    readonly messages: readonly ChatMessage[]
  }) => Promise<string> | string
}

export interface CompactionResult {
  readonly messages: readonly ChatMessage[]
  readonly summary: string
  readonly compacted: boolean
}

export function estimateTokens(text: string): number
export function estimateTokens(messages: readonly ChatMessage[]): number
export function estimateTokens(input: string | readonly ChatMessage[]): number {
  if (typeof input === "string") {
    if (input.length === 0) return 0
    const words = input.split(/\s+/).length
    return Math.max(1, Math.ceil(input.length / 4) + Math.floor(words / 10))
  }
  return input.reduce((total, message) => total + estimateTokens(message.content) + 8, 0)
}

export function shouldCompact(
  messages: readonly ChatMessage[],
  thresholdTokens = 128_000,
  reserveTokens = 16_000,
): boolean {
  return estimateTokens(messages) > Math.max(1, thresholdTokens - reserveTokens)
}

export async function compact(
  messages: readonly ChatMessage[],
  options: CompactionOptions,
): Promise<CompactionResult> {
  const keepMessages = options.keepMessages ?? 20
  const system = messages.filter((message) => message.role === "system")
  const other = messages.filter((message) => message.role !== "system")
  const recent = other.slice(-keepMessages)
  const older = other.slice(0, -keepMessages)
  const firstUser = other.find((message) => message.role === "user")
  const toSummarize = older.filter((message) => message !== firstUser)
  const parts = toSummarize.map((message) => `${message.role.toUpperCase()}: ${message.content}`)
  const existingSummary = messages.find(
    (message) => message.role === "system" && message.content.startsWith("Context summary:"),
  )?.content.replace("Context summary:", "").trim()
  const summary =
    parts.length === 0
      ? (existingSummary ?? "")
      : await options.summarize({ existingSummary, messages: toSummarize })
  const kept = new Set(recent)
  const preservedFirst = firstUser && !kept.has(firstUser) ? [firstUser] : []
  const summaryMessage: ChatMessage = {
    role: "system",
    content: `Context summary: ${summary}`,
  }
  return {
    messages: [...system, ...preservedFirst, summaryMessage, ...recent],
    summary,
    compacted: parts.length > 0,
  }
}

export async function autoCompact(
  messages: readonly ChatMessage[],
  options: CompactionOptions,
): Promise<CompactionResult> {
  const threshold = options.thresholdTokens ?? 128_000
  const reserve = options.reserveTokens ?? 16_000
  if (!shouldCompact(messages, threshold, reserve)) return { messages, summary: "", compacted: false }
  const result = await compact(messages, options)
  return estimateTokens(result.messages) > threshold - reserve ? result : result
}