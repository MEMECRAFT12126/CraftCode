export interface RouterRequest {
  readonly prompt: string
  readonly model?: string
  readonly temperature?: number
}

export interface RouterProvider {
  readonly name: string
  readonly complete: (request: RouterRequest, signal: AbortSignal) => Promise<string>
}

export interface RouterOptions {
  readonly timeoutMs?: number
  readonly fallbacks?: readonly string[]
}

interface Attempt {
  readonly provider: string
  readonly ok: boolean
  readonly error?: string
}

export class ProviderRouter {
  readonly #providers: Map<string, RouterProvider>
  readonly #order: string[]
  readonly #timeoutMs: number
  readonly #attempts: Attempt[] = []

  constructor(providers: readonly RouterProvider[], options: RouterOptions = {}) {
    this.#providers = new Map(providers.map((provider) => [provider.name, provider]))
    this.#timeoutMs = options.timeoutMs ?? 60_000
    this.#order = [options.fallbacks ?? [], ...providers.map((provider) => provider.name)].flat()
  }

  async complete(prompt: string, preferred?: string): Promise<string> {
    const order = preferred ? [preferred, ...this.#order.filter((name) => name !== preferred)] : this.#order
    const failures: Attempt[] = []
    for (const name of order) {
      const provider = this.#providers.get(name)
      if (!provider) continue
      try {
        const text = await provider.complete({ prompt }, AbortSignal.timeout(this.#timeoutMs))
        this.#attempts.push({ provider: name, ok: true })
        return text
      } catch (error) {
        const attempt = {
          provider: name,
          ok: false,
          error: error instanceof Error ? error.message : String(error),
        }
        failures.push(attempt)
        this.#attempts.push(attempt)
      }
    }
    throw new Error(
      `all providers failed: ${failures.map((attempt) => `${attempt.provider}: ${attempt.error ?? "unknown"}`).join("; ")}`,
    )
  }

  metrics(): readonly Attempt[] {
    return this.#attempts
  }

  async *stream(prompt: string, preferred?: string): AsyncGenerator<string> {
    const text = await this.complete(prompt, preferred)
    for (const chunk of text.match(/.{1,32}/gs) ?? []) yield chunk
  }
}