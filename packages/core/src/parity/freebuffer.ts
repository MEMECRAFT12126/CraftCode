export interface FreeModel {
  readonly id: string
  readonly contextTokens: number
  readonly free: boolean
}

export interface FreeBufferOptions {
  readonly enabled?: boolean
  readonly reservedTokens?: number
  readonly rotationMinutes?: number
}

export class FreeModelBuffer {
  readonly #models: readonly FreeModel[]
  readonly #reservedTokens: number
  readonly #enabled: boolean
  readonly #cooldowns = new Map<string, number>()

  constructor(models: readonly FreeModel[], options: FreeBufferOptions = {}) {
    this.#models = models
    this.#reservedTokens = options.reservedTokens ?? 8_000
    this.#enabled = options.enabled ?? true
  }

  select(usedTokens: number, now = Date.now()): FreeModel | undefined {
    if (!this.#enabled) return undefined
    const limit = usedTokens + this.#reservedTokens
    return this.#models.find((model) => {
      if (!model.free) return false
      if (model.contextTokens < limit) return false
      const cooldownUntil = this.#cooldowns.get(model.id) ?? 0
      return cooldownUntil <= now
    })
  }

  markCooldown(id: string, minutes = 30, now = Date.now()): void {
    this.#cooldowns.set(id, now + minutes * 60_000)
  }

  get models(): readonly FreeModel[] {
    return this.#models
  }
}