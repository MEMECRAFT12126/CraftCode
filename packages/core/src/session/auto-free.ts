export * as SessionAutoFree from "./auto-free.js"

import type { Model } from "@opencode/schema/model"

export const AUTO_FREE_PROVIDER = "opencode"
export const FREE_MODEL_PROVIDER = "freemodel"
export const AUTO_FREE_MODEL = "__auto_free__"

export type AutoFreeRef = { readonly providerID: string; readonly id: string; readonly variant?: string }

export const isAutoFree = (ref: { readonly providerID: string; readonly id: string }) =>
  ref.providerID === AUTO_FREE_PROVIDER && ref.id === AUTO_FREE_MODEL

export const parseIndex = (variant: string | undefined): number => {
  if (variant === undefined) return 0
  const parsed = Number(variant)
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0
}

export const isFreeModel = (model: Model.Info) =>
  (model.providerID === AUTO_FREE_PROVIDER || model.providerID === FREE_MODEL_PROVIDER) &&
  model.cost.every((c) => c.input === 0)

export const freeModels = (available: ReadonlyArray<Model.Info>): ReadonlyArray<Model.Info> =>
  available.filter(isFreeModel)

export const resolveAutoFree = (
  available: ReadonlyArray<Model.Info>,
  index: number,
): Model.Info | undefined => freeModels(available)[index]

export const nextAutoFreeIndex = (
  available: ReadonlyArray<Model.Info>,
  current: number,
): { readonly index: number; readonly exhausted: boolean } => {
  const total = freeModels(available).length
  if (total === 0) return { index: 0, exhausted: true }
  if (current >= total - 1) return { index: total - 1, exhausted: true }
  return { index: current + 1, exhausted: false }
}

/** Index of `current` in the free list, or 0 when it is not a free model. */
export const autoFreeIndex = (available: ReadonlyArray<Model.Info>, current: Model.Info): number => {
  const list = freeModels(available)
  const index = list.findIndex((m) => m.providerID === current.providerID && m.id === current.id)
  return index === -1 ? 0 : index
}