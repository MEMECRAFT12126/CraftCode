import { define } from "@opencode/plugin/effect/plugin"
import type { IntegrationOAuthMethodRegistration } from "@opencode/plugin/effect/integration"
import { isRecord } from "@opencode/util/record"
import { Clock, Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { App } from "../../app.js"
import { Credential } from "../../credential.js"
import { Integration } from "../../integration.js"
import { Model } from "../../model.js"
import { Provider } from "../../provider.js"
import type { PluginInternal } from "../internal.js"

const providerID = Provider.ID.make("freebuff")
const integrationID = Integration.ID.make("freebuff")
const methodID = Integration.MethodID.make("browser")
const baseURL = "https://codebuff.com/api/v1"
const accountURL = "https://freebuff.com"
const modelPackage = "@opencode/ai/providers/openai-compatible"
// Only a fallback: Freebuff sends the code lifetime, and a client never derives it from its own clock.
const codeLifetime = 60 * 60 * 1000

// Freebuff's documented model catalog for account and Developer API credentials.
const models = [
  { id: "deepseek/deepseek-v4-flash-fast", name: "DeepSeek V4.1 Flash Fast", context: 1_000_000 },
  { id: "deepseek/deepseek-v4-flash", name: "DeepSeek V4.1 Flash", context: 1_000_000 },
  { id: "upstage/solar-pro4", name: "Solar Pro 4", context: 500_000 },
  { id: "upstage/solar-mini4", name: "Solar Mini 4.5", context: 500_000 },
  { id: "openai/gpt-6-luna", name: "GPT-6 Luna", context: 1_000_000, image: true },
  { id: "meta/muse-spark-1.3-contributor", name: "Muse Spark 1.3", context: 1_000_000 },
  { id: "openai/gpt-6.1-terra", name: "GPT-6.1 Terra", context: 1_050_000, image: true },
] as const

const decodeBody = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Record(Schema.String, Schema.Unknown)),
)

const LoginCode = Schema.Struct({
  loginUrl: Schema.String,
  fingerprintHash: Schema.String,
  // The live API returns the epoch-milliseconds value as a JSON number; accept either form and quote it for the status poll.
  expiresAt: Schema.Union([Schema.String, Schema.Number]),
  expiresInMs: Schema.optional(Schema.Number),
})
const LoginStatus = Schema.Struct({
  user: Schema.optional(
    Schema.Struct({
      id: Schema.optional(Schema.String),
      email: Schema.String,
      name: Schema.optional(Schema.NullOr(Schema.String)),
      authToken: Schema.String,
      fingerprintId: Schema.optional(Schema.String),
      fingerprintHash: Schema.optional(Schema.String),
    }),
  ),
})

function oauth(http: HttpClient.HttpClient, app: App.Info): IntegrationOAuthMethodRegistration {
  const client = HttpClient.mapRequest(http, HttpClientRequest.setHeader("User-Agent", App.useragent(app)))

  return {
    integrationID,
    method: { id: methodID, type: "oauth", label: "Sign in with Freebuff" },
    authorize: () =>
      Effect.gen(function* () {
        const fingerprintId = crypto.randomUUID()
        const created = yield* Clock.currentTimeMillis
        const code = yield* client
          .execute(
            HttpClientRequest.post(`${accountURL}/api/auth/cli/code`).pipe(
              HttpClientRequest.bodyJsonUnsafe({ fingerprintId }),
            ),
          )
          .pipe(
            Effect.flatMap(HttpClientResponse.filterStatusOk),
            Effect.flatMap(HttpClientResponse.schemaBodyJson(LoginCode)),
          )
        const lifetime = code.expiresInMs ?? codeLifetime
        const verification = new URL(code.loginUrl)
        if (verification.protocol !== "https:" && verification.protocol !== "http:")
          return yield* Effect.fail(new Error("Freebuff returned an invalid sign-in URL"))

        // Transient failures (network, 5xx) during sign-in polling are retried with bounded backoff so a blip
        // doesn't abort an otherwise valid sign-in. 401 and empty 2xx mean the browser has not finished and are
        // retried on a fixed cadence. The overall attempt count is bounded by the code lifetime.
        const MAX_ATTEMPTS = 30
        const backoff = (attempt: number) => Math.min(30_000, 2_000 * 2 ** attempt)

        const poll = (): Effect.Effect<Credential.OAuth, unknown> =>
          Effect.gen(function* () {
            for (let attempt = 0; ; attempt++) {
              if ((yield* Clock.currentTimeMillis) - created >= lifetime)
                return yield* Effect.fail(new Error("Freebuff authorization expired"))

              // `execute` returns a response for any HTTP status and only fails on transport errors.
              const outcome = yield* client.execute(getStatus).pipe(
                Effect.match({
                  onFailure: (error) => ({ _tag: "transport" as const, error }),
                  onSuccess: (response) => ({ _tag: "response" as const, response }),
                }),
              )

              if (outcome._tag === "transport") {
                // Transport/network failure: transient, retry with backoff while attempts remain.
                if (attempt < MAX_ATTEMPTS) {
                  yield* Effect.sleep(backoff(attempt))
                  continue
                }
                return yield* Effect.fail(new Error("Freebuff authorization could not be checked"))
              }

              const response = outcome.response
              if (response.status === 401) {
                // Authorization pending: the browser has not finished.
                yield* Effect.sleep("2 seconds")
                continue
              }
              if (response.status >= 200 && response.status < 300) {
                const body = yield* HttpClientResponse.schemaBodyJson(LoginStatus)(response).pipe(
                  Effect.match({
                    onFailure: () => undefined,
                    onSuccess: (value) => value,
                  }),
                )
                const user = body?.user
                if (!user) {
                  yield* Effect.sleep("2 seconds")
                  continue
                }
                return Credential.OAuth.make({
                  type: "oauth",
                  methodID,
                  access: user.authToken,
                  refresh: user.authToken,
                  expires: 0,
                  metadata: {
                    email: user.email,
                    name: user.name ?? undefined,
                    id: user.id,
                    fingerprintId,
                    fingerprintHash: code.fingerprintHash,
                  },
                })
              }
              if (response.status >= 500 && attempt < MAX_ATTEMPTS) {
                yield* Effect.sleep(backoff(attempt))
                continue
              }
              // A definitive 4xx (other than 401) or exhausted retries: fail the sign-in.
              return yield* Effect.fail(new Error("Freebuff authorization could not be checked"))
            }
          })

        const getStatus = HttpClientRequest.get(
          `${accountURL}/api/auth/cli/status?${new URLSearchParams({
            fingerprintId,
            fingerprintHash: code.fingerprintHash,
            expiresAt: String(code.expiresAt),
          }).toString()}`,
        )

        return {
          mode: "auto" as const,
          url: verification.href,
          instructions: "Complete the sign-in in your browser. CraftCode will continue automatically.",
          expiresAt: created + lifetime,
          callback: poll(),
        }
      }),
    label: (credential) => (typeof credential.metadata?.email === "string" ? credential.metadata.email : undefined),
  }
}

export const FreebuffPlugin = define({
  id: "opencode.provider.freebuff",
  effect: Effect.fn(function* (ctx) {
    const http = yield* HttpClient.HttpClient
    yield* ctx.integration.transform((editor) => {
      editor.update(integrationID, (integration) => {
        integration.name = "Freebuff"
      })
      editor.method.update(oauth(http, ctx.app))
    })

    yield* ctx.provider.transform((editor) => {
      editor.add({
        info: {
          ...Provider.Info.empty(providerID),
          name: "Freebuff",
          integrationID,
          package: modelPackage,
          settings: { baseURL },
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
              input: "image" in item ? ["text", "image"] : ["text"],
              output: ["text"],
            },
            limit: { context: item.context, output: 32_000 },
          })
        }),
      })
    })

    yield* ctx.session.hook(
      "http.request",
      (event) =>
        Effect.gen(function* () {
          if (new URL(event.request.url).pathname !== "/api/v1/chat/completions") return
          const body = Option.getOrUndefined(
            decodeBody(yield* Effect.promise(() => event.request.clone().text())),
          )
          if (!body) return
          const current = isRecord(body.codebuff_metadata) ? body.codebuff_metadata : {}
          event.request = new Request(event.request, {
            body: JSON.stringify({
              ...body,
              codebuff_metadata: {
                ...current,
                run_id: typeof current.run_id === "string" ? current.run_id : crypto.randomUUID(),
                client_id: event.sessionID,
                // A third-party app never routes through Freebuff's official-client-only free mode.
                cost_mode: "normal",
              },
            }),
          })
        }),
      { providerID },
    )
  }),
} satisfies PluginInternal.InternalPlugin)
