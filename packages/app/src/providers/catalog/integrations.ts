import { useServerSDK } from "@/runtime/server/client"
import { useData } from "@/runtime/server/current"
import { createEffect, onCleanup, type Accessor } from "solid-js"
import { retryCatalog } from "./retry"

export function useIntegrations(directory: Accessor<string | undefined>) {
  const serverSDK = useServerSDK()
  const data = useData()

  createEffect(() => {
    if (serverSDK.connection.status() !== "connected") return
    const value = directory()
    const ref = value ? { directory: value } : undefined

    const stop = retryCatalog({
      connected: () => serverSDK.connection.status() === "connected",
      load: async () => {
        if (!ref) await data.location.syncInfo()
        const resolved = ref ?? data.location.default()
        await data.location.integration.sync(resolved)

        // A Location can answer before its plugins finish booting. An empty catalog then is a
        // temporary state, not the final list, so keep reading until providers appear.
        if ((data.location.integration.list(resolved) ?? []).length === 0) {
          throw new TypeError("provider catalog is still loading")
        }
      },
    })

    onCleanup(stop)
  })

  const location = () => {
    const value = directory()

    return value ? { directory: value } : undefined
  }

  return {
    ready: () => data.location.integration.list(location()) !== undefined,
    list: () => data.location.integration.list(location()) ?? [],
  }
}
