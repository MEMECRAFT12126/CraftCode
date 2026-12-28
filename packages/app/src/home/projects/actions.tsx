import { Schema } from "effect"
import { useLocation } from "@solidjs/router"
import { useQueryClient } from "@tanstack/solid-query"
import type { SessionInfo } from "@opencode/client/promise"
import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogFooter, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { displayName } from "@opencode/ui/project-avatar"
import { toaster } from "@opencode/ui/toast"
import { createSignal, onCleanup, Show, untrack } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import { ServerConnection } from "@/runtime/server/registry"
import { isServerUnauthorized } from "@/runtime/server/health-machine"
import { useGlobal } from "@/runtime/server/runtime"
import { useSettingsSurface } from "@/settings/surface"
import { errorMessage } from "@/shell/layout/helpers"
import { showToast } from "@/shell/notifications/toast"
import type { LocalProject } from "@/shell/state/layout"
import { createProjectSessionActions } from "@/shell/tabs/project-sessions"
import { notifySessionTabsRemoved } from "@/shell/titlebar/session-events"
import { projectSessionDirectories } from "@/home/sessions/queries"
import { listAllSessions } from "@/session/list"
import { sessionTreeIDs } from "@/session/requests/session-request-tree"
import {
  INITIAL_PROJECT_IMPORT_STATE,
  selectProjectImporting,
  transitionProjectImport,
  type ProjectImportEffect,
  type ProjectImportEvent,
  type ProjectImportTarget,
} from "./import-machine"
import { useRevealProject } from "./reveal"

export function createProjectActions() {
  const platform = usePlatform()

  const location = useLocation()

  const dialog = useDialog()

  const language = useLanguage()

  const settings = useSettingsSurface()

  const global = useGlobal()

  const sessions = createProjectSessionActions()

  const revealProject = useRevealProject()

  function editServer(conn: ServerConnection.Http, onSave?: (saved: ServerConnection.Http) => void) {
    void import("@/servers/connect/dialog").then(({ DialogServer }) => {
      void dialog.show(() => <DialogServer mode="edit" server={conn} onSave={onSave} />)
    })
  }

  // Resume the requested action with the saved connection after an expired HTTP pairing or plugin sign-in.
  function authenticate(conn: ServerConnection.Any, onConnected?: (conn: ServerConnection.Any) => void) {
    if (conn.type !== "http" || !isServerUnauthorized(global.servers.health[ServerConnection.key(conn)]))
      return ServerConnection.authenticate(conn, () => onConnected?.(conn))
    editServer(conn, onConnected)

    return true
  }

  const directories = (project: LocalProject) => [project.worktree, ...(project.sandboxes ?? [])]

  const currentPath = () => location.pathname + location.search
  const [importState, setImportState] = createSignal(INITIAL_PROJECT_IMPORT_STATE)
  let pendingToast: number | undefined

  const dispatchImport = (event: ProjectImportEvent) => {
    const previous = untrack(importState)
    const next = transitionProjectImport(previous, event)

    if (next.state !== previous) setImportState(next.state)
    next.effects.forEach((effect) =>
      Promise.try(() => runImport(effect)).catch((cause: unknown) => console.error("[project.import]", cause)),
    )
  }

  function runImport(effect: ProjectImportEffect) {
    if (effect.type === "picker.open") {
      // Keep only the file: the picker releases its read access once the callback returns, not after the upload.
      let picked: File | undefined

      if (!platform.openAttachmentPickerDialog)
        return dispatchImport({ type: "picker.closed", attempt: effect.attempt, file: undefined })
      void platform
        .openAttachmentPickerDialog(
          { title: language.t("command.session.import"), accept: ["application/json"], extensions: ["json"] },
          async (file) => {
            picked = file
          },
        )
        .then(
          () => dispatchImport({ type: "picker.closed", attempt: effect.attempt, file: picked }),
          (cause: unknown) => dispatchImport({ type: "picker.failed", attempt: effect.attempt, cause }),
        )

      return
    }

    if (effect.type === "upload.start") {
      void upload(effect.target, effect.file).then(
        (session) =>
          dispatchImport({
            type: "import.succeeded",
            attempt: effect.attempt,
            target: effect.target,
            session,
            currentPath: untrack(currentPath),
          }),
        (cause: unknown) => dispatchImport({ type: "import.failed", attempt: effect.attempt, cause }),
      )

      return
    }

    if (effect.type === "toast.pending.show") {
      pendingToast = showToast({
        variant: "loading",
        title: language.t("toast.session.import.pending"),
        persistent: true,
      })

      return
    }

    if (effect.type === "toast.pending.dismiss") {
      if (pendingToast !== undefined) toaster.dismiss(pendingToast)
      pendingToast = undefined

      return
    }

    if (effect.type === "toast.failed")
      return showToast({
        title: language.t("common.requestFailed"),
        description: errorMessage(effect.cause, language.t("common.requestFailed")),
      })

    if (effect.type === "session.open")
      return sessions.openProjectSession(effect.target.conn, effect.target.worktree, effect.session)
    untrack(() => global.serverCtx(ServerConnection.key(effect.target.conn)))?.data.session.remember(effect.session)
  }

  async function upload(target: ProjectImportTarget, file: File) {
    const data = await Schema.decodeUnknownPromise(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)))(
      await file.text(),
    )

    const ctx = untrack(() => global.serverCtx(ServerConnection.key(target.conn)))

    if (!ctx) throw new Error(language.t("common.requestFailed"))
    const api = ctx.sdk.api.experimental.session

    // SAFETY: the import endpoint validates the transcript, including exports written by earlier releases.
    return api.import({ ...data, location: { directory: target.worktree } } as Parameters<typeof api.import>[0])
  }

  onCleanup(() => dispatchImport({ type: "disposed" }))

  function DeleteProjectSessionsDialog(props: { server: ServerConnection.Any; project: LocalProject }) {
    const id = ServerConnection.key(props.server)
    const directories = projectSessionDirectories(props.project)
    const queryClient = useQueryClient()

    const [state, setState] = createSignal<{
      status: "loading" | "ready" | "failed"
      sessions: SessionInfo[]
      error?: unknown
    }>({ status: "loading", sessions: [] })

    const [deleting, setDeleting] = createSignal(false)
    let active = true

    onCleanup(() => {
      active = false
    })

    async function load() {
      setState({ status: "loading", sessions: [] })
      const ctx = untrack(() => global.serverCtx(id))

      if (!ctx) {
        if (active) setState({ status: "failed", sessions: [] })

        return
      }

      try {
        const pages = await Promise.all(
          directories.map((directory) =>
            listAllSessions(ctx.sdk.api.session, { directory, parentID: null, order: "desc" }),
          ),
        )

        if (!active) return
        setState({
          status: "ready",
          sessions: [...new Map(pages.flat().map((session) => [session.id, session] as const)).values()],
        })
      } catch (error) {
        if (active) setState({ status: "failed", sessions: [], error })
      }
    }

    void load()

    const description = () => {
      const current = state()

      if (current.status === "loading") return language.t("home.project.deleteSessions.loading")

      if (current.status === "failed")
        return current.error
          ? errorMessage(current.error, language.t("home.project.deleteSessions.loadFailed"))
          : language.t("home.project.deleteSessions.loadFailed")

      if (current.sessions.length === 0) return language.t("home.project.deleteSessions.empty")

      return language.plural("home.project.deleteSessions.confirm", current.sessions.length, {
        name: displayName(props.project),
      })
    }

    async function confirm() {
      const current = state()
      const ctx = untrack(() => global.serverCtx(id))

      if (!ctx || current.status !== "ready") return

      if (current.sessions.length === 0) return dialog.close()
      setDeleting(true)

      const known = ctx.data.session.list()
      const roots = current.sessions.map((session) => session.id)
      const results: PromiseSettledResult<void>[] = []

      // Bound concurrent deletes so a large project does not flood the local server.
      for (let index = 0; index < roots.length; index += 8) {
        results.push(
          ...(await Promise.allSettled(
            roots.slice(index, index + 8).map((sessionID) => ctx.data.session.remove(sessionID)),
          )),
        )
      }

      const removed = new Set<string>()
      let deleted = 0

      results.forEach((result, index) => {
        if (result.status === "rejected") return
        const sessionID = roots[index]

        if (!sessionID) return

        deleted++
        sessionTreeIDs(known, sessionID).forEach((removedID) => removed.add(removedID))
        removed.add(sessionID)
      })

      if (removed.size > 0)
        notifySessionTabsRemoved({
          server: id,
          directory: props.project.worktree,
          sessionIDs: [...removed],
        })

      queryClient.setQueryData<SessionInfo[]>(["home-sessions", props.server], (sessions) =>
        sessions?.filter((session) => !removed.has(session.id)),
      )
      void queryClient.invalidateQueries({ queryKey: ["home-sessions", props.server], exact: true })
      void queryClient.invalidateQueries({ queryKey: ["project-sessions"] })

      if (!active) return
      setDeleting(false)
      dialog.close()

      if (deleted === roots.length) {
        showToast({
          title: language.t("home.project.deleteSessions.done.title"),
          description: language.plural("home.project.deleteSessions.done", deleted, {
            name: displayName(props.project),
          }),
        })

        return
      }

      showToast({
        title: language.t("home.project.deleteSessions.failed.title"),
        description: language.t("home.project.deleteSessions.failed", { deleted, total: roots.length }),
      })
    }

    return (
      <Dialog fit>
        <DialogHeader hideClose>
          <DialogTitleGroup
            title={language.t("home.project.deleteSessions.title")}
            description={description()}
          />
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" autofocus disabled={deleting()} onClick={() => dialog.close()}>
            {language.t("common.cancel")}
          </Button>
          <Show
            when={state().status === "failed"}
            fallback={
              <Button
                variant="danger"
                disabled={deleting() || state().status !== "ready" || state().sessions.length === 0}
                onClick={() => void confirm()}
              >
                {language.t(
                  deleting()
                    ? "home.project.deleteSessions.deleting"
                    : "home.project.deleteSessions.button",
                )}
              </Button>
            }
          >
            <Button variant="neutral" onClick={() => void load()}>
              {language.t("common.retry")}
            </Button>
          </Show>
        </DialogFooter>
      </Dialog>
    )
  }

  const deleteSessions = (conn: ServerConnection.Any, project: LocalProject) => {
    void dialog.show(() => <DeleteProjectSessionsDialog server={conn} project={project} />)
  }

  return {
    authenticate,
    editServer,
    openNewSession(conn: ServerConnection.Any, directory: string) {
      if (authenticate(conn, (next) => sessions.openProjectNewSession(next, directory))) return
      sessions.openProjectNewSession(conn, directory)
    },
    canImportSession: !!platform.openAttachmentPickerDialog,
    importingSession: () => selectProjectImporting(importState()),
    importSession(conn: ServerConnection.Any, project: LocalProject) {
      dispatchImport({
        type: "import.requested",
        target: { conn, worktree: project.worktree, originPath: currentPath() },
      })
    },
    edit(conn: ServerConnection.Any, project: LocalProject) {
      settings.openProject({ server: ServerConnection.key(conn), project: project.worktree })
    },
    hasUnread(conn: ServerConnection.Any, project: LocalProject) {
      const notification = global.serverCtx(ServerConnection.key(conn))?.notification

      return !!notification && directories(project).some((directory) => notification.project.hasUnread(directory))
    },
    clearNotifications(conn: ServerConnection.Any, project: LocalProject) {
      const notification = global.serverCtx(ServerConnection.key(conn))?.notification

      directories(project).forEach((directory) => notification?.project.markViewed(directory))
    },
    deleteSessions,
    hide: (conn: ServerConnection.Any, project: LocalProject) =>
      global.serverCtx(ServerConnection.key(conn))?.projects.hide(project),
    canReveal: revealProject.available,
    reveal: revealProject.reveal,
  }
}
