import { Badge } from "@opencode/ui/badge"
import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { ErrorBoundary, For, Show, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { DialogConnectProvider, useProviderConnectController } from "@/providers/connect/dialog"
import { ProviderModelIcon } from "@/providers/models/provider-group"
import { useProviderAccountActions } from "@/settings/providers/account-actions"
import "@/settings/settings.css"

const groups = [
  {
    id: "dev",
    title: "settings.integrations.section.dev",
    items: [
      {
        id: "github-copilot",
        name: "settings.integrations.github.name",
        description: "settings.integrations.github.description",
      },
      {
        id: "gitlab",
        name: "settings.integrations.gitlab.name",
        description: "settings.integrations.gitlab.description",
      },
    ],
  },
  {
    id: "ai",
    title: "settings.integrations.section.ai",
    items: [
      {
        id: "google",
        name: "settings.integrations.google.name",
        description: "settings.integrations.google.description",
      },
      {
        id: "openai",
        name: "settings.integrations.openai.name",
        description: "settings.integrations.openai.description",
      },
      {
        id: "anthropic",
        name: "settings.integrations.anthropic.name",
        description: "settings.integrations.anthropic.description",
      },
      {
        id: "openrouter",
        name: "settings.integrations.openrouter.name",
        description: "settings.integrations.openrouter.description",
      },
      {
        id: "xai",
        name: "settings.integrations.xai.name",
        description: "settings.integrations.xai.description",
      },
      {
        id: "mistral",
        name: "settings.integrations.mistral.name",
        description: "settings.integrations.mistral.description",
      },
    ],
  },
] as const

export const SettingsIntegrations: Component = () => {
  const dialog = useDialog()
  const language = useLanguage()
  const integrations = useIntegrations(() => undefined)
  const providers = useProviders(() => undefined)
  const providerConnect = useProviderConnectController()
  const accountActions = useProviderAccountActions(() => undefined)

  const connected = (id: string) =>
    providers.connected().some((item) => item.id === id) ||
    integrations
      .list()
      .some(
        (item) =>
          item.id === id &&
          item.connections.some((connection) => connection.type === "credential" || connection.type === "env"),
      )

  const connect = (id: string) => {
    providerConnect.select(id)
    void dialog.show(
      () => (
        <ErrorBoundary
          fallback={(error) => (
            <div class="settings-integration-error" role="alert">
              <strong>No se pudo abrir la conexión.</strong>
              <span>{error instanceof Error ? error.message : String(error)}</span>
            </div>
          )}
        >
          <DialogConnectProvider
            defaultLocation
            controller={providerConnect}
            onConnected={() => void accountActions.refresh().catch(() => undefined)}
          />
        </ErrorBoundary>
      ),
      () => void accountActions.refresh().catch(() => undefined),
    )
  }

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("settings.integrations.title")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">{language.t("settings.integrations.description")}</span>
          </div>
        </div>
      </div>

      <div class="settings-tab-body settings-tab-body--sectioned settings-integrations">
        <For each={groups}>
          {(group) => (
            <div class="settings-section">
              <h3 class="settings-section-title">{language.t(group.title)}</h3>
              <div class="settings-integrations-grid">
                <For each={group.items}>
                  {(item) => {
                    const isConnected = () => connected(item.id)
                    const label = () => language.t(item.name)

                    return (
                      <div class="settings-integration-card" data-connected={isConnected() ? "true" : undefined}>
                        <div class="settings-provider-lead">
                          <ProviderModelIcon provider={{ id: item.id, name: label() }} class="settings-provider-icon shrink-0" />

                          <div class="settings-provider-copy">
                            <div class="settings-provider-main">
                              <span class="settings-provider-name">{label()}</span>
                              <Show when={isConnected()}>
                                <Badge>{language.t("settings.integrations.connected")}</Badge>
                              </Show>
                            </div>
                            <p class="settings-provider-description">{language.t(item.description)}</p>
                          </div>
                        </div>

                        <Button
                          size="normal"
                          variant={isConnected() ? "ghost-muted" : "neutral"}
                          icon={isConnected() ? undefined : "plus"}
                          onClick={() => connect(item.id)}
                        >
                          {language.t(isConnected() ? "settings.integrations.manage" : "common.connect")}
                        </Button>
                      </div>
                    )
                  }}
                </For>
              </div>
            </div>
          )}
        </For>
      </div>
    </>
  )
}
