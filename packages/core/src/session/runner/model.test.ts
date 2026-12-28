import { Effect, Layer } from "effect"
import { describe, expect, test } from "bun:test"
import { Model } from "@opencode/schema/model"
import { Provider } from "@opencode/schema/provider"
import { SessionSchema } from "../schema.js"
import { ModelResolver } from "../../model-resolver.js"
import { Agent } from "../../agent.js"
import { PluginHooks } from "../../plugin/hooks.js"
import { SessionStore } from "../store.js"
import { SessionRunnerModel, layer } from "./model.js"
import { AUTO_FREE_FAST_MODEL, AUTO_FREE_MODEL, AUTO_FREE_PROVIDER, AUTO_FREE_SMART_MODEL } from "../auto-free.js"

const free = (id: string, input: number): Model.Info => ({
  id: id as Model.ID,
  modelID: id as Model.ID,
  providerID: Provider.ID.make(AUTO_FREE_PROVIDER),
  name: id,
  capabilities: {} as Model.Info["capabilities"],
  variants: [],
  time: { released: 0 },
  cost: [{ input: input as Model.Info["cost"][number]["input"], output: input as Model.Info["cost"][number]["output"], cache: { read: 0 as Model.Info["cost"][number]["cache"]["read"], write: 0 as Model.Info["cost"][number]["cache"]["write"] } }],
  status: "active",
  enabled: true,
  limit: { context: 100_000, output: 8_000 },
})

const catalog = [free("free-a", 0), free("free-b", 0), free("paid", 5)]

// The sentinel path never calls these services; dying stubs are safe and the real `select` is what's tested.
const dying = <T>(name: string) => (() => Effect.die(new Error(`${name} not used`))) as unknown as T
const stubServices = Layer.mergeAll(
  Layer.succeed(ModelResolver.Service, {
    resolve: dying<ModelResolver.Interface["resolve"]>("resolve"),
    fallback: dying<ModelResolver.Interface["fallback"]>("fallback"),
    resolveModel: dying<ModelResolver.Interface["resolveModel"]>("resolveModel"),
    resolveImage: dying<ModelResolver.Interface["resolveImage"]>("resolveImage"),
    resolveVideo: dying<ModelResolver.Interface["resolveVideo"]>("resolveVideo"),
    resolveDecision: dying<ModelResolver.Interface["resolveDecision"]>("resolveDecision"),
  } as unknown as ModelResolver.Interface),
  Layer.succeed(Agent.Service, {
    select: dying<Agent.Interface["select"]>("select"),
  } as unknown as Agent.Interface),
  Layer.succeed(PluginHooks.Service, {
    trigger: dying<PluginHooks.Interface["trigger"]>("trigger"),
  } as unknown as PluginHooks.Interface),
  Layer.succeed(SessionStore.Service, {
    get: dying<SessionStore.Interface["get"]>("get"),
    lastModel: dying<SessionStore.Interface["lastModel"]>("lastModel"),
  } as unknown as SessionStore.Interface),
)

const environment = Layer.provide(layer, stubServices)

const runSelect = (session: SessionSchema.Info, available: ReadonlyArray<Model.Info> = catalog) =>
  Effect.runPromise(
    Effect.gen(function* () {
      const svc = yield* SessionRunnerModel.Service
      return yield* svc.select(session, () => Effect.succeed(available))
    }).pipe(Effect.provide(environment)),
  )

const sentinel = {
  id: AUTO_FREE_MODEL,
  providerID: AUTO_FREE_PROVIDER,
  variant: "0",
} as unknown as SessionSchema.Info["model"]

const session = { id: "ses_test" as SessionSchema.ID, model: sentinel } as SessionSchema.Info

describe("session runner model auto-free", () => {
  test("resolves the sentinel to the free model at the index", async () => {
    const result = await runSelect(session)
    expect(String(result.info.id)).toBe("free-a")
  })

  test("resolves the sentinel to the next free model when the index advances", async () => {
    const advanced = { ...sentinel, variant: "1" } as SessionSchema.Info["model"]
    const result = await runSelect({ ...session, model: advanced })
    expect(String(result.info.id)).toBe("free-b")
  })

  test("fast and smart sentinels resolve inside their own free model modes", async () => {
    const mixed = [free("muse-ember-free", 0), free("deepseek-flash-free", 0)]
    const fast = await runSelect(
      { ...session, model: { id: AUTO_FREE_FAST_MODEL, providerID: AUTO_FREE_PROVIDER, variant: "0" } as SessionSchema.Info["model"] },
      mixed,
    )
    expect(String(fast.info.id)).toBe("deepseek-flash-free")
    const smart = await runSelect(
      { ...session, model: { id: AUTO_FREE_SMART_MODEL, providerID: AUTO_FREE_PROVIDER, variant: "0" } as SessionSchema.Info["model"] },
      mixed,
    )
    expect(String(smart.info.id)).toBe("muse-ember-free")
  })

  test("fails with the sentinel when no free model exists at the index", async () => {
    const beyond = { ...sentinel, variant: "9" } as SessionSchema.Info["model"]
    const error = await Effect.runPromise(
      Effect.gen(function* () {
        const svc = yield* SessionRunnerModel.Service
        return yield* svc.select({ ...session, model: beyond }, () => Effect.succeed(catalog)).pipe(Effect.flip)
      }).pipe(Effect.provide(environment)),
    )
    expect(error._tag).toBe("SessionRunnerModel.ModelUnavailableError")
  })
})