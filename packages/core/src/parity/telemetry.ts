import { appendFileSync, mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

export interface TelemetryEvent {
  readonly name: string
  readonly props?: Record<string, string | number | boolean>
}

export interface TelemetryOptions {
  readonly enabled?: boolean
  readonly endpoint?: string
  readonly file?: string
  readonly fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>
}

interface QueuedEvent {
  readonly name: string
  readonly props: Record<string, string | number | boolean>
  readonly timestamp: number
}

const MAX_PROPS = 20

export class Telemetry {
  readonly #enabled: boolean
  readonly #endpoint?: string
  readonly #file?: string
  readonly #fetch: (input: string, init?: RequestInit) => Promise<Response>
  readonly #queue: QueuedEvent[] = []

  constructor(options: TelemetryOptions = {}) {
    this.#enabled = options.enabled ?? false
    this.#endpoint = options.endpoint
    this.#file = options.file
    this.#fetch = options.fetchImpl ?? fetch
  }

  get enabled(): boolean {
    return this.#enabled
  }

  track(event: string, props: Record<string, string | number | boolean> = {}): void {
    if (!this.#enabled) return
    const sanitized: Record<string, string | number | boolean> = {}
    for (const [key, value] of Object.entries(props).slice(0, MAX_PROPS)) {
      if (typeof value === "string") {
        if (value.length > 200) continue
        if (/[?&]token=|\/s\//.test(value)) continue
      }
      if (/token|secret|password|authorization/i.test(key)) continue
      sanitized[key] = value
    }
    this.#queue.push({ name: event, props: sanitized, timestamp: Date.now() })
  }

  async flush(): Promise<void> {
    if (!this.#enabled || this.#queue.length === 0) return
    const events = this.#queue.splice(0)
    if (this.#endpoint) {
      try {
        await this.#fetch(this.#endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ events }),
        })
      } catch {
        // telemetry is best-effort and must never surface to the user
      }
      return
    }
    if (this.#file) {
      mkdirSync(dirname(this.#file), { recursive: true })
      appendFileSync(this.#file, `${events.map((event) => JSON.stringify(event)).join("\n")}\n`)
    }
  }

  dispose(): void {
    this.#queue.length = 0
    if (this.#file) writeFileSync(this.#file, "")
  }
}