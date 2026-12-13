import { describe, expect, test } from "bun:test"
import { DISABLED_AUTOPROMPT, transitionAutoPrompt, type AutoPromptEffect } from "./autoprompt-machine"
import { createMemoryComposerState } from "./state"

const sends = (effects: readonly AutoPromptEffect[]) => effects.filter((effect) => effect.type === "send")

const notes = (effects: readonly AutoPromptEffect[]) =>
  effects.flatMap((effect) => (effect.type === "notify" ? [effect.kind] : []))

describe("Autoprompt", () => {
  test("arms only with a saved prompt and sends once per completed turn", () => {
    const edited = transitionAutoPrompt(DISABLED_AUTOPROMPT, { type: "prompt", text: "Continue" })
    const armed = transitionAutoPrompt(edited.state, { type: "arm", max: 2 })

    expect(armed.state).toEqual({ enabled: true, prompt: "Continue", remaining: 2 })
    expect(transitionAutoPrompt(DISABLED_AUTOPROMPT, { type: "arm", max: 2 })).toEqual({
      state: DISABLED_AUTOPROMPT,
      effects: [],
    })

    const fired = transitionAutoPrompt(armed.state, {
      type: "turn.succeeded",
      eventID: "turn-1",
      allowed: true,
      done: false,
    })

    expect(sends(fired.effects)).toEqual([{ type: "send", prompt: "Continue", eventID: "turn-1" }])
    expect(fired.state).toMatchObject({ enabled: true, remaining: 1, lastEvent: "turn-1" })

    const duplicate = transitionAutoPrompt(fired.state, {
      type: "turn.succeeded",
      eventID: "turn-1",
      allowed: true,
      done: false,
    })

    expect(duplicate.state).toBe(fired.state)
    expect(duplicate.effects).toEqual([])
  })

  test("waits for user work instead of jumping the queue or a pending request", () => {
    const armed = transitionAutoPrompt(
      { enabled: true, prompt: "Continue", remaining: 3 },
      { type: "turn.succeeded", eventID: "turn-1", allowed: false, done: false },
    )

    expect(armed.effects).toEqual([])
    expect(armed.state).toEqual({ enabled: true, prompt: "Continue", remaining: 3 })
  })

  test("stops at the iteration cap and reports a failed final send too", () => {
    const fired = transitionAutoPrompt(
      { enabled: true, prompt: "Continue", remaining: 1 },
      { type: "turn.succeeded", eventID: "turn-final", allowed: true, done: false },
    )

    expect(fired.state).toMatchObject({ enabled: false, remaining: 0, lastEvent: "turn-final" })
    expect(sends(fired.effects)).toHaveLength(1)
    expect(notes(fired.effects)).toEqual(["limit"])

    const failed = transitionAutoPrompt(fired.state, { type: "send.failed", eventID: "turn-final" })
    expect(failed.state.enabled).toBe(false)
    expect(notes(failed.effects)).toEqual(["failed"])
  })

  test("disarms on the completion marker, a failed turn, and user interruption", () => {
    const armed = { enabled: true, prompt: "Continue", remaining: 4 }

    const done = transitionAutoPrompt(armed, {
      type: "turn.succeeded",
      eventID: "turn-done",
      allowed: false,
      done: true,
    })

    expect(done.state.enabled).toBe(false)
    expect(sends(done.effects)).toEqual([])
    expect(notes(done.effects)).toEqual(["completed"])

    const failed = transitionAutoPrompt(armed, { type: "turn.failed" })
    expect(failed.state.enabled).toBe(false)
    expect(notes(failed.effects)).toEqual(["failed"])

    const interrupted = transitionAutoPrompt(armed, { type: "turn.interrupted", reason: "user" })
    expect(interrupted.state.enabled).toBe(false)
    expect(interrupted.effects).toEqual([])

    const shutdown = transitionAutoPrompt(armed, { type: "turn.interrupted", reason: "shutdown" })
    expect(shutdown.state).toBe(armed)
    expect(shutdown.effects).toEqual([])
  })

  test("keeps the saved prompt and remaining allowance when the composer resets", () => {
    const composer = createMemoryComposerState().capture()
    composer.store[1]("autoprompt", { enabled: true, prompt: "Continue", remaining: 4 })
    composer.reset()

    expect(composer.store[0]().autoprompt).toEqual({ enabled: true, prompt: "Continue", remaining: 4 })
    expect(composer.current()).toEqual([{ type: "text", content: "", start: 0, end: 0 }])
  })
})
