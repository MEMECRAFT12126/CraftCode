import { define } from "@opencode/plugin/effect/plugin"
import { Effect } from "effect"
import { Integration } from "../../integration.js"
import { Model } from "../../model.js"
import { Provider } from "../../provider.js"
import type { PluginInternal } from "../internal.js"

// FreeModel: modelos gratuitos sin necesidad de API key ni login. Rota al siguiente cuando uno se agota.
const providerID = Provider.ID.make("freemodel")
const integrationID = Integration.ID.make("freemodel")

// Catálogo de modelos gratuitos de Open Code (input price === 0), rotan automáticamente.
const models = [
  { id: "nemotron-3-super-free", name: "Nemotron 3 Super Free", context: 1_000_000 },
  { id: "nemotron-3.5-lightning-free", name: "Nemotron 3.5 Lightning Free", context: 1_000_000 },
  { id: "minimax-m3.1-flash-free", name: "Minimax M3.1 Flash Free", context: 1_000_000 },
  { id: "minimax-m3-free", name: "Minimax M3 Free", context: 1_000_000 },
  { id: "muse-ember-1.1-free", name: "Muse Ember 1.1 Free", context: 1_000_000 },
  { id: "ling-3.0-flash-free", name: "Ling 3.0 Flash Free", context: 1_000_000 },
  { id: "fledge-alpha-free", name: "Fledge Alpha Free", context: 1_000_000 },
  { id: "flint-40b-free", name: "Flint 40B Free", context: 1_000_000 },
  { id: "subq-savant-1.4-free", name: "SubQ Savant 1.4 Free", context: 1_000_000 },
] as const

const modelPackage = "@opencode/ai/providers/openai-compatible"

export const FreeModelPlugin = define({
  id: "opencode.provider.freemodel",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.integration.transform((editor) => {
      editor.update(integrationID, (integration) => {
        integration.name = "FreeModel"
      })
    })

    yield* ctx.provider.transform((editor) => {
      editor.add({
        info: {
          ...Provider.Info.empty(providerID),
          name: "FreeModel",
          integrationID,
          package: modelPackage,
          settings: {},
        },
        models: models.map((item) => {
          const id = Model.ID.make(item.id)
          return Model.Info.make({
            ...Model.Info.default(providerID, id),
            modelID: id,
            name: item.name,
            package: modelPackage,
            capabilities: {
              tools: true,
              input: ["text"],
              output: ["text"],
            },
            limit: { context: item.context, output: 32_000 },
          })
        }),
      })
    })
  }),
} satisfies PluginInternal.InternalPlugin)
