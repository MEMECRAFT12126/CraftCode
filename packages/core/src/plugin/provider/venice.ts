import { Effect } from "effect"
import type { IntegrationOAuthMethodRegistration } from "@opencode/plugin/effect/integration"
import { define } from "@opencode/plugin/effect/plugin"
import { Integration } from "../../integration.js"
import { Model } from "../../model.js"
import { Provider } from "../../provider.js"
import type { PluginInternal } from "../internal.js"

const methodID = Integration.MethodID.make("device")

function oauth(): IntegrationOAuthMethodRegistration {
  return {
    integrationID: Integration.ID.make("venice"),
    method: {
      id: methodID,
      type: "oauth",
      label: "Venice account",
      form: [
        {
          key: "server",
          type: "string",
          format: "uri",
          hidden: true,
          default: "https://api.venice.ai",
        },
      ],
    },
    authorize: () =>
      Effect.gen(function* () {
        return {
          mode: "auto" as const,
          url: "https://api.venice.ai/auth/device",
          instructions: "Open https://api.venice.ai/auth/device and enter your code",
          callback: Effect.fail(new Error("Venice device flow not yet implemented")),
        }
      }),
    refresh: () =>
      Effect.gen(function* () {
        return yield* Effect.fail(new Error("Venice session expired"))
      }),
    label: () => undefined,
  }
}

const freeModels = [
  { id: "venice-free-1", name: "Venice Free 1", context: 1_000_000 },
  { id: "venice-free-2", name: "Venice Free 2", context: 1_000_000 },
] as const

export const VenicePlugin = define({
  id: "opencode.provider.venice",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.integration.transform((editor) => {
      editor.update("venice", (integration) => {
        integration.name = "Venice"
      })
      editor.method.update(oauth())
      editor.method.update({
        integrationID: "venice",
        method: { type: "key", label: "API key" },
      })
    })

    yield* ctx.provider.transform((providers) => {
      providers.add({
        info: {
          ...Provider.Info.empty(Provider.ID.make("venice")),
          name: "Venice",
          package: "@opencode/ai/providers/openai-compatible",
          settings: {},
        },
        models: freeModels.map((item) => {
          const id = Model.ID.make(item.id)
          return Model.Info.make({
            ...Model.Info.default(Provider.ID.make("venice"), id),
            modelID: id,
            name: item.name,
            package: "@opencode/ai/providers/openai-compatible",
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
