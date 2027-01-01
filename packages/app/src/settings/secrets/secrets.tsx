import { For, Show, createEffect, createMemo, createSignal, type Component } from "solid-js"
import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { displayName } from "@opencode/ui/project-avatar"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import {
  envName,
  loadVault,
  newId,
  persistProjectSecrets,
  readProjectSecrets,
  saveVault,
  type ProjectOption,
  type SecretEntry,
  type SecretVault,
} from "./vault"
import "./secrets.css"

type SaveStatus = "idle" | "loading" | "saving" | "saved" | "error"

export const SettingsSecrets: Component = () => {
  const language = useLanguage()
  const global = useGlobal()

  const [vault, setVault] = createSignal<SecretVault>(loadVault())
  const [selected, setSelected] = createSignal("")
  const [name, setName] = createSignal("")
  const [value, setValue] = createSignal("")
  const [revealed, setRevealed] = createSignal<string | null>(null)
  const [copied, setCopied] = createSignal<string | null>(null)
  const [error, setError] = createSignal("")
  const [status, setStatus] = createSignal<SaveStatus>("idle")

  let loadTicket = 0
  let saveTicket = 0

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

  const active = () => selected() || projects()[0]?.worktree || ""
  const activeProject = () => projects().find((project) => project.worktree === active())
  const entries = () => vault()[active()] ?? []
  const activeName = () => activeProject()?.name ?? ""

  // Al abrir un proyecto, carga los secretos que guardó el proyecto en .craftcode/secrets.json.
  createEffect(() => {
    const project = activeProject()
    const ticket = ++loadTicket
    const saveAtStart = saveTicket
    setRevealed(null)
    setCopied(null)
    setError("")

    if (!project) {
      setStatus("idle")

      return
    }

    setStatus("loading")
    void readProjectSecrets(project).then((loaded) => {
      if (ticket !== loadTicket) return

      // Si el usuario guardó mientras se leía el archivo, la lectura ya no manda sobre lo guardado.
      if (saveTicket !== saveAtStart) return

      if (loaded !== undefined) {
        setVault((current) => {
          const updated = { ...current, [project.worktree]: loaded }
          saveVault(updated)

          return updated
        })
      }

      setStatus("idle")
    })
  })

  const persist = (project: string, next: SecretEntry[]) => {
    const updated = { ...vault(), [project]: next }
    setVault(updated)
    saveVault(updated)

    const target = projects().find((option) => option.worktree === project)

    if (!target) return

    const ticket = ++saveTicket
    setStatus("saving")
    void persistProjectSecrets(target, next)
      .then(() => {
        if (ticket === saveTicket) setStatus("saved")
      })
      .catch(() => {
        if (ticket === saveTicket) setStatus("error")
      })
  }

  const add = (event: Event) => {
    event.preventDefault()
    const project = active()
    const secretName = envName(name())
    const secretValue = value().trim()

    if (!project) {
      setError(language.t("settings.secrets.projectNone"))

      return
    }

    if (secretName.length === 0) {
      setError(language.t("settings.secrets.invalidName"))

      return
    }

    if (secretValue.length === 0) {
      setError(language.t("settings.secrets.invalid"))

      return
    }

    setError("")
    setRevealed(null)
    setCopied(null)

    const existing = entries().find((entry) => entry.name === secretName)

    const next = existing
      ? entries().map((entry) =>
          entry.name === secretName ? { ...entry, value: secretValue, created_at: Date.now() } : entry,
        )
      : [{ id: newId(), name: secretName, value: secretValue, created_at: Date.now() }, ...entries()]

    persist(project, next)
    setName("")
    setValue("")
  }

  const remove = (id: string) => {
    const project = active()
    setError("")
    persist(
      project,
      entries().filter((entry) => entry.id !== id),
    )

    if (revealed() === id) setRevealed(null)

    if (copied() === id) setCopied(null)
  }

  const copy = async (entry: SecretEntry) => {
    setError("")
    let ok = false

    try {
      await navigator.clipboard.writeText(entry.value)
      ok = true
    } catch {
      // Algunos navegadores sin foco no permiten la API de portapapeles; se intenta el método clásico.
      try {
        const area = document.createElement("textarea")
        area.value = entry.value
        area.setAttribute("readonly", "")
        area.style.position = "fixed"
        area.style.opacity = "0"
        document.body.appendChild(area)
        area.select()
        ok = document.execCommand("copy")
        area.remove()
      } catch {
        ok = false
      }
    }

    if (!ok) {
      setError(language.t("settings.secrets.copyFailed"))

      return
    }

    setCopied(entry.id)
    setTimeout(() => {
      if (copied() === entry.id) setCopied(null)
    }, 1500)
  }

  return (
    <div class="settings-secrets">
      <header class="secrets-hero">
        <span class="secrets-hero-icon" aria-hidden="true">
          <Icon name="lock" />
        </span>
        <div class="secrets-hero-copy">
          <h2>{language.t("settings.secrets.title")}</h2>
          <p>{language.t("settings.secrets.description")}</p>
        </div>
      </header>

      <div class="secrets-toolbar">
        <label class="secrets-field secrets-field--project">
          <span class="secrets-label">{language.t("settings.secrets.project")}</span>
          <Show
            when={projects().length > 0}
            fallback={<span class="secrets-muted">{language.t("settings.secrets.projectNone")}</span>}
          >
            <span class="secrets-select-wrap">
              <select
                class="secrets-select"
                aria-label={language.t("settings.secrets.project")}
                value={active()}
                onChange={(event) => {
                  setSelected(event.currentTarget.value)
                  setRevealed(null)
                  setError("")
                }}
              >
                <For each={projects()}>
                  {(project) => (
                    <option value={project.worktree} title={project.worktree}>
                      {project.name}
                    </option>
                  )}
                </For>
              </select>
              <Icon name="chevron-down" class="secrets-select-icon" />
            </span>
          </Show>
        </label>
        <p class="secrets-note">
          <Icon name="info" />
          <span>{language.t("settings.secrets.note")}</span>
        </p>
      </div>

      <form class="secrets-add" onSubmit={add}>
        <div class="secrets-add-head">
          <span class="secrets-add-icon" aria-hidden="true">
            <Icon name="plus" />
          </span>
          <div>
            <h3>{language.t("settings.secrets.add")}</h3>
            <p>{language.t("settings.secrets.addDescription")}</p>
          </div>
        </div>
        <div class="secrets-add-grid">
          <label class="secrets-field">
            <span class="secrets-label">{language.t("settings.secrets.name")}</span>
            <input
              class="secrets-input secrets-input--mono"
              type="text"
              autocomplete="off"
              spellcheck={false}
              aria-label={language.t("settings.secrets.name")}
              placeholder={language.t("settings.secrets.namePlaceholder")}
              value={name()}
              onInput={(event) => setName(event.currentTarget.value)}
            />
          </label>
          <label class="secrets-field">
            <span class="secrets-label">{language.t("settings.secrets.value")}</span>
            <input
              class="secrets-input"
              type="password"
              autocomplete="off"
              aria-label={language.t("settings.secrets.value")}
              placeholder={language.t("settings.secrets.valuePlaceholder")}
              value={value()}
              onInput={(event) => setValue(event.currentTarget.value)}
            />
          </label>
          <Button type="submit" variant="contrast" class="secrets-submit" disabled={projects().length === 0}>
            {language.t("settings.secrets.save")}
          </Button>
        </div>
        <Show when={error()}>
          <span class="secrets-error" role="alert">
            {error()}
          </span>
        </Show>
        <Show when={status() === "loading"}>
          <span class="secrets-muted secrets-status" role="status">
            {language.t("settings.secrets.loading")}
          </span>
        </Show>
        <Show when={status() === "saving"}>
          <span class="secrets-muted secrets-status" role="status">
            {language.t("settings.secrets.saving")}
          </span>
        </Show>
        <Show when={status() === "saved"}>
          <span class="secrets-saved secrets-status" role="status">
            <Icon name="circle-check" />
            {language.t("settings.secrets.saved")}
          </span>
        </Show>
        <Show when={status() === "error"}>
          <span class="secrets-error secrets-status" role="alert">
            {language.t("settings.secrets.fileError")}
          </span>
        </Show>
      </form>

      <section class="secrets-vault" aria-label={language.t("settings.secrets.title")}>
        <div class="secrets-vault-head">
          <h3>
            {language.t("settings.secrets.title")}
            <Show when={entries().length > 0}>
              <span class="secrets-count">{entries().length}</span>
            </Show>
          </h3>
          <Show when={activeName()}>
            <span class="secrets-vault-project">
              <Icon name="folder" />
              {activeName()}
            </span>
          </Show>
        </div>

        <Show
          when={entries().length > 0}
          fallback={
            <div class="secrets-empty">
              <span class="secrets-empty-icon" aria-hidden="true">
                <Icon name="lock" />
              </span>
              <p>{language.t("settings.secrets.empty")}</p>
            </div>
          }
        >
          <ul class="secrets-list">
            <For each={entries()}>
              {(entry) => {
                const shown = () => revealed() === entry.id
                const masked = () => (shown() ? entry.value : "•".repeat(Math.min(24, Math.max(12, entry.value.length))))

                return (
                  <li class="secrets-card" data-revealed={shown() ? "true" : undefined}>
                    <span class="secrets-card-icon" aria-hidden="true">
                      <Icon name="key" />
                    </span>
                    <div class="secrets-card-main">
                      <code class="secrets-card-name">{entry.name}</code>
                      <span class="secrets-card-value" title={shown() ? entry.value : undefined}>
                        {masked()}
                      </span>
                    </div>
                    <div class="secrets-card-actions">
                      <Button
                        size="small"
                        variant="ghost-muted"
                        onClick={() => setRevealed((current) => (current === entry.id ? null : entry.id))}
                      >
                        {language.t(shown() ? "settings.secrets.hide" : "settings.secrets.show")}
                      </Button>
                      <Button size="small" variant="ghost-muted" onClick={() => void copy(entry)}>
                        {language.t(copied() === entry.id ? "settings.secrets.copied" : "settings.secrets.copy")}
                      </Button>
                      <Button size="small" variant="ghost-muted" class="secrets-remove" onClick={() => remove(entry.id)}>
                        {language.t("settings.secrets.remove")}
                      </Button>
                    </div>
                  </li>
                )
              }}
            </For>
          </ul>
        </Show>
      </section>
    </div>
  )
}
