export interface OllamaConfig {
  readonly baseURL?: string
  readonly model?: string
  readonly host?: string
  readonly compatible?: "ollama" | "openai"
  readonly timeoutMs?: number
}

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant"
  readonly content: string
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

const DEFAULT_TIMEOUT = 120_000

export class OllamaClient {
  readonly #baseURL: string
  readonly #model: string
  readonly #compatible: "ollama" | "openai"
  readonly #fetch: FetchLike
  readonly #timeoutMs: number

  constructor(config: OllamaConfig = {}, fetchImpl: FetchLike = fetch) {
    this.#baseURL = (config.baseURL ?? config.host ?? "http://127.0.0.1:11434").replace(/\/+$/, "")
    this.#model = config.model ?? "llama3"
    this.#compatible = config.compatible ?? (this.#baseURL.includes("/v1") ? "openai" : "ollama")
    this.#fetch = fetchImpl
    this.#timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT
  }

  async listModels(): Promise<readonly string[]> {
    const response = await this.#fetch(`${this.#baseURL}/api/tags`, { signal: AbortSignal.timeout(this.#timeoutMs) })
    if (!response.ok) throw new Error(`Ollama tags failed: ${response.status}`)
    const data = (await response.json()) as { models?: readonly { name?: string; model?: string }[] }
    return (data.models ?? []).map((model) => model.model ?? model.name ?? "")
  }

  async chat(messages: readonly ChatMessage[], model?: string): Promise<string> {
    if (this.#compatible === "openai") {
      const response = await this.#fetch(`${this.#baseURL}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: model ?? this.#model, messages }),
        signal: AbortSignal.timeout(this.#timeoutMs),
      })
      if (!response.ok) throw new Error(`LM Studio chat failed: ${response.status}`)
      const data = (await response.json()) as { choices?: readonly { message?: { content?: string } }[]; message?: { content?: string } }
      return data.choices?.[0]?.message?.content ?? data.message?.content ?? ""
    }
    const response = await this.#fetch(`${this.#baseURL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: model ?? this.#model, messages, stream: false }),
      signal: AbortSignal.timeout(this.#timeoutMs),
    })
    if (!response.ok) throw new Error(`Ollama chat failed: ${response.status}`)
    const data = (await response.json()) as { message?: { content?: string } }
    return data.message?.content ?? ""
  }

  async health(): Promise<boolean> {
    try {
      await this.#fetch(`${this.#baseURL}/api/tags`, { signal: AbortSignal.timeout(5_000) })
      return true
    } catch {
      return false
    }
  }
}