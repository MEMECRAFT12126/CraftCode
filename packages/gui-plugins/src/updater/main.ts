import { existsSync } from "node:fs"
import { join } from "node:path"
import { dialog } from "electron"
import { Effect, Exit, Schema, Scope } from "effect"
import { builtinMainContext } from "@opencode/plugin/gui/builtin"
import { MenubarItem, type Plugin } from "@opencode/plugin/gui/main"
import { Updater } from "@opencode/plugin/gui/updater"
import { UpdaterPreferences } from "./contract"
import { logContext } from "./log"
import { make } from "./machine"

const setup: Plugin.MainSetup = async (ctx) => {
  const builtin = builtinMainContext(ctx)
  const build = ctx.app
  const lifecycle = builtin.lifecycle
  // electron-updater reads its feed from app-update.yml. Distro packages that update the app themselves (such as the
  // AUR's opencode-desktop-bin) delete it, and every check would then fail.
  const enabled = build.packaged && existsSync(join(process.resourcesPath, "app-update.yml"))
  // Holds no resources, so it needs no cleanup.
  const context = logContext(ctx.log.write)
  const runPromise = Effect.runPromiseWith(context)
  const runFork = Effect.runForkWith(context)

  if (build.packaged && !enabled) runFork(Effect.logInfo("auto updater disabled, app-update.yml is missing"))

  // The update main staged for the next start; stored before in the updater's settings file.
  const ready = builtin.storage.store("ready", {
    schema: Schema.NullOr(Schema.Struct({ version: Schema.String })),
    initial: null,
    from: { settings: "ready", file: "opencode.updater" },
  })

  // Opt-out preference: check for updates at launch and every 10 minutes. Networks that block the update service
  // would otherwise see a failed connection every 10 minutes; the menu and Settings still check on request.
  const autoCheck = ctx.storage.store("autoCheck", {
    schema: Schema.Boolean,
    initial: true,
  })

  // A downloaded update always installs when the app quits, so every computer moves to the
  // new release without extra steps. Older builds stored this as false; force it back on.
  const installOnQuit = ctx.storage.store("installOnQuit", {
    schema: Schema.Boolean,
    initial: true,
  })

  installOnQuit.set(true)

  const publishPreferences = { changed: () => {} }

  // electron-updater loads only in packaged builds with a feed, after the first window is up.
  const platform = enabled
    ? await import("./platform").then((module) =>
        runPromise(
          module.make(build.channel, {
            installOnQuit: true,
            onQuitPendingChanged: () => publishPreferences.changed(),
          }),
        ),
      )
    : undefined

  if (ctx.signal.aborted) return
  const scope = Scope.makeUnsafe()
  ctx.onCleanup(() => runPromise(Scope.close(scope, Exit.void)))
  const publish = { changed: () => {} }

  const preferences = ctx.provide(UpdaterPreferences, {
    state: () => ({
      autoCheck: autoCheck.value,
      installOnQuit: true,
      pendingQuitInstall: platform?.isPendingQuitInstall() ?? false,
    }),
    setAutoCheck: (value) => {
      autoCheck.set(value)
      preferences.changed()
    },
    setInstallOnQuit: () => {
      installOnQuit.set(true)
      platform?.setInstallOnQuit(true)
      preferences.changed()
    },
  })

  publishPreferences.changed = () => preferences.changed()

  const updater = await runPromise(
    make({
      currentVersion: build.version,
      platform,
      automaticChecks: () => autoCheck.value,
      // The updater stays active through the handoff, so a failed install returns to a state the user can retry.
      restart: (handoff) =>
        Effect.tryPromise({
          try: () => lifecycle.restart(() => runPromise(handoff)),
          catch: (error) => error,
        }),
      persistence: {
        get: Effect.sync(() => ready.value ?? undefined),
        set: (value) => Effect.sync(() => ready.set(value)),
        clear: Effect.sync(() => ready.set(null)),
      },
      changed: () => publish.changed(),
    }).pipe(Scope.provide(scope)),
  )

  const provider = ctx.provide(Updater, {
    state: () => updater.state(),
    check: () => runPromise(updater.check),
    install: () => runPromise(updater.install),
  })

  publish.changed = () => provider.changed()

  // The admin panel "Actualizar" button updates /status.update_at. When it changes, every
  // open app checks for the new release at once and starts downloading it in the background.
  const ACCOUNT_API = "https://craftcode-account-api-production.bddjf00.workers.dev"
  let lastUpdateAt: number | undefined

  const checkAdminUpdate = async () => {
    try {
      const response = await fetch(`${ACCOUNT_API}/status`, { cache: "no-store" })

      if (!response.ok) return
      // SAFETY: `/status` returns a JSON object; `update_at` is coerced and checked with Number.isFinite below.
      const data = (await response.json()) as { update_at?: unknown }
      const value = Number(data?.update_at ?? 0)

      if (!Number.isFinite(value)) return

      if (lastUpdateAt === undefined) {
        lastUpdateAt = value

        return
      }

      if (value <= lastUpdateAt) return
      lastUpdateAt = value
      runFork(Effect.logInfo("admin update signal received", { update_at: value }))
      await runPromise(updater.check).catch(() => {})
    } catch {
      // Network errors keep the current state; the next poll tries again.
    }
  }

  const adminUpdateTimer = setInterval(() => void checkAdminUpdate(), 30_000)
  ctx.onCleanup(() => clearInterval(adminUpdateTimer))
  void checkAdminUpdate()

  const show = Effect.gen(function* () {
    const state = yield* updater.check

    if (state.status === "error") {
      yield* promise(() =>
        dialog.showMessageBox({
          type: "error",
          message: ctx.t("dialog.checkFailed.message"),
          title: ctx.t("dialog.checkFailed.title"),
        }),
      )

      return
    }

    if (state.status === "up-to-date") {
      yield* promise(() =>
        dialog.showMessageBox({
          type: "info",
          message: ctx.t("dialog.upToDate.message"),
          title: ctx.t("dialog.upToDate.title"),
        }),
      )

      return
    }

    if (state.status !== "ready") return

    const response = yield* promise(() =>
      dialog.showMessageBox({
        type: "info",
        message: ctx.t("dialog.ready.message", { version: state.version }),
        title: ctx.t("dialog.ready.title"),
        buttons: [ctx.t("dialog.restart"), ctx.t("dialog.later")],
        defaultId: 0,
        cancelId: 1,
      }),
    )

    // A failed install returns the updater to ready, so the user can retry from the menu.
    if (response.response === 0)
      yield* updater.install.pipe(
        Effect.catch((error) => Effect.logWarning("update install failed", { message: error.message })),
      )
  })

  ctx.add(
    MenubarItem,
    (): MenubarItem => ({
      menu: "app",
      id: "check",
      label: ctx.t("menu.check"),
      after: "about",
      enabled: () => enabled,
      run(window) {
        // Beta builds check in the focused window, which reports the result in-app.
        if (build.channel !== "beta") return void runFork(show)

        if (window) provider.emit("check", null, window.id)
      },
    }),
  )
}

function promise<A>(evaluate: () => Promise<A>) {
  return Effect.tryPromise(evaluate).pipe(Effect.orDie)
}

export default setup
