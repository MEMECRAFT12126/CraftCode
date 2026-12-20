import { describe, expect, test } from "bun:test"
import { getMode, modePrompt, resolveModes } from "./modes.js"
import { ProviderRouter } from "./router.js"

describe("modes", () => {
  test("resolves built-in and custom modes", () => {
    const modes = resolveModes([{ name: "build", prompt: "Custom build" }, { name: "review", prompt: "Review only" }])
    expect(modes).toHaveLength(6)
    expect(getMode("build", []).prompt).toContain("build mode")
    expect(getMode("build", modes).prompt).toBe("Custom build")
    expect(getMode("review", modes).name).toBe("review")
    expect(modePrompt(getMode("plan"))).toContain("plan mode")
  })

  test("read-only modes deny edits", async () => {
    const { evaluate } = await import("./permissions.js")
    for (const name of ["plan", "architect", "debug", "ask"]) {
      expect(evaluate({ tool: "write", input: { path: "a.ts" } }, name as never).action).toBe("deny")
    }
  })
})

describe("provider router", () => {
  const ok = (name: string, value: string) => ({
    name,
    complete: async () => value,
  })

  test("falls back when a provider fails", async () => {
    const router = new ProviderRouter([
      { name: "broken", complete: async () => Promise.reject(new Error("down")) },
      ok("good", "from good"),
    ])
    expect(await router.complete("hi")).toBe("from good")
    expect(router.metrics()).toHaveLength(2)
  })

  test("prefers the requested provider", async () => {
    const router = new ProviderRouter([ok("a", "A"), ok("b", "B")])
    expect(await router.complete("hi", "b")).toBe("B")
  })

  test("reports every failure", async () => {
    const router = new ProviderRouter([
      { name: "one", complete: async () => Promise.reject(new Error("e1")) },
      { name: "two", complete: async () => Promise.reject(new Error("e2")) },
    ])
    await expect(router.complete("hi")).rejects.toThrow("all providers failed")
    expect(router.metrics()).toHaveLength(2)
  })
})