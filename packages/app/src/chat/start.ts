import { AUTO_FREE_MODEL, AUTO_FREE_PROVIDER } from "@/providers/models/auto-free"
import { ServerConnection, useServers } from "@/runtime/server/registry"
import { useGlobal } from "@/runtime/server/runtime"
import { useLayout } from "@/shell/state/layout"
import { useTabs } from "@/shell/tabs/tabs"

// Opens a brand-new Chat conversation in its own /chat screen with the Auto Free model.
export function useNewChat() {
  const servers = useServers()
  const global = useGlobal()
  const layout = useLayout()
  const tabs = useTabs()

  return () => {
    const conn =
      servers.visible.find((item) => ServerConnection.key(item) === layout.home.selection().server) ??
      servers.visible[0]

    if (!conn) return
    const key = ServerConnection.key(conn)
    const directory = global.serverCtx(key)?.data.location.default().directory

    if (!directory) return
    void tabs.newDraft({ server: key, directory, chat: true }, undefined, {
      providerID: AUTO_FREE_PROVIDER,
      modelID: AUTO_FREE_MODEL,
    })
  }
}
