import { For, Show, createEffect, createMemo, createSignal, type Component } from "solid-js"
import { Option, Schema } from "effect"
import { Button } from "@opencode/ui/button"
import { displayName } from "@opencode/ui/project-avatar"
import { useLanguage } from "@/runtime/i18n/language"
import { useGlobal, type ServerCtx } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import "./secrets.css"

type SecretEntry = {
  id: string
  name: string
  value: string
  created_at: number
}

type SecretVault = Record<string, SecretEntry[]>

type ProjectOption = {
  worktree: string
  name: string
  ctx: ServerCtx
}

type SaveStatus = "idle" | "loading" | "saving" | "saved" | "error"

const StoredSecretSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  value: Schema.String,
  created_at: Schema.optional(Schema.Number),
})

const StoredVaultSchema = Schema.Record(Schema.String, Schema.Array(StoredSecretSchema))

const SecretsFileSchema = Schema.Struct({
  secrets: Schema.Record(Schema.String, Schema.String),
})

const decodeStoredVault = Schema.decodeUnknownOption(StoredVaultSchema)

const decodeSecretsFile = Schema.decodeUnknownOption(SecretsFileSchema)

const STORAGE_KEY = "craftcode_secrets_v1"

const SECRETS_FILE = ".craftcode/secrets.json"

const GITIGNORE_FILE = ".craftcode/.gitignore"

const encoder = new TextEncoder()

const decoder = new TextDecoder()

// El archivo del proyecto guarda las variables de entorno; el nombre se normaliza para que
// el comando que use el secreto pueda leerlo como $NOMBRE.
function envName(raw: string) {
  let result = raw
    .trim()
    .replace(/[^A-Za-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase()

  if (!result) return ""

  if (/^[0-9]/.test(result)) result = `SECRET_${result}`

  return result
}

function loadVault() {
  try {
    const decoded = Option.getOrNull(decodeStoredVault(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}")))

    if (!decoded) return {}

    return Object.fromEntries(
      Object.entries(decoded).map(([project, entries]) => [
        project,
        entries.map((entry) => ({
          id: entry.id,
          name: entry.name,
          value: entry.value,
          created_at: entry.created_at ?? Date.now(),
        })),
      ]),
    )
  } catch {
    return {}
  }
}

function saveVault(vault: SecretVault) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vault))
  } catch {
    // Si el almacenamiento está lleno o bloqueado, los secretos siguen en memoria.
  }
}

function newId() {
  try {
    return crypto.randomUUID()
  } catch {
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`
  }
}

function parseSecretsFile(text: string): SecretEntry[] | undefined {
  try {
    const decoded = Option.getOrNull(decodeSecretsFile(JSON.parse(text)))

    if (!decoded) return []
    const entries: SecretEntry[] = []

    for (const [rawName, rawValue] of Object.entries(decoded.secrets)) {
      if (rawValue.length === 0) continue
      const name = envName(rawName)

      if (!name) continue
      entries.push({ id: newId(), name, value: rawValue, created_at: Date.now() })
    }

    return entries
  } catch {
    return undefined
  }
}

async function readProjectSecrets(project: ProjectOption): Promise<SecretEntry[] | undefined> {
  try {
    const bytes = await project.ctx.sdk.api.file.read({
      location: { directory: project.worktree },
      path: SECRETS_FILE,
    })

    return parseSecretsFile(decoder.decode(bytes))
  } catch {
    // El archivo aún no existe (o el servidor no está disponible): se usa la caché local.
    return undefined
  }
}

async function writeProjectSecrets(project: ProjectOption, entries: SecretEntry[]) {
  const secrets: Record<string, string> = {}

  for (const entry of entries) {
    const name = envName(entry.name)

    if (name) secrets[name] = entry.value
  }

  const body = `${JSON.stringify({ version: 1, secrets }, null, 2)}\n`
  await project.ctx.sdk.api.experimental.file.write({
    location: { directory: project.worktree },
    path: SECRETS_FILE,
    payload: encoder.encode(body),
  })
}

// Los secretos no deben subirse a git: añade secrets.json al .gitignore de .craftcode.
async function ensureGitignore(project: ProjectOption) {
  try {
    const api = project.ctx.sdk.api
    let current = ""

    try {
      current = decoder.decode(
        await api.file.read({ location: { directory: project.worktree }, path: GITIGNORE_FILE }),
      )
    } catch {
      // Sin .gitignore previo: se crea.
    }

    const lines = current.split(/\r?\n/).map((line) => line.trim())

    if (lines.includes("secrets.json") || lines.includes("/secrets.json")) return
    const prefix = current.length > 0 && !current.endsWith("\n") ? `${current}\n` : current
    await api.experimental.file.write({
      location: { directory: project.worktree },
      path: GITIGNORE_FILE,
      payload: encoder.encode(`${prefix}secrets.json\n`),
    })
  } catch {
    // El secreto ya está guardado; el .gitignore es una protección extra.
  }
}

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
    void writeProjectSecrets(target, next)
      .then(() => ensureGitignore(target))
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
      <div class="settings-account-head">
        <h2>{language.t("settings.secrets.title")}</h2>
        <p>{language.t("settings.secrets.description")}</p>
      </div>

      <SettingsList>
        <SettingsRow
          title={language.t("settings.secrets.project")}
          description={language.t("settings.secrets.note")}
        >
          <Show
            when={projects().length > 0}
            fallback={<span class="settings-secrets-muted">{language.t("settings.secrets.projectNone")}</span>}
          >
            <select
              class="settings-secrets-select"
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
          </Show>
        </SettingsRow>

        <SettingsRow title={language.t("settings.secrets.add")} description={language.t("settings.secrets.addDescription")}>
          <form class="settings-secrets-form" onSubmit={add}>
            <input
              class="settings-secrets-input"
              type="text"
              autocomplete="off"
              spellcheck={false}
              aria-label={language.t("settings.secrets.name")}
              placeholder={language.t("settings.secrets.namePlaceholder")}
              value={name()}
              onInput={(event) => setName(event.currentTarget.value)}
            />
            <input
              class="settings-secrets-input"
              type="password"
              autocomplete="off"
              aria-label={language.t("settings.secrets.value")}
              placeholder={language.t("settings.secrets.valuePlaceholder")}
              value={value()}
              onInput={(event) => setValue(event.currentTarget.value)}
            />
            <Button type="submit" variant="ghost" disabled={projects().length === 0}>
              {language.t("settings.secrets.save")}
            </Button>
          </form>
          <Show when={error()}>
            <span class="settings-secrets-error" role="alert">
              {error()}
            </span>
          </Show>
          <Show when={status() === "loading"}>
            <span class="settings-secrets-muted settings-secrets-status" role="status">
              {language.t("settings.secrets.loading")}
            </span>
          </Show>
          <Show when={status() === "saving"}>
            <span class="settings-secrets-muted settings-secrets-status" role="status">
              {language.t("settings.secrets.saving")}
            </span>
          </Show>
          <Show when={status() === "saved"}>
            <span class="settings-secrets-muted settings-secrets-status" role="status">
              {language.t("settings.secrets.saved")}
            </span>
          </Show>
          <Show when={status() === "error"}>
            <span class="settings-secrets-error settings-secrets-status" role="alert">
              {language.t("settings.secrets.fileError")}
            </span>
          </Show>
        </SettingsRow>

        <Show when={entries().length === 0}>
          <SettingsRow title={language.t("settings.secrets.empty")} description="">
            <span />
          </SettingsRow>
        </Show>

        <For each={entries()}>
          {(entry) => (
            <SettingsRow
              title={entry.name}
              description={revealed() === entry.id ? entry.value : "••••••••••••••••"}
            >
              <div class="settings-secrets-actions">
                <Button
                  variant="ghost"
                  onClick={() => setRevealed((current) => (current === entry.id ? null : entry.id))}
                >
                  {language.t(revealed() === entry.id ? "settings.secrets.hide" : "settings.secrets.show")}
                </Button>
                <Button variant="ghost" onClick={() => void copy(entry)}>
                  {language.t(copied() === entry.id ? "settings.secrets.copied" : "settings.secrets.copy")}
                </Button>
                <Button variant="ghost" onClick={() => remove(entry.id)}>
                  {language.t("settings.secrets.remove")}
                </Button>
              </div>
            </SettingsRow>
          )}
        </For>
      </SettingsList>
    </div>
  )
}
