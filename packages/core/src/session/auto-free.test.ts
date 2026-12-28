import { describe, expect, test } from "bun:test"
import type { Model } from "@opencode/schema/model"
import {
  AUTO_FREE_FAST_MODEL,
  AUTO_FREE_MODEL,
  AUTO_FREE_PROVIDER,
  AUTO_FREE_SMART_MODEL,
  autoFreeMode,
  freeModels,
  isAutoFree,
  isExhaustion,
  isFreeModel,
  nextAutoFreeIndex,
  parseIndex,
  resolveAutoFree,
} from "./auto-free.js"

const model = (id: string, input: number, providerID = AUTO_FREE_PROVIDER): Model.Info => ({
  id: id as Model.ID,
  modelID: id as Model.ID,
  providerID: providerID as Model.Info["providerID"],
  name: id,
  capabilities: {} as Model.Info["capabilities"],
  variants: [],
  time: { released: 0 },
  cost: [{ input: input as Model.Info["cost"][number]["input"], output: input as Model.Info["cost"][number]["output"], cache: { read: 0 as Model.Info["cost"][number]["cache"]["read"], write: 0 as Model.Info["cost"][number]["cache"]["write"] } }],
  status: "active",
  enabled: true,
  limit: { context: 100_000, output: 8_000 },
})

describe("session auto-free", () => {
  test("detects the sentinel", () => {
    expect(isAutoFree({ providerID: AUTO_FREE_PROVIDER, id: AUTO_FREE_MODEL })).toBe(true)
    expect(isAutoFree({ providerID: "other", id: AUTO_FREE_MODEL })).toBe(false)
    expect(isAutoFree({ providerID: AUTO_FREE_PROVIDER, id: "gpt-5" })).toBe(false)
  })

  test("freeModels keeps only zero-input models", () => {
    const available = [model("free-a", 0), model("paid", 5), model("free-b", 0)]
    expect(freeModels(available).map((m) => String(m.id))).toEqual(["free-a", "free-b"])
  })

  test("freeModels rotates across providers, nvidia free models first", () => {
    const available = [
      model("nvidia/other-free", 0, "nvidia"),
      model("openrouter/auto", 0, "openrouter"),
      model("paid", 1, "openrouter"),
      model("opencode-free", 0),
      model("openrouter/free", 0, "openrouter"),
    ]
    const ids = freeModels(available).map((m) => `${m.providerID}/${m.id}`)
    expect(ids[0]).toBe("nvidia/nvidia/other-free")
    expect(ids.slice(1)).toEqual(["opencode/opencode-free", "openrouter/openrouter/free"])
  })

  test("freeModels includes key-based free tiers and ranks them after keyless providers", () => {
    const available = [
      model("groq-paid", 3, "groq"),
      model("cerebras-paid", 2, "cerebras"),
      model("mistral-paid", 1, "mistral"),
      model("xkiro-paid", 4, "xkiro"),
      model("other-free", 0, "openrouter"),
      model("other-paid", 2, "openrouter"),
    ]
    const ids = freeModels(available).map((m) => `${m.providerID}/${m.id}`)
    expect(ids).toEqual([
      "xkiro/xkiro-paid",
      "groq/groq-paid",
      "cerebras/cerebras-paid",
      "mistral/mistral-paid",
      "openrouter/other-free",
    ])
  })

  test("freeModels skips OpenRouter routing meta-models but keeps openrouter/free", () => {
    const available = [
      model("openrouter/auto", 0, "openrouter"),
      model("openrouter/fusion", 0, "openrouter"),
      model("openrouter/free", 0, "openrouter"),
    ]
    expect(freeModels(available).map((m) => String(m.id))).toEqual(["openrouter/free"])
  })

  test("each Auto Free sentinel maps to its own mode", () => {
    expect(autoFreeMode(AUTO_FREE_MODEL)).toBe("all")
    expect(autoFreeMode(AUTO_FREE_FAST_MODEL)).toBe("fast")
    expect(autoFreeMode(AUTO_FREE_SMART_MODEL)).toBe("smart")
    expect(isAutoFree({ providerID: AUTO_FREE_PROVIDER, id: AUTO_FREE_FAST_MODEL })).toBe(true)
    expect(isAutoFree({ providerID: AUTO_FREE_PROVIDER, id: AUTO_FREE_SMART_MODEL })).toBe(true)
    expect(autoFreeMode("__other__")).toBeUndefined()
  })

  test("fast and smart modes pick different kinds of free models", () => {
    const available = [
      model("deepseek-flash-free", 0),
      model("muse-ember-free", 0),
      model("paid-pro", 5),
      model("plain-free", 0),
    ]
    expect(freeModels(available, "fast").map((m) => String(m.id))).toEqual(["deepseek-flash-free"])
    expect(freeModels(available, "smart").map((m) => String(m.id))).toEqual(["muse-ember-free"])
    expect(freeModels(available, "all").map((m) => String(m.id))).toEqual([
      "deepseek-flash-free",
      "muse-ember-free",
      "plain-free",
    ])
  })

  test("a mode with no matching free models falls back to the full free list", () => {
    const available = [model("deepseek-flash-free", 0)]
    expect(String(resolveAutoFree(available, 0, "smart")?.id)).toBe("deepseek-flash-free")
    expect(nextAutoFreeIndex(available, 0, "smart")).toEqual({ index: 0, exhausted: true })
  })

  test("isFreeModel matches freeModels", () => {
    expect(isFreeModel(model("free", 0))).toBe(true)
    expect(isFreeModel(model("paid", 1))).toBe(false)
  })

  test("isExhaustion catches provider credit and limit errors", () => {
    expect(isExhaustion({ type: "provider.quota" })).toBe(true)
    expect(isExhaustion({ type: "provider.free-limit" })).toBe(true)
    expect(isExhaustion({ type: "provider.rate-limit" })).toBe(true)
    expect(isExhaustion({ type: "provider.auth" })).toBe(false)
  })

  test("resolveAutoFree returns the model at the index or undefined", () => {
    const available = [model("free-a", 0), model("free-b", 0)]
    expect(String(resolveAutoFree(available, 0)?.id)).toBe("free-a")
    expect(String(resolveAutoFree(available, 1)?.id)).toBe("free-b")
    expect(resolveAutoFree(available, 2)).toBeUndefined()
    expect(resolveAutoFree([], 0)).toBeUndefined()
  })

  test("nextAutoFreeIndex advances and flags exhaustion at the last", () => {
    const available = [model("free-a", 0), model("free-b", 0), model("free-c", 0)]
    expect(nextAutoFreeIndex(available, 0)).toEqual({ index: 1, exhausted: false })
    expect(nextAutoFreeIndex(available, 1)).toEqual({ index: 2, exhausted: false })
    expect(nextAutoFreeIndex(available, 2)).toEqual({ index: 2, exhausted: true })
    expect(nextAutoFreeIndex([], 0)).toEqual({ index: 0, exhausted: true })
  })

  test("parseIndex defaults invalid variants to zero", () => {
    expect(parseIndex(undefined)).toBe(0)
    expect(parseIndex("2")).toBe(2)
    expect(parseIndex("0")).toBe(0)
    expect(parseIndex("-1")).toBe(0)
    expect(parseIndex("x")).toBe(0)
  })
})