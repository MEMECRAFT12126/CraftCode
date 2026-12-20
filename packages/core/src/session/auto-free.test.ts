import { describe, expect, test } from "bun:test"
import type { Model } from "@opencode/schema/model"
import {
  AUTO_FREE_MODEL,
  AUTO_FREE_PROVIDER,
  freeModels,
  isAutoFree,
  isFreeModel,
  nextAutoFreeIndex,
  parseIndex,
  resolveAutoFree,
} from "./auto-free.js"

const model = (id: string, input: number): Model.Info => ({
  id: id as Model.ID,
  modelID: id as Model.ID,
  providerID: AUTO_FREE_PROVIDER as Model.Info["providerID"],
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

  test("freeModels keeps only zero-input opencode models", () => {
    const available = [model("free-a", 0), model("paid", 5), model("free-b", 0)]
    expect(freeModels(available).map((m) => String(m.id))).toEqual(["free-a", "free-b"])
  })

  test("isFreeModel matches freeModels", () => {
    expect(isFreeModel(model("free", 0))).toBe(true)
    expect(isFreeModel(model("paid", 1))).toBe(false)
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