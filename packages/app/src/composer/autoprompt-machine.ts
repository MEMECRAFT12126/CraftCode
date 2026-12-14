import type { AutoPrompt } from "./schema"

export const DISABLED_AUTOPROMPT: AutoPrompt = Object.freeze({ enabled: false, prompt: "", remaining: 0 })

export type AutoPromptEvent =
  | { readonly type: "arm"; readonly max: number }
  | { readonly type: "prompt"; readonly text: string }
  | { readonly type: "stop" }
  | { readonly type: "turn.succeeded"; readonly eventID: string; readonly allowed: boolean; readonly done: boolean }
  | { readonly type: "turn.failed" }
  | { readonly type: "turn.interrupted"; readonly reason: "user" | "shutdown" | "superseded" | "inactivity" }
  | { readonly type: "send.failed"; readonly eventID: string }

export type AutoPromptEffect =
  | { readonly type: "send"; readonly prompt: string; readonly eventID: string }
  | { readonly type: "notify"; readonly kind: "completed" | "limit" | "failed" }

export type AutoPromptTransition = {
  readonly state: AutoPrompt
  readonly effects: readonly AutoPromptEffect[]
}

const stay = (state: AutoPrompt): AutoPromptTransition => ({ state, effects: [] })

const change = (state: AutoPrompt, effects: readonly AutoPromptEffect[] = []): AutoPromptTransition => ({ state, effects })

export function transitionAutoPrompt(state: AutoPrompt, event: AutoPromptEvent): AutoPromptTransition {
  if (event.type === "prompt") return change({ ...state, prompt: event.text })

  if (event.type === "arm") {
    if (state.enabled || !state.prompt.trim()) return stay(state)

    return change({ enabled: true, prompt: state.prompt, remaining: Math.max(1, Math.trunc(event.max)) })
  }

  if (event.type === "stop") return change({ ...state, enabled: false })

  if (event.type === "turn.failed") {
    if (!state.enabled) return stay(state)

    return change({ ...state, enabled: false }, [{ type: "notify", kind: "failed" }])
  }

  if (event.type === "turn.interrupted") {
    if (event.reason !== "user" || !state.enabled) return stay(state)

    return change({ ...state, enabled: false })
  }

  if (event.type === "send.failed") {
    if (state.lastEvent !== event.eventID) return stay(state)

    return change({ ...state, enabled: false }, [{ type: "notify", kind: "failed" }])
  }

  if (!state.enabled || state.lastEvent === event.eventID) return stay(state)

  if (event.done) return change({ ...state, enabled: false }, [{ type: "notify", kind: "completed" }])

  if (!event.allowed || !state.prompt.trim() || state.remaining <= 0) return stay(state)

  const remaining = state.remaining - 1
  const effects: AutoPromptEffect[] = [{ type: "send", prompt: state.prompt.trim(), eventID: event.eventID }]

  if (remaining === 0) effects.push({ type: "notify", kind: "limit" })

  return change(
    {
      enabled: remaining > 0,
      prompt: state.prompt,
      remaining,
      lastEvent: event.eventID,
    },
    effects,
  )
}
