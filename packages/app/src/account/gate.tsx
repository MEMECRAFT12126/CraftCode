import { For, Show, createEffect, createSignal, onCleanup, onMount, type ParentProps } from "solid-js"
import { Option, Schema } from "effect"
import { Loader } from "@opencode/ui/loader"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { account } from "./service"
import { accountErrorMessageKey } from "./errors"
import { accountGateView } from "./gate-view"
import { passwordProblem, passwordProblemKey, validateEmail } from "./validation"
import "@/settings/settings.css"
import "./gate.css"

const REMEMBER_EMAIL_KEY = "craftcode_last_email"

const ANNOUNCEMENT_SEEN_KEY = "craftcode_announcement_seen"

const STATUS_POLL_MS = 10_000

const TERMINAL_LINES: { tone: string; prefix: string; text: string }[] = [
  { tone: "p", prefix: "$ ", text: "craft review src/auth.ts" },
  { tone: "m", prefix: "", text: "Cargando skill code-reviewer…" },
  { tone: "g", prefix: "✓ ", text: "3 hallazgos: 1 crítico, 2 menores" },
  { tone: "p", prefix: "$ ", text: "craft debug --root-cause" },
  { tone: "m", prefix: "", text: "Rastreando la causa raíz…" },
  { tone: "g", prefix: "✓ ", text: "Token sin expirar en refresh()" },
]

const GOOGLE_ICON = (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.44c-.57 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.9 9.98.08 13.2.08 16.5s.82 6.52 2.48 9.09l7.97-6.09z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.29-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
)

const DISCORD_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="#5865F2">
    <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z" />
  </svg>
)

export function AccountGate(props: ParentProps) {
  const platform = usePlatform()
  const [ready, setReady] = createSignal(false)
  const [seenAnnouncement, setSeenAnnouncement] = createSignal(Number(localStorage.getItem(ANNOUNCEMENT_SEEN_KEY) ?? "0") || 0)

  const visibleAnnouncement = () => {
    const current = account.state.announcement

    return current && current.id > seenAnnouncement() ? current : null
  }

  const dismissAnnouncement = () => {
    const current = account.state.announcement

    if (!current) return

    setSeenAnnouncement(current.id)
    localStorage.setItem(ANNOUNCEMENT_SEEN_KEY, String(current.id))
  }

  onMount(() => {
    void account.refreshStatus()
    void account.bootstrap(platform).finally(() => setReady(true))

    const timer = setInterval(() => void account.refreshStatus(), STATUS_POLL_MS)
    const onFocus = () => void account.refreshStatus()

    window.addEventListener("focus", onFocus)
    document.addEventListener("visibilitychange", onFocus)

    onCleanup(() => {
      clearInterval(timer)
      window.removeEventListener("focus", onFocus)
      document.removeEventListener("visibilitychange", onFocus)
    })
  })

  // While the sign-in screen is up the shell is not mounted, so the gate itself takes the
  // `opencode://account/auth?token=...` link that returns from Google or Discord sign-in.
  createEffect(() => {
    if (accountGateView(account.state.status, ready(), account.state.maintenance || account.state.updating) === "app") return

    const stop = platform.onDeepLinks?.((urls) => {
      urls
        .filter((url) => url.startsWith("opencode://account/auth"))
        .forEach((url) => account.handleDeepLink(url, platform))
    })

    onCleanup(() => stop?.())
  })

  const view = () => accountGateView(account.state.status, ready(), account.state.maintenance || account.state.updating)

  return (
    <>
      <Show when={view() === "app"}>{props.children}</Show>
      <Show when={view() === "app"}>
        <Show when={visibleAnnouncement()}>
          {(announcement) => (
            <div class="account-announcement" role="status" aria-live="polite">
              <span class="account-announcement-tag">CraftCode</span>
              <p class="account-announcement-text">{announcement().message}</p>
              <button
                type="button"
                class="account-announcement-close"
                aria-label="Cerrar aviso"
                onClick={dismissAnnouncement}
              >
                ×
              </button>
            </div>
          )}
        </Show>
      </Show>
      <Show when={view() === "loading"}>
        <div class="account-gate">
          <div class="account-gate-card account-gate-card--plain">
            <Loader />
          </div>
        </div>
      </Show>
      <Show when={view() === "maintenance"}>
        <MaintenanceScreen />
      </Show>
      <Show when={view() === "login"}>
        <LoginScreen />
      </Show>
    </>
  )
}

function Showcase() {
  const language = useLanguage()

  return (
    <aside class="account-gate-showcase" aria-label="CraftCode">
      <div class="account-gate-logo">
        Craft<b>Code</b>
      </div>
      <div class="account-gate-term" aria-hidden="true">
        <For each={TERMINAL_LINES}>
          {(line) => (
            <div>
              <span class={`account-gate-term-${line.tone}`}>{line.prefix}</span>
              {line.text}
            </div>
          )}
        </For>
      </div>
      <div class="account-gate-pitch">
        <h2>{language.t("settings.account.showcaseTitle")}</h2>
        <p>{language.t("settings.account.showcaseText")}</p>
      </div>
    </aside>
  )
}

const MaintenanceUpdateSchema = Schema.Struct({
  status: Schema.String,
  version: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
})

type MaintenanceUpdateState = typeof MaintenanceUpdateSchema.Type

const decodeUpdateState = Schema.decodeUnknownOption(MaintenanceUpdateSchema)

function MaintenanceScreen() {
  const language = useLanguage()
  const platform = usePlatform()
  const bridge = platform.plugins
  const [checking, setChecking] = createSignal(false)
  const [update, setUpdate] = createSignal<MaintenanceUpdateState | null>(null)
  const [installError, setInstallError] = createSignal("")

  const applyUpdateState = (decoded: ReturnType<typeof decodeUpdateState>) => {
    const next = Option.getOrNull(decoded)

    if (next) setUpdate(next)
  }

  // The admin "Actualizar" signal (update_at) means a new version was published. While the app is paused the
  // normal update prompt is hidden behind the maintenance gate, so this screen shows the button itself.
  onMount(() => {
    if (!bridge) return
    let stop: (() => void) | undefined
    void Promise.try(() => bridge.subscribe("updater"))
      .then((result) => {
        if (result?.available) applyUpdateState(decodeUpdateState(result.state))
      })
      .catch(() => {})
    stop = bridge.on((message) => {
      if (message.type === "state" && message.ipc === "updater") {
        applyUpdateState(decodeUpdateState(message.state))
      }
    })
    onCleanup(() => stop?.())
  })

  const retry = () => {
    if (checking()) return
    setChecking(true)
    void account.refreshStatus().finally(() => setChecking(false))
  }

  const checkForUpdate = async () => {
    if (!bridge) return
    const state = await bridge.call({ ipc: "updater", method: "check", input: null }).catch(() => null)
    applyUpdateState(decodeUpdateState(state))
  }

  const installUpdate = async () => {
    if (!bridge || !update()) return
    setInstallError("")

    try {
      if (update()?.status !== "ready" && update()?.status !== "download-required") {
        await checkForUpdate()

        return
      }

      await bridge.call({ ipc: "updater", method: "install", input: null })
    } catch (error) {
      setInstallError(error instanceof Error ? error.message : "No se pudo instalar la actualización.")
    }
  }

  const hasUpdateSignal = () => account.state.updateAt > 0
  const updateStatus = () => update()?.status
  const updateVersion = () => update()?.version ?? ""
  // Mientras el administrador publica una versión nueva, el gate explica que nos estamos actualizando.
  const updatingOnly = () => account.state.updating && !account.state.maintenance

  return (
    <div class="account-gate">
      <div class="account-gate-maintenance" role="status">
        <div class="account-gate-logo account-gate-logo--dark">
          Craft<b>Code</b>
        </div>
        <div class="account-gate-maintenance-icon" aria-hidden="true">
          {updatingOnly() ? "✨" : "🛠️"}
        </div>
        <h1 class="account-gate-title">
          {updatingOnly() ? language.t("settings.account.updatingTitle") : language.t("settings.account.maintenanceTitle")}
        </h1>
        <p class="account-gate-subtitle">
          {updatingOnly()
            ? language.t("settings.account.updatingText")
            : account.state.maintenanceMessage || language.t("settings.account.maintenanceText")}
        </p>
        <Show when={hasUpdateSignal() && bridge}>
          <Show when={updateStatus() === "ready" || updateStatus() === "download-required"}>
            <button type="button" class="account-gate-submit" onClick={() => void installUpdate()}>
              {updateVersion() ? `Actualizar a la versión ${updateVersion()}` : "Actualizar CraftCode"}
            </button>
          </Show>
          <Show when={updateStatus() === "downloading"}>
            <button type="button" class="account-gate-submit" disabled>
              {updateVersion() ? `Descargando la versión ${updateVersion()}…` : "Descargando actualización…"}
            </button>
          </Show>
          <Show when={updateStatus() === "installing"}>
            <button type="button" class="account-gate-submit" disabled>
              Instalando actualización…
            </button>
          </Show>
          <Show when={updateStatus() !== "ready" && updateStatus() !== "download-required" && updateStatus() !== "downloading" && updateStatus() !== "installing"}>
            <button type="button" class="account-gate-submit" onClick={() => void installUpdate()}>
              {updateStatus() === "checking" ? "Buscando actualización…" : "Actualizar CraftCode"}
            </button>
          </Show>
          <Show when={installError()}>
            <p class="account-gate-subtitle" role="alert">
              {installError()}
            </p>
          </Show>
        </Show>
        <button type="button" class="account-gate-submit" onClick={retry} disabled={checking()}>
          {checking() ? language.t("settings.account.maintenanceChecking") : language.t("settings.account.maintenanceRetry")}
        </button>
      </div>
    </div>
  )
}

function LoginScreen() {
  const language = useLanguage()
  const platform = usePlatform()
  const [mode, setMode] = createSignal<"login" | "register">("login")
  const [email, setEmail] = createSignal(localStorage.getItem(REMEMBER_EMAIL_KEY) ?? "")
  const [password, setPassword] = createSignal("")
  const [confirm, setConfirm] = createSignal("")
  const [showPassword, setShowPassword] = createSignal(false)
  const [error, setError] = createSignal("")
  const [busy, setBusy] = createSignal(false)

  const inputEvent = (event: Event & { currentTarget: HTMLInputElement }) => event.currentTarget.value

  const switchMode = (next: "login" | "register") => {
    setMode(next)
    setError("")
    setConfirm("")
  }

  const submit = (event: Event) => {
    event.preventDefault()

    if (busy()) return

    const normalizedEmail = email().trim()

    if (!normalizedEmail || !password()) {
      setError(language.t("settings.account.error"))

      return
    }

    if (!validateEmail(normalizedEmail)) {
      setError(language.t("settings.account.errorInvalidEmail"))

      return
    }

    if (mode() === "register") {
      const problem = passwordProblem(password())

      if (problem) {
        setError(language.t(passwordProblemKey(problem)))

        return
      }

      if (password() !== confirm()) {
        setError(language.t("settings.account.errorPasswordMismatch"))

        return
      }
    }

    setBusy(true)
    setError("")

    const action = mode() === "register" ? account.register : account.login

    void action(platform, normalizedEmail, password())
      .then(() => localStorage.setItem(REMEMBER_EMAIL_KEY, normalizedEmail))
      .catch((cause) => setError(language.t(accountErrorMessageKey(cause))))
      .finally(() => setBusy(false))
  }

  return (
    <div class="account-gate">
      <div class="account-gate-shell">
        <Showcase />
        <main class="account-gate-side">
          <div class="account-gate-card">
            <h1 class="account-gate-title">{language.t("settings.account.loginTitle")}</h1>
            <p class="account-gate-subtitle">{language.t("settings.account.loginSubtitle")}</p>

            <div class="account-gate-oauth">
              <button
                type="button"
                class="account-gate-oauth-button"
                onClick={() => account.startOAuth("google", platform)}
                disabled={busy()}
              >
                {GOOGLE_ICON}
                <span>{language.t("settings.account.oauth", { provider: "Google" })}</span>
              </button>
              <button
                type="button"
                class="account-gate-oauth-button"
                onClick={() => account.startOAuth("discord", platform)}
                disabled={busy()}
              >
                {DISCORD_ICON}
                <span>{language.t("settings.account.oauth", { provider: "Discord" })}</span>
              </button>
            </div>

            <div class="account-gate-divider">
              <span>{language.t("settings.account.orEmail")}</span>
            </div>

            <div class="account-gate-modes" role="tablist">
              <button
                type="button"
                class="account-gate-mode"
                role="tab"
                aria-selected={mode() === "login"}
                onClick={() => switchMode("login")}
                disabled={busy()}
              >
                {language.t("settings.account.signIn")}
              </button>
              <button
                type="button"
                class="account-gate-mode"
                role="tab"
                aria-selected={mode() === "register"}
                onClick={() => switchMode("register")}
                disabled={busy()}
              >
                {language.t("settings.account.createAccount")}
              </button>
            </div>

            <form class="account-gate-form" onSubmit={submit} noValidate>
              <label class="account-gate-label" for="account-gate-email">
                {language.t("settings.account.email")}
              </label>
              <input
                id="account-gate-email"
                class="account-gate-input"
                type="email"
                name="email"
                autocomplete="email"
                autocapitalize="none"
                spellcheck={false}
                placeholder="tu@correo.com"
                value={email()}
                onInput={(event) => setEmail(inputEvent(event))}
                disabled={busy()}
              />

              <label class="account-gate-label" for="account-gate-password">
                {language.t("settings.account.password")}
              </label>
              <div class="account-gate-password">
                <input
                  id="account-gate-password"
                  class="account-gate-input"
                  type={showPassword() ? "text" : "password"}
                  name="password"
                  autocomplete={mode() === "login" ? "current-password" : "new-password"}
                  placeholder={mode() === "login" ? "Tu contraseña" : "8+ caracteres, letra y número"}
                  value={password()}
                  onInput={(event) => setPassword(inputEvent(event))}
                  disabled={busy()}
                />
                <button
                  type="button"
                  class="account-gate-toggle"
                  onClick={() => setShowPassword((value) => !value)}
                  disabled={busy()}
                  aria-label={language.t(showPassword() ? "settings.account.hidePassword" : "settings.account.showPassword")}
                >
                  {language.t(showPassword() ? "settings.account.hidePassword" : "settings.account.showPassword")}
                </button>
              </div>

              <Show when={mode() === "register"}>
                <label class="account-gate-label" for="account-gate-confirm">
                  {language.t("settings.account.confirmPassword")}
                </label>
                <input
                  id="account-gate-confirm"
                  class="account-gate-input"
                  type={showPassword() ? "text" : "password"}
                  name="confirm"
                  autocomplete="new-password"
                  placeholder={language.t("settings.account.confirmPassword")}
                  value={confirm()}
                  onInput={(event) => setConfirm(inputEvent(event))}
                  disabled={busy()}
                />
                <p class="account-gate-hint">{language.t("settings.account.passwordHint")}</p>
              </Show>

              <Show when={error()}>
                <div class="account-gate-error" role="alert">
                  {error()}
                </div>
              </Show>

              <button type="submit" class="account-gate-submit" disabled={busy()}>
                {busy()
                  ? language.t("settings.account.connecting")
                  : mode() === "login"
                    ? language.t("settings.account.submit")
                    : language.t("settings.account.createSubmit")}
              </button>
            </form>

            <p class="account-gate-note">{language.t("settings.account.loginKeepOpen")}</p>
            <p class="account-gate-legal">{language.t("settings.account.loginLegal")}</p>
            <p class="account-gate-legal">CraftCode v{platform.version ?? "dev"}</p>
          </div>
        </main>
      </div>
    </div>
  )
}
