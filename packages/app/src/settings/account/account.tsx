import { Component, Show, onMount } from "solid-js"
import { createStore } from "solid-js/store"
import { Button } from "@opencode/ui/button"
import { Loader } from "@opencode/ui/loader"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { account } from "@/account/service"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import "@/settings/settings.css"

type Mode = "login" | "register"

export const SettingsAccount: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()

  const [form, setForm] = createStore({
    // SAFETY: the initial form mode is a valid Mode.
    mode: "login" as Mode,
    email: "",
    password: "",
    confirm: "",
    // SAFETY: the initial form status is a valid form status.
    status: "idle" as "idle" | "submitting",
    error: "",
  })

  let mounted = false

  onMount(() => {
    mounted = true
    void account.bootstrap(platform)
    void account.checkIn()
    void account.syncStatus(platform)
  })

  const signedIn = () => account.state.status === "signedIn"
  const busy = () => form.status === "submitting"
  const inputEvent = (event: Event & { currentTarget: HTMLInputElement }) => event.currentTarget.value

  const submit = (event: Event) => {
    event.preventDefault()

    if (busy()) return

    if (!form.email.trim() || !form.password) {
      setForm("error", language.t("settings.account.error"))

      return
    }

    if (form.mode === "register" && form.password !== form.confirm) {
      setForm("error", language.t("settings.account.error"))

      return
    }

    setForm("status", "submitting")
    setForm("error", "")
    const action = form.mode === "register" ? account.register : account.login
    void action(platform, form.email.trim(), form.password)
      .then(async () => {
        await account.syncStatus(platform)
      })
      .catch(() => {
        setForm("error", language.t("settings.account.error"))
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
              description={language.plural("settings.account.streakDays", account.state.streak!.current, {
                count: account.state.streak!.current,
                longest: account.state.streak!.longest,
              })}
            >
              <span class="settings-account-muted">{account.state.streak!.current}</span>
            </SettingsRow>
          </Show>
          <SettingsRow
            title={language.t("settings.account.signedInAs", { email: account.state.user?.email ?? "" })}
            description={language.t("settings.account.syncDescription")}
          >
            <Button variant="ghost" onClick={signOut}>
              {language.t("settings.account.signOut")}
            </Button>
          </SettingsRow>
          <Show when={platform.cloudGateway}>
            <SettingsRow
              title={language.t("settings.account.sync")}
              description={language.t("settings.account.syncDescription")}
            >
              <div class="settings-account-sync">
                <Show when={account.state.sync?.running} fallback={<span class="settings-account-muted">{language.t("settings.account.syncStopped")}</span>}>
                  <span>{language.t("settings.account.syncRunning")}</span>
                </Show>
                <Button variant="ghost" onClick={toggleSync}>
                  {account.state.sync?.running ? language.t("settings.account.syncStop") : language.t("settings.account.syncStart")}
                </Button>
              </div>
            </SettingsRow>
            <Show when={account.state.sync?.lastSyncAt}>
              <SettingsRow
                title={language.t("settings.account.syncLast", { time: new Date(account.state.sync!.lastSyncAt!).toLocaleTimeString() })}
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
            <SettingsRow
              title={language.t("settings.account.sync")}
              description={language.t("settings.account.syncDesktopOnly")}
            >
              <span />
            </SettingsRow>
          </Show>
        </SettingsList>
      </Show>

      <Show when={account.state.status === "anonymous"}>
        <SettingsList>
          <SettingsRow title={language.t("settings.account.local")} description={language.t("settings.account.description")}>
            <div class="settings-account-form">
              <div class="settings-account-modes">
                <Button
                  variant={form.mode === "login" ? "contrast" : "ghost"}
                  onClick={() => setForm("mode", "login")}
                  disabled={busy()}
                >
                  {language.t("settings.account.signIn")}
                </Button>
                <Button
                  variant={form.mode === "register" ? "contrast" : "ghost"}
                  onClick={() => setForm("mode", "register")}
                  disabled={busy()}
                >
                  {language.t("settings.account.createAccount")}
                </Button>
              </div>

              <form onSubmit={submit}>
                <input
                  class="settings-input"
                  type="email"
                  name="email"
                  placeholder={language.t("settings.account.email")}
                  value={form.email}
                  onInput={(event) => setForm("email", inputEvent(event))}
                  disabled={busy()}
                />
                <input
                  class="settings-input"
                  type="password"
                  name="password"
                  placeholder={language.t("settings.account.password")}
                  value={form.password}
                  onInput={(event) => setForm("password", inputEvent(event))}
                  disabled={busy()}
                />
                <Show when={form.mode === "register"}>
                  <input
                    class="settings-input"
                    type="password"
                    name="confirm"
                    placeholder={language.t("settings.account.confirmPassword")}
                    value={form.confirm}
                    onInput={(event) => setForm("confirm", inputEvent(event))}
                    disabled={busy()}
                  />
                </Show>
                <Button type="submit" variant="contrast" disabled={busy()}>
                  {form.mode === "login" ? language.t("settings.account.submit") : language.t("settings.account.createSubmit")}
                </Button>
              </form>

              <div class="settings-account-oauth">
                <Button variant="ghost" onClick={() => account.startOAuth("google", platform)} disabled={busy()}>
                  {language.t("settings.account.oauth", { provider: "Google" })}
                </Button>
                <Button variant="ghost" onClick={() => account.startOAuth("discord", platform)} disabled={busy()}>
                  {language.t("settings.account.oauth", { provider: "Discord" })}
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