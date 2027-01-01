import { Option, Schema } from "effect"
import { Badge } from "@opencode/ui/badge"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { displayName } from "@opencode/ui/project-avatar"
import { useDialog } from "@opencode/ui/context/dialog"
import { createEffect, createMemo, createSignal, ErrorBoundary, For, on, Show, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { usePlatform } from "@/runtime/platform/platform"
import { account } from "@/account/service"
import { useIntegrations } from "@/providers/catalog/integrations"
import { useProviders } from "@/providers/catalog/providers"
import { DialogConnectProvider, useProviderConnectController } from "@/providers/connect/dialog"
import { ProviderModelIcon } from "@/providers/models/provider-group"
import { useProviderAccountActions } from "@/settings/providers/account-actions"
import {
  readProjectSecrets,
  removeProjectSecret,
  upsertProjectSecret,
  type ProjectOption,
} from "@/settings/secrets/vault"
import "@/settings/settings.css"
import "./integrations.css"

const GithubRepoSchema = Schema.Struct({
  id: Schema.Number,
  name: Schema.String,
  full_name: Schema.String,
  html_url: Schema.String,
  private: Schema.Boolean,
  description: Schema.NullOr(Schema.String),
  stargazers_count: Schema.Number,
  language: Schema.NullOr(Schema.String),
  updated_at: Schema.String,
})

type GithubRepo = typeof GithubRepoSchema.Type

const decodeGithubRepos = Schema.decodeUnknownOption(Schema.Array(GithubRepoSchema))

const GITHUB_TOKEN_NAME = "GITHUB_TOKEN"

const GITHUB_SVG =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="currentColor"><path d="M12 .5a12 12 0 0 0-3.79 23.39c.6.11.82-.26.82-.58v-2.04c-3.33.72-4.04-1.61-4.04-1.61-.55-1.38-1.33-1.75-1.33-1.75-1.09-.75.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.8 1.3 3.49 1 .11-.78.42-1.3.76-1.6-2.66-.3-5.46-1.33-5.46-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.12-3.17 0 0 1.01-.32 3.3 1.23a11.4 11.4 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.66 1.65.25 2.87.12 3.17.77.84 1.24 1.91 1.24 3.22 0 4.61-2.8 5.62-5.48 5.92.43.37.81 1.1.81 2.22v3.29c0 .32.22.7.83.58A12 12 0 0 0 12 .5z"/></svg>'

const DISCORD_SVG =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="#5865F2"><path d="M20.32 4.37a19.79 19.79 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.37-.44.86-.61 1.25a18.27 18.27 0 0 0-5.48 0c-.16-.39-.4-.88-.62-1.25a.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.88 1.52.07.07 0 0 0-.04.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.11c-.65-.25-1.27-.55-1.87-.89a.08.08 0 0 1-.01-.13l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1 0 .13c-.6.35-1.22.64-1.87.89a.08.08 0 0 0-.04.11c.36.69.78 1.36 1.23 1.99a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.16-1.08-2.16-2.42 0-1.33.96-2.42 2.16-2.42 1.21 0 2.18 1.1 2.16 2.42 0 1.34-.95 2.42-2.16 2.42z"/></svg>'

const GOOGLE_SVG =
  '<svg viewBox="0 0 48 48" width="22" height="22" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.44c-.57 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.9 9.98.08 13.2.08 16.5s.82 6.52 2.48 9.09l7.97-6.09z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.29-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'

const aiItems = [
  { id: "github-copilot", name: "settings.integrations.github.name", description: "settings.integrations.github.description" },
  { id: "gitlab", name: "settings.integrations.gitlab.name", description: "settings.integrations.gitlab.description" },
  { id: "google", name: "settings.integrations.google.name", description: "settings.integrations.google.description" },
  { id: "openai", name: "settings.integrations.openai.name", description: "settings.integrations.openai.description" },
  { id: "anthropic", name: "settings.integrations.anthropic.name", description: "settings.integrations.anthropic.description" },
  { id: "openrouter", name: "settings.integrations.openrouter.name", description: "settings.integrations.openrouter.description" },
  { id: "xai", name: "settings.integrations.xai.name", description: "settings.integrations.xai.description" },
  { id: "mistral", name: "settings.integrations.mistral.name", description: "settings.integrations.mistral.description" },
] as const

export const SettingsIntegrations: Component = () => {
  const dialog = useDialog()
  const language = useLanguage()
  const platform = usePlatform()
  const global = useGlobal()
  const integrations = useIntegrations(() => undefined)
  const providers = useProviders(() => undefined)
  const providerConnect = useProviderConnectController()
  const accountActions = useProviderAccountActions(() => undefined)

  const [selectedProject, setSelectedProject] = createSignal("")
  const [secretNames, setSecretNames] = createSignal<string[]>([])
  const [loadingSecrets, setLoadingSecrets] = createSignal(false)
  const [githubToken, setGithubToken] = createSignal("")
  const [showToken, setShowToken] = createSignal(false)
  const [githubStatus, setGithubStatus] = createSignal<"idle" | "loading" | "saving" | "saved" | "error">("idle")
  const [githubError, setGithubError] = createSignal("")
  const [repos, setRepos] = createSignal<GithubRepo[]>([])
  const [connection, setConnection] = createSignal({ provider: "", busy: false })

  let loadTicket = 0
  let repoTicket = 0

  const projects = createMemo(() => {
    const seen = new Set<string>()
    const list: ProjectOption[] = []

    for (const conn of global.servers.list()) {
      const ctx = global.serverCtx(ServerConnection.key(conn))

      if (!ctx) continue

      for (const project of ctx.projects.list()) {
        if (!project?.worktree || seen.has(project.worktree)) continue
        seen.add(project.worktree)
        list.push({ worktree: project.worktree, name: displayName(project), ctx })
      }
    }

    return list
  })

  const active = () => selectedProject() || projects()[0]?.worktree || ""
  const activeProject = () => projects().find((project) => project.worktree === active())
  const signedIn = () => account.state.status === "signedIn"
  const linked = (provider: string) => (account.state.user?.providers ?? []).includes(provider)
  const hasGithubSecret = () => secretNames().includes(GITHUB_TOKEN_NAME)

  const connected = (id: string) =>
    providers.connected().some((item) => item.id === id) ||
    integrations
      .list()
      .some(
        (item) =>
          item.id === id &&
          item.connections.some((connection) => connection.type === "credential" || connection.type === "env"),
      )

  const connectProviderAccount = (provider: string) => {
    if (!signedIn()) return
    setConnection({ provider, busy: true })
    void account
      .linkProvider(provider, platform)
      .then(() => setConnection({ provider: "", busy: false }))
      .catch(() => setConnection({ provider: "", busy: false }))
  }

  const unlinkProviderAccount = (provider: string) => {
    setConnection({ provider, busy: true })
    void account
      .unlinkProvider(provider)
      .then(() => setConnection({ provider: "", busy: false }))
      .catch(() => setConnection({ provider: "", busy: false }))
  }

  async function loadRepos(token: string) {
    const trimmed = token.trim()
    const ticket = ++repoTicket
    setGithubError("")

    if (!trimmed) {
      setRepos([])
      setGithubStatus("idle")
      setGithubError(language.t("integration.github.errorEmpty"))

      return
    }

    setGithubStatus("loading")

    try {
      const response = await fetch(
        "https://api.github.com/user/repos?per_page=60&sort=updated&affiliation=owner,collaborator,organization_member",
        {
          headers: {
            accept: "application/vnd.github+json",
            authorization: `Bearer ${trimmed}`,
            "x-github-api-version": "2022-11-28",
          },
        },
      )

      if (ticket !== repoTicket) return

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setRepos([])
          setGithubStatus("error")
          setGithubError(language.t("integration.github.invalid"))

          return
        }

        throw new Error(`HTTP ${response.status}`)
      }

      const data: unknown = await response.json()
      const decoded = Option.getOrNull(decodeGithubRepos(data))
      const list = decoded ? [...decoded] : []
      setRepos(list.sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at)))
      setGithubStatus("saved")
    } catch (error) {
      if (ticket !== repoTicket) return
      setRepos([])
      setGithubStatus("error")
      setGithubError(
        language.t("integration.github.loadError", {
          error: error instanceof Error ? error.message : String(error),
        }),
      )
    }
  }

  createEffect(
    on(active, (worktree) => {
      const project = projects().find((option) => option.worktree === worktree)
      const ticket = ++loadTicket
      ++repoTicket
      setSecretNames([])
      setRepos([])
      setGithubError("")
      setGithubStatus("idle")
      setShowToken(false)

      if (!project) {
        setGithubToken("")
        setLoadingSecrets(false)

        return
      }

      setLoadingSecrets(true)
      void readProjectSecrets(project)
        .then((loaded) => {
          if (ticket !== loadTicket) return
          const entries = loaded ?? []
          setSecretNames(entries.map((entry) => entry.name))
          const token = entries.find((entry) => entry.name === GITHUB_TOKEN_NAME)?.value ?? ""
          setGithubToken(token)
          setGithubStatus("idle")

          if (token) void loadRepos(token)
        })
        .catch(() => {
          if (ticket === loadTicket) setSecretNames([])
        })
        .finally(() => {
          if (ticket === loadTicket) setLoadingSecrets(false)
        })
    }),
  )

  const saveGithub = async () => {
    const project = activeProject()
    const token = githubToken().trim()

    if (!project) {
      setGithubError(language.t("integration.projectNone"))

      return
    }

    if (!token) {
      setGithubError(language.t("integration.github.errorEmpty"))

      return
    }

    setGithubStatus("saving")
    setGithubError("")

    try {
      const next = await upsertProjectSecret(project, GITHUB_TOKEN_NAME, token)
      setSecretNames(next.map((entry) => entry.name))
      setGithubStatus("saved")
      await loadRepos(token)
    } catch (error) {
      setGithubStatus("error")
      setGithubError(
        language.t("integration.github.saveError", {
          error: error instanceof Error ? error.message : String(error),
        }),
      )
    }
  }

  const removeGithub = async () => {
    const project = activeProject()

    if (!project) return
    setGithubStatus("saving")
    setGithubError("")

    try {
      const next = await removeProjectSecret(project, GITHUB_TOKEN_NAME)
      setSecretNames(next.map((entry) => entry.name))
      setGithubToken("")
      setRepos([])
      setShowToken(false)
      setGithubStatus("idle")
    } catch (error) {
      setGithubStatus("error")
      setGithubError(
        language.t("integration.github.removeError", {
          error: error instanceof Error ? error.message : String(error),
        }),
      )
    }
  }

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

  const openLink = (event: MouseEvent, url: string) => {
    event.preventDefault()
    platform.openExternal(url)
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
        <div class="settings-section">
          <div class="integration-summary">
            <div class="integration-summary-copy">
              <span class="integration-summary-kicker">{language.t("integration.summary.kicker")}</span>
              <p>{language.t("integration.summary.description")}</p>
            </div>
            <div class="integration-summary-tags">
              <span class="integration-mini-tag" data-on={linked("google") ? "true" : undefined}>
                Google
              </span>
              <span class="integration-mini-tag" data-on={linked("github") || hasGithubSecret() ? "true" : undefined}>
                GitHub
              </span>
              <span class="integration-mini-tag" data-on={linked("discord") ? "true" : undefined}>
                Discord
              </span>
            </div>
          </div>
        </div>

        <div class="settings-section">
          <h3 class="settings-section-title">{language.t("settings.integrations.section.services")}</h3>
          <div class="integration-services">
            <article class="integration-service-card" data-connected={linked("google") ? "true" : undefined}>
              <div class="integration-service-head">
                <span class="integration-logo integration-logo--google" innerHTML={GOOGLE_SVG} />
                <div class="integration-service-title">
                  <div class="integration-service-name-row">
                    <span class="integration-service-name">Google</span>
                    <Show when={linked("google")}>
                      <Badge>{language.t("integration.linked")}</Badge>
                    </Show>
                  </div>
                  <p>{language.t("integration.google.description")}</p>
                </div>
              </div>
              <Show
                when={signedIn()}
                fallback={<p class="integration-hint">{language.t("integration.signInRequired")}</p>}
              >
                <Show
                  when={linked("google")}
                  fallback={
                    <Button
                      size="normal"
                      variant="neutral"
                      icon="plus"
                      onClick={() => connectProviderAccount("google")}
                      disabled={connection().busy && connection().provider === "google"}
                    >
                      {language.t("integration.linkGoogle")}
                    </Button>
                  }
                >
                  <div class="integration-service-actions">
                    <a class="integration-quick-link" href="https://mail.google.com/" onClick={(event) => openLink(event, "https://mail.google.com/")}>
                      <Icon name="globe" size="small" />
                      Gmail
                    </a>
                    <a
                      class="integration-quick-link"
                      href="https://calendar.google.com/"
                      onClick={(event) => openLink(event, "https://calendar.google.com/")}
                    >
                      <Icon name="globe" size="small" />
                      Calendar
                    </a>
                    <a class="integration-quick-link" href="https://drive.google.com/" onClick={(event) => openLink(event, "https://drive.google.com/")}>
                      <Icon name="folder" size="small" />
                      Drive
                    </a>
                    <Button
                      size="small"
                      variant="ghost-muted"
                      onClick={() => unlinkProviderAccount("google")}
                      disabled={connection().busy && connection().provider === "google"}
                    >
                      {language.t("integration.unlink")}
                    </Button>
                  </div>
                  <p class="integration-hint">{language.t("integration.google.note")}</p>
                </Show>
              </Show>
            </article>

            <article class="integration-service-card" data-connected={linked("discord") ? "true" : undefined}>
              <div class="integration-service-head">
                <span class="integration-logo integration-logo--discord" innerHTML={DISCORD_SVG} />
                <div class="integration-service-title">
                  <div class="integration-service-name-row">
                    <span class="integration-service-name">Discord</span>
                    <Show when={linked("discord")}>
                      <Badge>{language.t("integration.linked")}</Badge>
                    </Show>
                  </div>
                  <p>{language.t("integration.discord.description")}</p>
                </div>
              </div>
              <Show
                when={signedIn()}
                fallback={<p class="integration-hint">{language.t("integration.signInRequired")}</p>}
              >
                <div class="integration-service-actions">
                  <Show
                    when={linked("discord")}
                    fallback={
                      <Button
                        size="normal"
                        variant="neutral"
                        icon="plus"
                        onClick={() => connectProviderAccount("discord")}
                        disabled={connection().busy && connection().provider === "discord"}
                      >
                        {language.t("integration.linkDiscord")}
                      </Button>
                    }
                  >
                    <Button
                      size="small"
                      variant="ghost-muted"
                      onClick={() => unlinkProviderAccount("discord")}
                      disabled={connection().busy && connection().provider === "discord"}
                    >
                      {language.t("integration.unlink")}
                    </Button>
                  </Show>
                  <a
                    class="integration-quick-link"
                    href="https://discord.com/channels/@me"
                    onClick={(event) => openLink(event, "https://discord.com/channels/@me")}
                  >
                    {language.t("integration.openDiscord")}
                    <Icon name="arrow-up-right" size="small" />
                  </a>
                </div>
              </Show>
            </article>

            <article class="integration-service-card integration-service-card--wide" data-connected={hasGithubSecret() ? "true" : undefined}>
              <div class="integration-service-head">
                <span class="integration-logo integration-logo--github" innerHTML={GITHUB_SVG} />
                <div class="integration-service-title">
                  <div class="integration-service-name-row">
                    <span class="integration-service-name">GitHub</span>
                    <Show when={linked("github")}>
                      <Badge>{language.t("integration.linked")}</Badge>
                    </Show>
                    <Show when={hasGithubSecret()}>
                      <Badge>GITHUB_TOKEN</Badge>
                    </Show>
                  </div>
                  <p>{language.t("integration.github.description")}</p>
                </div>
              </div>

              <div class="integration-github-grid">
                <div class="integration-github-token">
                  <Show when={signedIn()}>
                    <div class="integration-account-row">
                      <span class="integration-account-label">{language.t("integration.account")}</span>
                      <Show
                        when={linked("github")}
                        fallback={
                          <Button
                            size="small"
                            variant="ghost-muted"
                            icon="plus"
                            onClick={() => connectProviderAccount("github")}
                            disabled={connection().busy && connection().provider === "github"}
                          >
                            {language.t("integration.linkGithubAccount")}
                          </Button>
                        }
                      >
                        <Button
                          size="small"
                          variant="ghost-muted"
                          onClick={() => unlinkProviderAccount("github")}
                          disabled={connection().busy && connection().provider === "github"}
                        >
                          {language.t("integration.unlink")}
                        </Button>
                      </Show>
                    </div>
                  </Show>

                  <label class="integration-field">
                    <span class="integration-label">{language.t("integration.project")}</span>
                    <Show
                      when={projects().length > 0}
                      fallback={<span class="integration-hint">{language.t("integration.projectNone")}</span>}
                    >
                      <span class="integration-select-wrap">
                        <select
                          class="integration-select"
                          aria-label={language.t("integration.project")}
                          value={active()}
                          onChange={(event) => setSelectedProject(event.currentTarget.value)}
                        >
                          <For each={projects()}>
                            {(project) => (
                              <option value={project.worktree} title={project.worktree}>
                                {project.name}
                              </option>
                            )}
                          </For>
                        </select>
                        <Icon name="chevron-down" class="integration-select-icon" />
                      </span>
                    </Show>
                  </label>

                  <label class="integration-field">
                    <span class="integration-label">{language.t("integration.github.token")}</span>
                    <div class="integration-token-row">
                      <input
                        class="integration-input"
                        type={showToken() ? "text" : "password"}
                        autocomplete="off"
                        spellcheck={false}
                        placeholder={language.t("integration.github.tokenPlaceholder")}
                        value={githubToken()}
                        onInput={(event) => setGithubToken(event.currentTarget.value)}
                      />
                      <Button
                        size="small"
                        variant="ghost-muted"
                        type="button"
                        onClick={() => setShowToken((current) => !current)}
                      >
                        {language.t(showToken() ? "settings.secrets.hide" : "settings.secrets.show")}
                      </Button>
                    </div>
                  </label>

                  <div class="integration-token-actions">
                    <Button
                      size="normal"
                      variant="contrast"
                      onClick={() => void saveGithub()}
                      disabled={loadingSecrets() || githubStatus() === "saving" || !activeProject() || githubToken().trim().length === 0}
                    >
                      {language.t(githubStatus() === "saving" ? "integration.github.saving" : "integration.github.save")}
                    </Button>
                    <Show when={hasGithubSecret()}>
                      <Button size="normal" variant="ghost-muted" onClick={() => void removeGithub()} disabled={githubStatus() === "saving"}>
                        {language.t("integration.github.remove")}
                      </Button>
                    </Show>
                  </div>

                  <Show when={hasGithubSecret()}>
                    <p class="integration-saved-note">
                      <Icon name="circle-check" size="small" />
                      {language.t("integration.github.savedNote")}
                    </p>
                  </Show>
                  <Show when={githubError()}>
                    <p class="integration-error" role="alert">
                      {githubError()}
                    </p>
                  </Show>
                  <p class="integration-hint">
                    <Icon name="lock" size="small" />
                    {language.t("integration.secretHint")}
                  </p>
                </div>

                <div class="integration-repos">
                  <div class="integration-repos-head">
                    <span class="integration-label">
                      {language.t("integration.github.repos")}
                      <Show when={repos().length > 0}>
                        <span class="integration-count">{repos().length}</span>
                      </Show>
                    </span>
                    <Button
                      size="small"
                      variant="ghost-muted"
                      onClick={() => void loadRepos(githubToken())}
                      disabled={githubStatus() === "loading" || githubToken().trim().length === 0}
                    >
                      {language.t("integration.github.refresh")}
                    </Button>
                  </div>
                  <Show when={githubStatus() === "loading"}>
                    <div class="integration-repos-empty">{language.t("integration.github.loading")}</div>
                  </Show>
                  <Show when={githubStatus() !== "loading" && repos().length === 0}>
                    <div class="integration-repos-empty">
                      {language.t(hasGithubSecret() ? "integration.github.empty" : "integration.github.reposHint")}
                    </div>
                  </Show>
                  <Show when={repos().length > 0}>
                    <ul class="integration-repo-list">
                      <For each={repos()}>
                        {(repo) => (
                          <li>
                            <a
                              class="integration-repo"
                              href={repo.html_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(event) => openLink(event, repo.html_url)}
                            >
                              <span class="integration-repo-main">
                                <span class="integration-repo-name">
                                  {repo.name}
                                  <Show when={repo.private}>
                                    <span class="integration-repo-flag">{language.t("integration.github.private")}</span>
                                  </Show>
                                </span>
                                <span class="integration-repo-meta">
                                  {repo.description || repo.full_name}
                                </span>
                              </span>
                              <span class="integration-repo-side">
                                <Show when={repo.language}>
                                  <span>{repo.language}</span>
                                </Show>
                                <span>★ {repo.stargazers_count}</span>
                                <Icon name="arrow-up-right" size="small" />
                              </span>
                            </a>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </div>
              </div>
            </article>
          </div>
        </div>

        <div class="settings-section">
          <h3 class="settings-section-title">{language.t("settings.integrations.section.ai")}</h3>
          <div class="settings-integrations-grid">
            <For each={aiItems}>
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
      </div>
    </>
  )
}
