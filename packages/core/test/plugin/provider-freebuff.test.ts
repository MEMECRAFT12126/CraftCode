import { Agent } from "@opencode/core/agent"
import { Credential } from "@opencode/core/credential"
import { Integration } from "@opencode/core/integration"
import { Model } from "@opencode/core/model"
import { Plugin } from "@opencode/core/plugin"
import { PluginHooks } from "@opencode/core/plugin/hooks"
import { PluginHost } from "@opencode/core/plugin/host"
import { ProviderPlugins } from "@opencode/core/plugin/provider"
import { FreebuffPlugin } from "@opencode/core/plugin/provider/freebuff"
import { Provider } from "@opencode/core/provider"
import { Session } from "@opencode/schema/session"
import { describe, expect, test } from "bun:test"
import { Effect, Schedule } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)
const integrationID = Integration.ID.make("freebuff")
const providerID = Provider.ID.make("freebuff")
const methodID = Integration.MethodID.make("browser")

const addPlugin = Effect.fn(function* () {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* FreebuffPlugin.effect(host)
})

describe("FreebuffPlugin", () => {
  test("is registered as a distinct provider", () => {
    expect(ProviderPlugins).toContain(FreebuffPlugin)
  })

  it.effect("offers account sign-in through the browser", () =>
    Effect.gen(function* () {
      const integrations = yield* Integration.Service
      const providers = yield* Provider.Service
      yield* addPlugin()

      expect((yield* integrations.get(integrationID))?.methods).toEqual([
        { id: methodID, type: "oauth", label: "Sign in with Freebuff" },
      ])
      expect(yield* providers.get(providerID)).toMatchObject({
        id: providerID,
        integrationID,
        name: "Freebuff",
        package: "@opencode/ai/providers/openai-compatible",
        settings: { baseURL: "https://codebuff.com/api/v1" },
      })
    }),
  )

  it.live("signs in with the official account flow and stores the account credential", () =>
    Effect.gen(function* () {
      const requests: HttpClientRequest.HttpClientRequest[] = []
      const replies = [
        Response.json({ loginUrl: "https://freebuff.com/login?auth_code=test", fingerprintHash: "hash", expiresAt: 1796787776910 }),
        Response.json({ error: "authorization_pending" }, { status: 401 }),
        Response.json({
          user: {
            id: "user-1",
            email: "dev@example.com",
            name: "Dev",
            authToken: "freebuff-account-token",
          },
        }),
      ]
      const http = HttpClient.make((request) =>
        Effect.sync(() => {
          requests.push(request)
          const response = replies.shift()
          if (!response) throw new Error(`Unexpected request: ${request.url}`)
          return HttpClientResponse.fromWeb(request, response)
        }),
      )
      const integrations = yield* Integration.Service
      yield* addPlugin().pipe(Effect.provideService(HttpClient.HttpClient, http))

      const attempt = yield* integrations.oauth.connect({ integrationID, methodID })
      expect(attempt.url).toBe("https://freebuff.com/login?auth_code=test")
      expect(requests[0]).toMatchObject({ method: "POST", url: "https://freebuff.com/api/auth/cli/code" })
      expect(requests[1]?.method).toBe("GET")
      expect(new URL(requests[1]!.url).pathname).toBe("/api/auth/cli/status")
      expect(new URL(requests[1]!.url).searchParams.get("expiresAt")).toBe("1796787776910")

      const status = yield* integrations.oauth.status({ integrationID, attemptID: attempt.attemptID }).pipe(
        Effect.repeat({
          until: (value) => value.status !== "pending",
          schedule: Schedule.spaced("10 millis"),
          times: 500,
        }),
        Effect.timeout("5 seconds"),
      )
      expect(status.status).toBe("complete")
      const active = yield* integrations.connection.active(integrationID)
      expect(active).toMatchObject({ type: "credential", label: "dev@example.com" })
      if (active?.type !== "credential") throw new Error("Expected the account connection")

      const credentials = yield* Credential.Service
      const saved = yield* credentials.get(Credential.ID.make(active.id))
      expect(saved?.value).toMatchObject({
        type: "oauth",
        access: "freebuff-account-token",
        metadata: { email: "dev@example.com" },
      })
      expect(requests).toHaveLength(3)
    }),
  )

  it.live("retries transient 5xx during sign-in instead of failing", () =>
    Effect.gen(function* () {
      const requests: HttpClientRequest.HttpClientRequest[] = []
      const replies = [
        Response.json({ loginUrl: "https://freebuff.com/login?auth_code=test", fingerprintHash: "hash", expiresAt: 1796787776910 }),
        Response.json({ error: "internal" }, { status: 500 }),
        Response.json({
          user: { id: "user-1", email: "dev@example.com", name: "Dev", authToken: "freebuff-account-token" },
        }),
      ]
      const http = HttpClient.make((request) =>
        Effect.sync(() => {
          requests.push(request)
          const response = replies.shift()
          if (!response) throw new Error(`Unexpected request: ${request.url}`)
          return HttpClientResponse.fromWeb(request, response)
        }),
      )
      const integrations = yield* Integration.Service
      yield* addPlugin().pipe(Effect.provideService(HttpClient.HttpClient, http))

      const attempt = yield* integrations.oauth.connect({ integrationID, methodID })
      const status = yield* integrations.oauth.status({ integrationID, attemptID: attempt.attemptID }).pipe(
        Effect.repeat({
          until: (value) => value.status !== "pending",
          schedule: Schedule.spaced("10 millis"),
          times: 500,
        }),
        Effect.timeout("15 seconds"),
      )

      expect(status.status).toBe("complete")
      // POST code, then two status polls: the 500 was retried rather than aborting sign-in.
      expect(requests).toHaveLength(3)
      expect(requests[1]?.method).toBe("GET")
      expect(requests[2]?.method).toBe("GET")
    }),
  )

  it.live("stops waiting after the sign-in code lifetime", () =>
    Effect.gen(function* () {
      const requests: HttpClientRequest.HttpClientRequest[] = []
      const replies = [
        Response.json({
          loginUrl: "https://freebuff.com/login?auth_code=test",
          fingerprintHash: "hash",
          expiresAt: "2030-01-01",
          expiresInMs: 0,
        }),
      ]
      const http = HttpClient.make((request) =>
        Effect.sync(() => {
          requests.push(request)
          const response = replies.shift()
          if (!response) throw new Error(`Unexpected request: ${request.url}`)
          return HttpClientResponse.fromWeb(request, response)
        }),
      )
      const integrations = yield* Integration.Service
      yield* addPlugin().pipe(Effect.provideService(HttpClient.HttpClient, http))

      const attempt = yield* integrations.oauth.connect({ integrationID, methodID })
      const status = yield* integrations.oauth.status({ integrationID, attemptID: attempt.attemptID }).pipe(
        Effect.repeat({
          until: (value) => value.status === "failed",
          schedule: Schedule.spaced("10 millis"),
          times: 500,
        }),
        Effect.timeout("5 seconds"),
      )

      expect(status.status).toBe("failed")
      expect(requests).toHaveLength(1)
    }),
  )

  it.effect("uses Developer API credits and preserves the OpenAI request payload", () =>
    Effect.gen(function* () {
      yield* addPlugin()
      const hooks = yield* PluginHooks.Service
      const sessionID = Session.ID.make("ses_freebuff")
      const event = yield* hooks.trigger("session", "http.request", {
        sessionID,
        agent: Agent.ID.make("build"),
        model: Model.Ref.make({ providerID, id: Model.ID.make("deepseek/deepseek-v4-flash") }),
        kind: "primary",
        request: new Request("https://codebuff.com/api/v1/chat/completions", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ model: "deepseek/deepseek-v4-flash", messages: [{ role: "user", content: "Hello" }] }),
        }),
      })
      const body = JSON.parse(yield* Effect.promise(() => event.request.text()))

      expect(event.request.url).toBe("https://codebuff.com/api/v1/chat/completions")
      expect(body).toMatchObject({
        model: "deepseek/deepseek-v4-flash",
        messages: [{ role: "user", content: "Hello" }],
        codebuff_metadata: { client_id: sessionID, cost_mode: "normal" },
      })
      expect(body.codebuff_metadata.run_id).toEqual(expect.any(String))
      expect(body.codebuff_metadata.run_id.length).toBeGreaterThan(0)
    }),
  )

  it.effect("leaves other provider requests untouched", () =>
    Effect.gen(function* () {
      yield* addPlugin()
      const hooks = yield* PluginHooks.Service
      const request = new Request("https://codebuff.com/api/v1/me?fields=id,email")
      const event = yield* hooks.trigger("session", "http.request", {
        sessionID: Session.ID.make("ses_freebuff"),
        agent: Agent.ID.make("build"),
        model: Model.Ref.make({ providerID, id: Model.ID.make("deepseek/deepseek-v4-flash") }),
        kind: "primary",
        request,
      })

      expect(event.request).toBe(request)
    }),
  )
})
