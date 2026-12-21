import { Context, Effect, Layer, Option } from "effect"
import { FSUtil } from "@opencode/util/fs-util"

const VERSION_FILE = new URL("../../../../VERSION", import.meta.url).pathname

const GITHUB_API = "https://api.github.com/repos/MEMECRAFT12126/CraftCode/releases/latest"

export type UpdateInfo = { readonly current: string; readonly latest: string; readonly url: string }

const parseVersion = (v: string): number[] => v.split(".").map((n) => Number.parseInt(n, 10))

const isNewer = (a: string, b: string): boolean => {
  const [a1, a2, a3] = parseVersion(a)
  const [b1, b2, b3] = parseVersion(b)
  if (a1 !== b1) return a1 > b1
  if (a2 !== b2) return a2 > b2
  return a3 > b3
}

interface Interface {
  readonly checkForUpdate: (currentVersion: string) => Effect.Effect<Option.Option<UpdateInfo>, Error>
  readonly readCurrentVersion: Effect.Effect<string, Error, any>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/update") {}

/**
 * Comprueba si hay una actualización disponible en GitHub.
 * Retorna `Option.none` cuando no hay actualización o no se puede comprobar.
 */
const checkForUpdate = (currentVersion: string): Effect.Effect<Option.Option<UpdateInfo>, Error> =>
  Effect.gen(function* () {
    const response = yield* Effect.tryPromise({
      try: () => fetch(GITHUB_API, { headers: { Accept: "application/vnd.github+json" } }),
      catch: (e) => new Error(`Error al consultar GitHub: ${String(e)}`),
    })

    if (!response.ok) {
      if (response.status === 403 || response.status === 401) return yield* Effect.succeed(Option.none())
      throw new Error(`GitHub API respondió ${response.status}`)
    }

    const json = (yield* Effect.tryPromise({
      try: () => response.json(),
      catch: (e) => new Error(`Error al leer respuesta de GitHub: ${String(e)}`),
    })) as { tag_name?: string; html_url?: string }

    const latest = json.tag_name?.replace(/^v/, "")
    if (!latest || !isNewer(latest, currentVersion)) return yield* Effect.succeed(Option.none())

    return yield* Effect.succeed(
      Option.some({
        current: currentVersion,
        latest,
        url: json.html_url ?? `https://github.com/MEMECRAFT12126/CraftCode/releases/tag/v${latest}`,
      }),
    )
  })

/**
 * Lee la versión actual desde el archivo VERSION del repositorio.
 */
const readCurrentVersion = Effect.gen(function* () {
  const fs = yield* FSUtil.Service
  const content = yield* fs.readFileStringSafe(VERSION_FILE)
  if (content === undefined) throw new Error("Archivo VERSION no encontrado")
  return content.trim()
})

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    return Service.of({
      checkForUpdate,
      readCurrentVersion,
    })
  }),
)
