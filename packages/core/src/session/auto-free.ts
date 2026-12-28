export * as SessionAutoFree from "./auto-free.js"

import type { Model } from "@opencode/schema/model"

export const AUTO_FREE_PROVIDER = "opencode"
export const FREE_MODEL_PROVIDER = "freemodel"
export const AUTO_FREE_MODEL = "__auto_free__"
export const AUTO_FREE_FAST_MODEL = "__auto_free_fast__"
export const AUTO_FREE_SMART_MODEL = "__auto_free_smart__"
export const AUTO_FREE_EFFICIENT_MODEL = "__auto_free_efficient__"
export const AUTO_FREE_REASONING_MODEL = "__auto_free_reasoning__"

export type AutoFreeMode = "all" | "fast" | "smart" | "efficient" | "reasoning"

const MODES = new Map<string, AutoFreeMode>([
  [AUTO_FREE_MODEL, "all"],
  [AUTO_FREE_FAST_MODEL, "fast"],
  [AUTO_FREE_SMART_MODEL, "smart"],
  [AUTO_FREE_EFFICIENT_MODEL, "efficient"],
  [AUTO_FREE_REASONING_MODEL, "reasoning"],
])

export type AutoFreeRef = { readonly providerID: string; readonly id: string; readonly variant?: string }

/** The rotation mode of an Auto Free sentinel id, or undefined when the id is not a sentinel. */
export const autoFreeMode = (id: string): AutoFreeMode | undefined => MODES.get(id)

export const isAutoFree = (ref: { readonly providerID: string; readonly id: string }) =>
  ref.providerID === AUTO_FREE_PROVIDER && MODES.has(ref.id)

// Errors that mean the current free model cannot be used now: no credits, quota or rate limit.
export const EXHAUSTION_TYPES = new Set([
  "provider.rate-limit",
  "provider.quota",
  "provider.free-limit",
  "provider.chatgpt-limit",
  "provider.chatgpt-workspace-limit",
  "provider.budget-limit",
  "provider.model-budget-limit",
])

export const isExhaustion = (error: { readonly type: string }) => EXHAUSTION_TYPES.has(error.type)

export const parseIndex = (variant: string | undefined): number => {
  if (variant === undefined) return 0
  const parsed = Number(variant)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0
}

// Free-tier API-key providers: connected models are treated as free even when the catalog lists a paid price.
export const FREE_TIER_PROVIDERS = new Set(["xkiro", "groq", "cerebras", "mistral"])

// Nvidia free models go first (they are free and have credits), then OpenCode free models, then FreeModel, then key-based free tiers, then free models from any other connected provider.
const providerRank = (providerID: string) => {
  if (providerID === "nvidia") return 0
  if (providerID === AUTO_FREE_PROVIDER) return 1
  if (providerID === FREE_MODEL_PROVIDER) return 2
  if (providerID === "xkiro") return 3
  if (providerID === "groq") return 4
  if (providerID === "cerebras") return 5
  if (providerID === "mistral") return 6
  return 7
}

// OpenRouter routing pseudo-models carry no price in the catalog, so they look free but can bill.
const isMetaRouter = (model: Model.Info) =>
  model.providerID === "openrouter" && model.id.startsWith("openrouter/") && model.id !== "openrouter/free"

const FAST_MODEL = /flash|mini|small|lightning|nano|lite|air|bolt|instant|fast|turbo|a3b|a4b|e4b|(?:^|[^0-9])(?:1\.7|4|8|26|30|31|35)b/i
const SMART_MODEL = /pro\b|max\b|ultra|super|reason|savant|intellect|ember|opus|sonnet|large|big|550b|120b|235b|70b/i
const EFFICIENT_MODEL = /flash|mini|small|nano|lite|instant|fast|a3b|a4b|e4b|(?:^|[^0-9])(?:1\.7|4|8)b/i
const REASONING_MODEL = /reason|think|thinking|r1\b|o1\b|o3\b|qwq|deepseek.*r1/i

// Fast picks compact free models; Smart picks strong or reasoning free models; All is every free model.
const matchesMode = (model: Model.Info, mode: AutoFreeMode) => {
  if (mode === "all") return true
  const text = `${model.id} ${model.name}`
  if (mode === "fast") return FAST_MODEL.test(text)
  if (mode === "smart") return SMART_MODEL.test(text)
  if (mode === "efficient") return EFFICIENT_MODEL.test(text)
  return REASONING_MODEL.test(text)
}

export const isFreeModel = (model: Model.Info) =>
  !isMetaRouter(model) &&
  (model.providerID === FREE_MODEL_PROVIDER ||
    FREE_TIER_PROVIDERS.has(model.providerID) ||
    (model.cost.length > 0 && model.cost.every((c) => c.input === 0)))

export const freeModels = (
  available: ReadonlyArray<Model.Info>,
  mode: AutoFreeMode = "all",
): ReadonlyArray<Model.Info> =>
  available
    .filter(isFreeModel)
    .filter((model) => matchesMode(model, mode))
    .sort((a, b) => providerRank(a.providerID) - providerRank(b.providerID))

// A mode with no matching free models falls back to the full free list, so Auto Free never runs out early.
const listFor = (available: ReadonlyArray<Model.Info>, mode: AutoFreeMode) => {
  if (mode === "all") return freeModels(available)
  const list = freeModels(available, mode)
  return list.length > 0 ? list : freeModels(available)
}

export const resolveAutoFree = (
  available: ReadonlyArray<Model.Info>,
  index: number,
  mode: AutoFreeMode = "all",
): Model.Info | undefined => listFor(available, mode)[index]

export const nextAutoFreeIndex = (
  available: ReadonlyArray<Model.Info>,
  current: number,
  mode: AutoFreeMode = "all",
): { readonly index: number; readonly exhausted: boolean } => {
  const total = listFor(available, mode).length
  if (total === 0) return { index: 0, exhausted: true }
  if (current >= total - 1) return { index: total - 1, exhausted: true }
  return { index: current + 1, exhausted: false }
}

/** Index of `current` in the free list, or 0 when it is not a free model. */
export const autoFreeIndex = (
  available: ReadonlyArray<Model.Info>,
  current: Model.Info,
  mode: AutoFreeMode = "all",
): number => {
  const list = listFor(available, mode)
  const index = list.findIndex((m) => m.providerID === current.providerID && m.id === current.id)
  return index === -1 ? 0 : index
}
