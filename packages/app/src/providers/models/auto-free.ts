// The Auto Free sentinels are not catalog models: the server resolves each one to a free model of its mode and
// rotates to the next one when the current free model has no credits or hits its limit. The client stores them as
// `opencode/__auto_free__`, `opencode/__auto_free_fast__` and `opencode/__auto_free_smart__` and shows them as
// synthetic catalog models.
export const AUTO_FREE_PROVIDER = "opencode"

export const AUTO_FREE_MODEL = "__auto_free__"

export const AUTO_FREE_FAST_MODEL = "__auto_free_fast__"

export const AUTO_FREE_SMART_MODEL = "__auto_free_smart__"

export const AUTO_FREE_EFFICIENT_MODEL = "__auto_free_efficient__"

export const AUTO_FREE_REASONING_MODEL = "__auto_free_reasoning__"

export const AUTO_FREE_MODES = [
  {
    id: AUTO_FREE_MODEL,
    name: "Auto Free",
    label: "dialog.model.autoFree",
    subtitle: "dialog.model.autoFree.subtitle",
  },
  {
    id: AUTO_FREE_FAST_MODEL,
    name: "Auto Free Fast",
    label: "dialog.model.autoFree.fast",
    subtitle: "dialog.model.autoFree.fast.subtitle",
  },
  {
    id: AUTO_FREE_SMART_MODEL,
    name: "Auto Free Smart",
    label: "dialog.model.autoFree.smart",
    subtitle: "dialog.model.autoFree.smart.subtitle",
  },
  {
    id: AUTO_FREE_EFFICIENT_MODEL,
    name: "Auto Free Efficient",
    label: "dialog.model.autoFree.efficient",
    subtitle: "dialog.model.autoFree.efficient.subtitle",
  },
  {
    id: AUTO_FREE_REASONING_MODEL,
    name: "Auto Free Reasoning",
    label: "dialog.model.autoFree.reasoning",
    subtitle: "dialog.model.autoFree.reasoning.subtitle",
  },
] as const

export const autoFreeModeOf = (id: string) => AUTO_FREE_MODES.find((mode) => mode.id === id)

export const autoFreeItem = (id: string = AUTO_FREE_MODEL) => {
  const mode = autoFreeModeOf(id) ?? AUTO_FREE_MODES[0]

  return {
    id: mode.id,
    providerID: AUTO_FREE_PROVIDER,
    api: { id: mode.id, url: "", npm: "" },
    name: mode.name,
    family: "auto",
    capabilities: {
      temperature: true,
      reasoning: true,
      attachment: true,
      toolcall: true,
      input: { text: true, audio: false, image: true, video: false, pdf: true },
      output: { text: true, audio: false, image: false, video: false, pdf: false },
      interleaved: false,
    },
    cost: { input: 0, output: 0, cache: { read: 0, write: 0 } },
    limit: { context: 200_000, output: 32_000 },
    status: "active" as const,
    options: {},
    headers: {},
    release_date: "2026-01-01T00:00:00.000Z",
    variants: {},
    provider: { id: AUTO_FREE_PROVIDER, name: "CraftCode", source: "config" as const, env: [], options: {}, models: {} },
    latest: false,
  }
}

export const isAutoFreeRef = (model: { providerID: string; modelID: string }) =>
  model.providerID === AUTO_FREE_PROVIDER && autoFreeModeOf(model.modelID) !== undefined

export const isAutoFreeItem = (item: { id: string; provider: { id: string } }) =>
  item.provider.id === AUTO_FREE_PROVIDER && autoFreeModeOf(item.id) !== undefined
