import { Component, For, Show, createSignal, onCleanup, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Loader } from "@opencode/ui/loader"
import { useQueryClient } from "@tanstack/solid-query"
import type { SessionInfo } from "@opencode/client/promise"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { useGlobal, type ServerCtx } from "@/runtime/server/runtime"
import { ServerConnection } from "@/runtime/server/registry"
import { useTabs } from "@/shell/tabs/tabs"
import { notifySessionTabsRemoved } from "@/shell/titlebar/session-events"
import { showToast } from "@/shell/notifications/toast"
import { listAllSessions } from "@/session/list"
import { sessionTreeIDs } from "@/session/requests/session-request-tree"
import { account, type AccountSession } from "@/account/service"
import { formatQuotaTime } from "@/account/quota"
import { accountErrorMessageKey } from "@/account/errors"
import { passwordProblem, passwordProblemKey, validateEmail } from "@/account/validation"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import { CloudTeamSection } from "./cloud-team"
import "@/settings/settings.css"

type Mode = "login" | "register"

function providerLabel(provider: string): string {
  if (provider === "google") return "Google"

  if (provider === "discord") return "Discord"

  if (provider === "github") return "GitHub"

  return provider
}

function describeDevice(userAgent: string | null): string {
  const ua = userAgent ?? ""

  const browser = /Electron/i.test(ua)
    ? "CraftCode"
    : /Edg\//i.test(ua)
      ? "Edge"
      : /Chrome\//i.test(ua)
        ? "Chrome"
        : /Firefox\//i.test(ua)
          ? "Firefox"
          : /Safari\//i.test(ua)
            ? "Safari"
            : ""

  const os = /Windows/i.test(ua)
    ? "Windows"
    : /Mac OS X|Macintosh/i.test(ua)
      ? "macOS"
      : /Android/i.test(ua)
        ? "Android"
        : /iPhone|iPad/i.test(ua)
          ? "iOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : ""

  return [browser, os].filter(Boolean).join(" · ")
}

interface AllSessionsServer {
  conn: ServerConnection.Any
  key: ServerConnection.Key
  ctx: ServerCtx
  sessions: SessionInfo[]
  known: SessionInfo[]
}

function DeleteAllSessionsDialog() {
  const dialog = useDialog()
  const global = useGlobal()
  const tabs = useTabs()
  const queryClient = useQueryClient()
  const language = useLanguage()

  const [status, setStatus] = createSignal<"loading" | "ready" | "failed" | "deleting">("loading")
  const [servers, setServers] = createSignal<AllSessionsServer[]>([])
  let active = true

  onCleanup(() => {
    active = false
  })

  const total = () => servers().reduce((count, server) => count + server.sessions.length, 0)

  async function load() {
    setStatus("loading")

    try {
      const targets: AllSessionsServer[] = []

      for (const conn of global.servers.list()) {
        const key = ServerConnection.key(conn)
        const ctx = global.serverCtx(key)

        if (!ctx || ctx.sdk.connection.status() !== "connected") continue

        const known = await listAllSessions(ctx.sdk.api.session, { order: "desc" })
        const sessions = known.filter((session) => !session.parentID)

        if (sessions.length > 0) targets.push({ conn, key, ctx, sessions, known })
      }

      if (!active) return
      setServers(targets)
      setStatus("ready")
    } catch {
      if (active) setStatus("failed")
    }
  }

  void load()

  const description = () => {
    if (status() === "loading") return language.t("settings.account.deleteAllSessionsLoading")

    if (status() === "failed") return language.t("settings.account.deleteAllSessionsLoadFailed")

    if (status() === "deleting") return language.t("settings.account.deleteAllSessionsDeletingDescription")

    if (total() === 0) return language.t("settings.account.deleteAllSessionsEmpty")

    return language.plural("settings.account.deleteAllSessionsConfirm", total(), { count: total() })
  }

  async function removeAll() {
    const targets = servers()
    const expected = total()
    setStatus("deleting")
    let deleted = 0

    const removed = new Map<
      ServerConnection.Key,
      { conn: ServerConnection.Any; ids: Set<string>; directory: string }
    >()

    for (const target of targets) {
      const roots = target.sessions.map((session) => session.id)
      const results: PromiseSettledResult<void>[] = []

      // Bound concurrent deletes so a large account does not flood the local server.
      for (let index = 0; index < roots.length; index += 8) {
        results.push(
          ...(await Promise.allSettled(
            roots.slice(index, index + 8).map((sessionID) => target.ctx.data.session.remove(sessionID)),
          )),
        )
      }

      results.forEach((result, index) => {
        if (result.status === "rejected") return
        const sessionID = roots[index]

        if (!sessionID) return

        deleted += 1

        const entry = removed.get(target.key) ?? {
          conn: target.conn,
          ids: new Set<string>(),
          directory: target.sessions.find((session) => session.id === sessionID)?.location.directory ?? "",
        }

        entry.ids.add(sessionID)

        for (const id of sessionTreeIDs(target.known, sessionID)) entry.ids.add(id)

        removed.set(target.key, entry)
      })
    }

    for (const [key, entry] of removed) {
      notifySessionTabsRemoved({ server: key, directory: entry.directory, sessionIDs: [...entry.ids] })
      queryClient.setQueryData<SessionInfo[]>(["home-sessions", entry.conn], (sessions) =>
        sessions?.filter((session) => !entry.ids.has(session.id)),
      )
      void queryClient.invalidateQueries({ queryKey: ["home-sessions", entry.conn], exact: true })
    }

    void queryClient.invalidateQueries({ queryKey: ["project-sessions"] })
    void queryClient.invalidateQueries({ queryKey: ["inbox-sessions"] })
    void queryClient.invalidateQueries({ queryKey: ["inbox-archived-sessions"] })
    tabs.removeDrafts()

    let cloudFailed = false

    if (account.state.status === "signedIn") {
      try {
        await account.clearSessions()
      } catch {
        cloudFailed = true
      }
    }

    if (!active) return
    setServers([])
    dialog.close()

    if (deleted !== expected) {
      showToast({
        title: language.t("settings.account.deleteAllSessionsFailed.title"),
        description: language.t("settings.account.deleteAllSessionsFailed", { deleted, total: expected }),
        variant: "error",
      })

      return
    }

    if (cloudFailed) {
      showToast({
        title: language.t("settings.account.deleteAllSessionsCloudFailed.title"),
        description: language.plural("settings.account.deleteAllSessionsCloudFailed", deleted, { count: deleted }),
        variant: "error",
      })

      return
    }

    showToast({
      title: language.t("settings.account.deleteAllSessionsDone.title"),
      description: language.plural("settings.account.deleteAllSessionsDone", deleted, { count: deleted }),
    })
  }

  return (
    <Dialog fit>
      <DialogHeader hideClose>
        <DialogTitleGroup
          title={language.t("settings.account.deleteAllSessionsConfirmTitle")}
          description={description()}
        />
      </DialogHeader>
      <DialogFooter>
        <Button variant="ghost" autofocus disabled={status() === "deleting"} onClick={() => dialog.close()}>
          {language.t("common.cancel")}
        </Button>
        <Show
          when={status() !== "failed"}
          fallback={
            <Button variant="neutral" onClick={() => void load()}>
              {language.t("common.retry")}
            </Button>
          }
        >
          <Button variant="danger" disabled={status() !== "ready"} onClick={() => void removeAll()}>
            {language.t(
              status() === "deleting"
                ? "settings.account.deleteAllSessionsDeleting"
                : "settings.account.deleteAllSessionsButton",
            )}
          </Button>
        </Show>
      </DialogFooter>
    </Dialog>
  )
}

export const SettingsAccount: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const dialog = useDialog()

  const [form, setForm] = createStore({
    // SAFETY: the initial form mode is a valid Mode.
    mode: "login" as Mode,
    email: localStorage.getItem("craftcode_last_email") ?? "",
    password: "",
    confirm: "",
    showPassword: false,
    // SAFETY: the initial form status is a valid form status.
    status: "idle" as "idle" | "submitting",
    error: "",
  })

  const [security, setSecurity] = createStore({
    // SAFETY: sessions is filled with AccountSession objects returned by the account API.
    sessions: [] as AccountSession[],
    sessionsLoading: false,
    sessionsError: "",
    // SAFETY: the empty action is a valid value for the action union.
    action: "" as "" | "refresh" | "others" | "revoke",
    passwordOpen: false,
    currentPassword: "",
    newPassword: "",
    confirmNewPassword: "",
    // SAFETY: the initial password status is a valid status.
    passwordStatus: "idle" as "idle" | "submitting",
    passwordError: "",
    passwordSuccess: "",
  })

  const [license, setLicense] = createStore({
    code: "",
    // SAFETY: the initial redeem status is a valid status.
    status: "idle" as "idle" | "submitting",
    error: "",
    success: "",
  })

  let mounted = false

  const loadSessions = async () => {
    if (account.state.status !== "signedIn") return
    setSecurity("sessionsLoading", true)
    setSecurity("sessionsError", "")

    try {
      setSecurity("sessions", await account.sessions())
    } catch (error) {
      setSecurity("sessionsError", language.t(accountErrorMessageKey(error)))
    } finally {
      if (mounted) setSecurity("sessionsLoading", false)
    }
  }

  onMount(() => {
    mounted = true
    void account.bootstrap(platform).then(async () => {
      if (account.state.status !== "signedIn" || !mounted) return
      await Promise.all([loadSessions(), account.checkIn(), account.syncStatus(platform)])
    })
  })

  const signedIn = () => account.state.status === "signedIn"
  const busy = () => form.status === "submitting"
  const passwordBusy = () => security.passwordStatus === "submitting"
  const licenseBusy = () => license.status === "submitting"
  const [connection, setConnection] = createStore<{ provider: string; busy: boolean }>({ provider: "", busy: false })

  const plan = () => {
    const usage = account.state.usage

    if (usage?.plan) {
      return {
        name: usage.plan.name,
        unlimited: usage.unlimited,
        daily: usage.plan.daily_seconds ?? usage.limitSeconds,
      }
    }

    const userPlan = account.state.user?.plan

    if (userPlan) {
      const daily = userPlan.daily_seconds ?? 0

      return { name: userPlan.name, unlimited: daily <= 0, daily }
    }

    return { name: "Básico", unlimited: false, daily: 18000 }
  }

  const planDescription = () => {
    const current = plan()

    const detail = current.unlimited
      ? language.t("settings.account.planUnlimited")
      : language.t("settings.account.planDaily", { time: formatQuotaTime(current.daily || 18000) })

    return language.t("settings.account.planLabel", { name: current.name, detail })
  }

  const linked = (provider: string) => (account.state.user?.providers ?? []).includes(provider)

  const connectProvider = (provider: string) => {
    setConnection({ provider, busy: true })
    void account
      .linkProvider(provider, platform)
      .then(() => {
        if (mounted) setConnection({ provider: "", busy: false })
      })
      .catch(() => {
        if (!mounted) return
        setConnection({ provider: "", busy: false })
        showToast({
          title: language.t("settings.account.linkFailed"),
          description: language.t("settings.account.oauthError"),
        })
      })
  }

  const unlinkProvider = (provider: string) => {
    setConnection({ provider, busy: true })
    void account
      .unlinkProvider(provider)
      .then(() => {
        if (mounted) setConnection({ provider: "", busy: false })
      })
      .catch(() => {
        if (!mounted) return
        setConnection({ provider: "", busy: false })
        showToast({ title: language.t("settings.account.unlinkFailed") })
      })
  }

  const inputEvent = (event: Event & { currentTarget: HTMLInputElement }) => event.currentTarget.value

  const switchMode = (next: Mode) => {
    setForm("mode", next)
    setForm("error", "")
    setForm("confirm", "")
  }

  const submit = (event: Event) => {
    event.preventDefault()

    if (busy()) return

    const normalizedEmail = form.email.trim()

    if (!normalizedEmail || !form.password) {
      setForm("error", language.t("settings.account.error"))

      return
    }

    if (!validateEmail(normalizedEmail)) {
      setForm("error", language.t("settings.account.errorInvalidEmail"))

      return
    }

    if (form.mode === "register") {
      const problem = passwordProblem(form.password)

      if (problem) {
        setForm("error", language.t(passwordProblemKey(problem)))

        return
      }

      if (form.password !== form.confirm) {
        setForm("error", language.t("settings.account.errorPasswordMismatch"))

        return
      }
    }

    setForm("status", "submitting")
    setForm("error", "")
    const action = form.mode === "register" ? account.register : account.login
    void action(platform, normalizedEmail, form.password)
      .then(async () => {
        localStorage.setItem("craftcode_last_email", normalizedEmail)
        setForm("password", "")
        setForm("confirm", "")
        await Promise.all([account.syncStatus(platform), loadSessions()])
      })
      .catch((error) => {
        if (mounted) setForm("error", language.t(accountErrorMessageKey(error)))
      })
      .finally(() => {
        if (mounted) setForm("status", "idle")
      })
  }

  const signOut = () => {
    void account.logout(platform)
  }

  const toggleSync = () => {
    if (account.state.sync?.running) void account.stopSync(platform)
    else void account.startSync(platform)
  }

  const refreshSessions = async () => {
    setSecurity("action", "refresh")
    await loadSessions()

    if (mounted) setSecurity("action", "")
  }

  const revokeOthers = async () => {
    setSecurity("action", "others")
    setSecurity("sessionsError", "")

    try {
      await account.logoutOthers()
      await loadSessions()
    } catch (error) {
      setSecurity("sessionsError", language.t(accountErrorMessageKey(error)))
    } finally {
      if (mounted) setSecurity("action", "")
    }
  }

  const revokeSession = async (session: AccountSession) => {
    if (session.current) {
      signOut()

      return
    }

    setSecurity("action", "revoke")
    setSecurity("sessionsError", "")

    try {
      await account.revokeSession(session.id)
      await loadSessions()
    } catch (error) {
      setSecurity("sessionsError", language.t(accountErrorMessageKey(error)))
    } finally {
      if (mounted) setSecurity("action", "")
    }
  }

  const togglePassword = () => {
    setSecurity("passwordOpen", !security.passwordOpen)
    setSecurity("passwordError", "")
    setSecurity("passwordSuccess", "")
  }

  const redeem = (event: Event) => {
    event.preventDefault()

    if (licenseBusy()) return
    const code = license.code.trim().toUpperCase()
    setLicense("error", "")
    setLicense("success", "")

    if (!code) {
      setLicense("error", language.t("settings.account.redeemEmpty"))

      return
    }

    setLicense("status", "submitting")
    void account
      .redeemLicense(code)
      .then(async (result) => {
        await account.refreshUsage()

        if (!mounted) return
        setLicense("code", "")
        setLicense("success", language.t("settings.account.redeemSuccess", { plan: result.plan?.name ?? plan().name }))
      })
      .catch((error) => {
        if (mounted) setLicense("error", language.t(accountErrorMessageKey(error)))
      })
      .finally(() => {
        if (mounted) setLicense("status", "idle")
      })
  }

  const changePassword = (event: Event) => {
    event.preventDefault()

    if (passwordBusy()) return
    setSecurity("passwordError", "")
    setSecurity("passwordSuccess", "")

    if (!security.currentPassword) {
      setSecurity("passwordError", language.t("settings.account.errorInvalidCurrentPassword"))

      return
    }

    const problem = passwordProblem(security.newPassword)

    if (problem) {
      setSecurity("passwordError", language.t(passwordProblemKey(problem)))

      return
    }

    if (security.newPassword !== security.confirmNewPassword) {
      setSecurity("passwordError", language.t("settings.account.errorPasswordMismatch"))

      return
    }

    setSecurity("passwordStatus", "submitting")
    void account
      .changePassword(security.currentPassword, security.newPassword)
      .then(async () => {
        if (!mounted) return
        setSecurity("currentPassword", "")
        setSecurity("newPassword", "")
        setSecurity("confirmNewPassword", "")
        setSecurity("passwordOpen", false)
        setSecurity("passwordSuccess", language.t("settings.account.passwordChanged"))
        await loadSessions()
      })
      .catch((error) => {
        if (mounted) setSecurity("passwordError", language.t(accountErrorMessageKey(error)))
      })
      .finally(() => {
        if (mounted) setSecurity("passwordStatus", "idle")
      })
  }

  return (
    <div class="settings-account">
      <div class="settings-account-head">
        <h2>{language.t("settings.account.title")}</h2>
        <p>{language.t("settings.account.description")}</p>
      </div>

      <Show when={account.state.status === "loading"}>
        <Loader />
      </Show>

      <Show when={signedIn()}>
        <SettingsList>
          <Show when={account.state.streak}>
            <SettingsRow
              title={language.t("settings.account.streak")}
              description={`${language.plural("settings.account.streakDays", account.state.streak!.current, {
                count: account.state.streak!.current,
                longest: account.state.streak!.longest,
              })} · ${language.t(
                account.state.streak!.checkedIn ? "settings.account.streakCheckedToday" : "settings.account.streakPending",
              )}`}
            >
              <span class="settings-account-streak">🔥 {account.state.streak!.current}</span>
            </SettingsRow>
          </Show>
          <SettingsRow title={language.t("settings.account.plan")} description={planDescription()}>
            <span class="settings-account-streak">{plan().name}</span>
          </SettingsRow>
          <SettingsRow
            title={language.t("settings.account.redeemLicense")}
            description={language.t("settings.account.redeemLicenseDescription")}
          >
            <span />
          </SettingsRow>
          <form class="settings-account-form" onSubmit={redeem}>
            <input
              class="settings-input"
              type="text"
              name="license-code"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck={false}
              placeholder={language.t("settings.account.redeemPlaceholder")}
              aria-label={language.t("settings.account.redeemLicense")}
              value={license.code}
              onInput={(event) => setLicense("code", inputEvent(event).toUpperCase())}
              disabled={licenseBusy()}
            />
            <Button type="submit" variant="contrast" disabled={licenseBusy()}>
              {licenseBusy() ? language.t("settings.account.redeeming") : language.t("settings.account.redeemSubmit")}
            </Button>
          </form>
          <Show when={license.error}>
            <div class="settings-account-error" role="alert">
              {license.error}
            </div>
          </Show>
          <Show when={license.success}>
            <div class="settings-account-success" role="status">
              {license.success}
            </div>
          </Show>
          <SettingsRow
            title={language.t("settings.account.linkedAccounts")}
            description={
              (account.state.user?.providers ?? []).map(providerLabel).join(" · ") ||
              language.t("settings.account.linkedNone")
            }
          >
            <span />
          </SettingsRow>
          <For each={["google", "discord", "github"] as const}>
            {(provider) => (
              <SettingsRow
                title={providerLabel(provider)}
                description={language.t(
                  linked(provider) ? "settings.account.connected" : "settings.account.notConnected",
                )}
              >
                <Show
                  when={linked(provider)}
                  fallback={
                    <Button
                      variant="ghost"
                      onClick={() => connectProvider(provider)}
                      disabled={connection.busy && connection.provider === provider}
                    >
                      {language.t("settings.account.connect")}
                    </Button>
                  }
                >
                  <Button
                    variant="ghost"
                    onClick={() => unlinkProvider(provider)}
                    disabled={connection.busy && connection.provider === provider}
                  >
                    {language.t("settings.account.disconnect")}
                  </Button>
                </Show>
              </SettingsRow>
            )}
          </For>
          <SettingsRow
            title={language.t("settings.account.signedInAs", { email: account.state.user?.email ?? "" })}
            description={language.t("settings.account.syncDescription")}
          >
            <Button variant="ghost" onClick={signOut}>
              {language.t("settings.account.signOut")}
            </Button>
          </SettingsRow>
          <Show when={platform.cloudGateway}>
            <SettingsRow title={language.t("settings.account.sync")} description={language.t("settings.account.syncDescription")}>
              <div class="settings-account-sync">
                <Show
                  when={account.state.sync?.running}
                  fallback={<span class="settings-account-muted">{language.t("settings.account.syncStopped")}</span>}
                >
                  <span>{language.t("settings.account.syncRunning")}</span>
                </Show>
                <Button variant="ghost" onClick={toggleSync}>
                  {account.state.sync?.running
                    ? language.t("settings.account.syncStop")
                    : language.t("settings.account.syncStart")}
                </Button>
              </div>
            </SettingsRow>
            <Show when={account.state.sync?.lastSyncAt}>
              <SettingsRow
                title={language.t("settings.account.syncLast", {
                  time: new Date(account.state.sync!.lastSyncAt!).toLocaleTimeString(),
                })}
                description=""
              >
                <span />
              </SettingsRow>
            </Show>
            <Show when={account.state.sync?.error}>
              <SettingsRow
                title={language.t("settings.account.syncError", { error: account.state.sync!.error! })}
                description=""
              >
                <span />
              </SettingsRow>
            </Show>
          </Show>
          <Show when={!platform.cloudGateway}>
            <SettingsRow title={language.t("settings.account.sync")} description={language.t("settings.account.syncDesktopOnly")}>
              <span />
            </SettingsRow>
          </Show>

          <CloudTeamSection />

          <SettingsRow
            title={language.t("settings.account.sessions")}
            description={language.t("settings.account.sessionsDescription")}
          >
            <div class="settings-account-sync">
              <Button variant="ghost" onClick={() => void refreshSessions()} disabled={security.sessionsLoading || security.action !== ""}>
                {security.sessionsLoading ? language.t("settings.account.loadingSessions") : language.t("settings.account.sessionsRefresh")}
              </Button>
              <Button
                variant="ghost"
                onClick={() => void revokeOthers()}
                disabled={security.action !== "" || security.sessions.filter((s) => !s.current).length === 0}
              >
                {security.action === "others" ? language.t("settings.account.revoking") : language.t("settings.account.revokeOthers")}
              </Button>
            </div>
          </SettingsRow>

          <Show when={security.sessionsError}>
            <div class="settings-account-error" role="alert">
              {security.sessionsError}
            </div>
          </Show>

          <Show when={!security.sessionsLoading && security.sessions.length === 0}>
            <SettingsRow title={language.t("settings.account.sessionsEmpty")} description="">
              <span />
            </SettingsRow>
          </Show>

          <For each={security.sessions}>
            {(session) => (
              <SettingsRow
                title={`${describeDevice(session.user_agent) || language.t("settings.account.sessionUnknownDevice")}${session.current ? ` · ${language.t("settings.account.sessionCurrent")}` : ""}`}
                description={`${language.t("settings.account.sessionLastSeen", { time: new Date(session.last_seen_at).toLocaleString() })} · ${language.t("settings.account.sessionCreated", { time: new Date(session.created_at).toLocaleDateString() })}`}
              >
                <Button variant="ghost" onClick={() => void revokeSession(session)} disabled={security.action !== ""}>
                  {session.current ? language.t("settings.account.signOut") : language.t("settings.account.sessionRevoke")}
                </Button>
              </SettingsRow>
            )}
          </For>

          <SettingsRow
            title={language.t("settings.account.changePassword")}
            description={language.t("settings.account.changePasswordDescription")}
          >
            <Button variant="ghost" onClick={togglePassword} disabled={passwordBusy()}>
              {security.passwordOpen ? language.t("settings.account.cancel") : language.t("settings.account.changePassword")}
            </Button>
          </SettingsRow>

          <Show when={security.passwordOpen}>
            <form class="settings-account-form" onSubmit={changePassword}>
              <input
                class="settings-input"
                type="password"
                name="current-password"
                autocomplete="current-password"
                placeholder={language.t("settings.account.currentPassword")}
                aria-label={language.t("settings.account.currentPassword")}
                value={security.currentPassword}
                onInput={(event) => setSecurity("currentPassword", inputEvent(event))}
                disabled={passwordBusy()}
              />
              <input
                class="settings-input"
                type="password"
                name="new-password"
                autocomplete="new-password"
                placeholder={language.t("settings.account.newPassword")}
                aria-label={language.t("settings.account.newPassword")}
                value={security.newPassword}
                onInput={(event) => setSecurity("newPassword", inputEvent(event))}
                disabled={passwordBusy()}
              />
              <input
                class="settings-input"
                type="password"
                name="confirm-new-password"
                autocomplete="new-password"
                placeholder={language.t("settings.account.confirmNewPassword")}
                aria-label={language.t("settings.account.confirmNewPassword")}
                value={security.confirmNewPassword}
                onInput={(event) => setSecurity("confirmNewPassword", inputEvent(event))}
                disabled={passwordBusy()}
              />
              <p class="account-gate-hint">{language.t("settings.account.passwordHint")}</p>
              <Button type="submit" variant="contrast" disabled={passwordBusy()}>
                {passwordBusy() ? language.t("settings.account.connecting") : language.t("settings.account.changePasswordSubmit")}
              </Button>
            </form>
          </Show>

          <Show when={security.passwordError}>
            <div class="settings-account-error" role="alert">
              {security.passwordError}
            </div>
          </Show>
          <Show when={security.passwordSuccess}>
            <div class="settings-account-success" role="status">
              {security.passwordSuccess}
            </div>
          </Show>

          <SettingsRow
            title={language.t("settings.account.deleteAllSessions")}
            description={language.t("settings.account.deleteAllSessionsDescription")}
          >
            <Button variant="danger" onClick={() => void dialog.show(() => <DeleteAllSessionsDialog />)}>
              {language.t("settings.account.deleteAllSessionsAction")}
            </Button>
          </SettingsRow>
        </SettingsList>
      </Show>

      <Show when={account.state.status === "anonymous"}>
        <SettingsList>
          <SettingsRow title={language.t("settings.account.local")} description={language.t("settings.account.description")}>
            <div class="settings-account-form">
              <div class="settings-account-modes">
                <Button variant={form.mode === "login" ? "contrast" : "ghost"} onClick={() => switchMode("login")} disabled={busy()}>
                  {language.t("settings.account.signIn")}
                </Button>
                <Button variant={form.mode === "register" ? "contrast" : "ghost"} onClick={() => switchMode("register")} disabled={busy()}>
                  {language.t("settings.account.createAccount")}
                </Button>
              </div>

              <form onSubmit={submit} noValidate>
                <input
                  class="settings-input"
                  type="email"
                  name="email"
                  autocomplete="email"
                  autocapitalize="none"
                  spellcheck={false}
                  placeholder={language.t("settings.account.email")}
                  aria-label={language.t("settings.account.email")}
                  value={form.email}
                  onInput={(event) => setForm("email", inputEvent(event))}
                  disabled={busy()}
                />
                <input
                  class="settings-input"
                  type={form.showPassword ? "text" : "password"}
                  name="password"
                  autocomplete={form.mode === "login" ? "current-password" : "new-password"}
                  placeholder={language.t("settings.account.password")}
                  aria-label={language.t("settings.account.password")}
                  value={form.password}
                  onInput={(event) => setForm("password", inputEvent(event))}
                  disabled={busy()}
                />
                <Show when={form.mode === "register"}>
                  <p class="account-gate-hint">{language.t("settings.account.passwordHint")}</p>
                  <input
                    class="settings-input"
                    type={form.showPassword ? "text" : "password"}
                    name="confirm"
                    autocomplete="new-password"
                    placeholder={language.t("settings.account.confirmPassword")}
                    aria-label={language.t("settings.account.confirmPassword")}
                    value={form.confirm}
                    onInput={(event) => setForm("confirm", inputEvent(event))}
                    disabled={busy()}
                  />
                </Show>
                <button
                  type="button"
                  class="account-gate-toggle"
                  onClick={() => setForm("showPassword", !form.showPassword)}
                  disabled={busy()}
                >
                  {language.t(form.showPassword ? "settings.account.hidePassword" : "settings.account.showPassword")}
                </button>
                <Button type="submit" variant="contrast" disabled={busy()}>
                  {busy()
                    ? language.t("settings.account.connecting")
                    : form.mode === "login"
                      ? language.t("settings.account.submit")
                      : language.t("settings.account.createSubmit")}
                </Button>
              </form>

              <div class="settings-account-oauth">
                <Button variant="ghost" onClick={() => account.startOAuth("google", platform)} disabled={busy()}>
                  {language.t("settings.account.oauth", { provider: "Google" })}
                </Button>
                <Button variant="ghost" onClick={() => account.startOAuth("discord", platform)} disabled={busy()}>
                  {language.t("settings.account.oauth", { provider: "Discord" })}
                </Button>
                <Button variant="ghost" onClick={() => account.startOAuth("github", platform)} disabled={busy()}>
                  {language.t("settings.account.oauth", { provider: "GitHub" })}
                </Button>
              </div>

              <Show when={form.error}>
                <div class="settings-account-error" role="alert">
                  {form.error}
                </div>
              </Show>
            </div>
          </SettingsRow>
        </SettingsList>
      </Show>
    </div>
  )
}
