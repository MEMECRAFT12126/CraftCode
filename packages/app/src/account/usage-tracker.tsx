import { createEffect, createMemo, onCleanup, onMount } from "solid-js"
import { ServerConnection } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { account } from "./service"
import { isIncludedModelRef, updateQuotaSnapshot } from "./quota"

const TICK_MS = 5_000

const REPORT_EVERY_MS = 10_000

const REFRESH_MS = 60_000

// Un salto mayor (equipo suspendido, pestaña congelada) no cuenta como trabajo.
const MAX_TICK_SECONDS = 15

/**
 * Cuenta el tiempo de trabajo con los modelos incluidos mientras alguna sesión de cualquier servidor está
 * ejecutándose con el proveedor integrado. Lo informa a /usage y refresca el saldo de la cuenta.
 */
export function UsageTracker() {
  const global = useGlobal()
  const signedIn = () => account.state.status === "signedIn"

  createEffect(() => {
    const usage = account.state.usage
    updateQuotaSnapshot({
      signedIn: signedIn(),
      remainingSeconds: usage ? usage.remainingSeconds : null,
      unlimited: usage?.unlimited === true,
    })
  })

  const tracking = createMemo(() => {
    if (!signedIn()) return false

    for (const conn of global.servers.list()) {
      const ctx = global.serverCtx(ServerConnection.key(conn))

      if (!ctx) continue

      for (const id of ctx.data.session.active()) {
        const model = ctx.data.session.get(id)?.model

        if (model && isIncludedModelRef({ providerID: model.providerID, modelID: model.id })) return true
      }
    }

    return false
  })

  let pendingMs = 0
  let lastTick = Date.now()

  const flush = () => {
    const seconds = Math.floor(pendingMs / 1000)

    if (seconds <= 0) return
    pendingMs -= seconds * 1000
    void account.addUsage(seconds)
  }

  onMount(() => {
    if (signedIn()) void account.refreshUsage()

    const refresh = setInterval(() => {
      if (signedIn()) void account.refreshUsage()
    }, REFRESH_MS)

    const tick = setInterval(() => {
      const now = Date.now()
      const elapsed = Math.min(MAX_TICK_SECONDS, Math.max(0, (now - lastTick) / 1000))
      lastTick = now

      if (!tracking()) {
        flush()

        return
      }

      pendingMs += elapsed * 1000

      if (pendingMs >= REPORT_EVERY_MS) flush()
    }, TICK_MS)

    const flushNow = () => flush()

    window.addEventListener("pagehide", flushNow)
    document.addEventListener("visibilitychange", flushNow)

    onCleanup(() => {
      clearInterval(refresh)
      clearInterval(tick)
      window.removeEventListener("pagehide", flushNow)
      document.removeEventListener("visibilitychange", flushNow)
      flush()
    })
  })

  return null
}
