import { For, Show, createSignal, onMount } from "solid-js"
import { Button } from "@opencode/ui/button"
import { SettingsList } from "@/settings/list"
import { SettingsRow } from "@/settings/row"
import {
  account,
  AccountRequestError,
  type AccountCloud,
  type AccountTeam,
  type CloudSession,
  type TeamMessage,
  type TeamSession,
} from "@/account/service"

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0 MB"
  const mb = value / (1024 * 1024)

  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`

  if (mb >= 10) return `${mb.toFixed(0)} MB`

  return `${mb.toFixed(1)} MB`
}

function errorText(error: Error): string {
  if (error instanceof AccountRequestError) {
    switch (error.code) {
      case "team_exists":
        return "Ya perteneces a un equipo. Sal del actual para crear otro."
      case "team_not_found":
        return "Todavía no tienes un equipo."
      case "not_team_owner":
        return "Solo el dueño del equipo puede hacer eso."
      case "team_full":
        return "El equipo ya está completo (máximo 4 personas)."
      case "account_not_found":
        return "No existe una cuenta de CraftCode con ese correo."
      case "account_in_team":
        return "Esa cuenta ya está en otro equipo."
      case "already_member":
        return "Esa cuenta ya está en tu equipo."
      case "invalid_name":
        return "Escribe un nombre de equipo de 1 a 60 caracteres."
      case "invalid_email":
        return "Escribe un correo válido."
      case "cloud_full":
        return "Tu nube gratuita está llena. Borra sesiones antiguas para liberar espacio."
      case "team_cloud_full":
        return "La nube del equipo está llena."
      case "session_not_found":
        return "Esa sesión ya no está en la nube."
      case "maintenance":
        return "CraftCode está en mantenimiento. Prueba en unos minutos."
      case "unauthorized":
        return "Tu sesión caducó. Vuelve a iniciar sesión."
      default:
        return error.message || "No se pudo completar la acción."
    }
  }

  return error.message || "No se pudo conectar con la nube."
}

const sessionKey = (item: { deviceId: string; sessionId: string }) => `${item.deviceId}::${item.sessionId}`

/** Nube gratuita y limitada de CraftCode + equipo de hasta 4 personas. */
export function CloudTeamSection() {
  const [loading, setLoading] = createSignal(true)
  const [busy, setBusy] = createSignal("")
  const [error, setError] = createSignal("")
  const [notice, setNotice] = createSignal("")
  const [cloud, setCloud] = createSignal<AccountCloud | null>(null)
  const [team, setTeam] = createSignal<AccountTeam | null>(null)
  const [sessions, setSessions] = createSignal<CloudSession[]>([])
  const [newTeamName, setNewTeamName] = createSignal("")
  const [renameValue, setRenameValue] = createSignal("")
  const [memberEmail, setMemberEmail] = createSignal("")
  const [openSession, setOpenSession] = createSignal<string | null>(null)
  const [messages, setMessages] = createSignal<TeamMessage[]>([])
  const [reply, setReply] = createSignal("")
  const [messagesLoading, setMessagesLoading] = createSignal(false)

  async function reload(silent = false) {
    if (!silent) setLoading(true)

    try {
      const [cloudInfo, cloudSessions, teamInfo] = await Promise.all([
        account.cloud(),
        account.cloudSessions(),
        account.team(),
      ])

      setCloud(cloudInfo)
      setSessions(cloudSessions)
      setTeam(teamInfo)
      setRenameValue(teamInfo?.name ?? "")
      setError("")
    } catch (err) {
      setError(errorText(err instanceof Error ? err : new Error(String(err))))
    } finally {
      setLoading(false)
    }
  }

  async function run(label: string, action: () => Promise<void>, success?: string) {
    if (busy()) return
    setBusy(label)
    setError("")
    setNotice("")

    try {
      await action()

      if (success) setNotice(success)
      await reload(true)
    } catch (err) {
      setError(errorText(err instanceof Error ? err : new Error(String(err))))
    } finally {
      setBusy("")
    }
  }

  onMount(() => void reload())

  const members = () => team()?.members ?? []
  const isOwner = () => team()?.viewerRole === "owner"
  const me = () => account.state.user?.id ?? ""

  async function toggleMessages(item: TeamSession) {
    const key = sessionKey(item)

    if (openSession() === key) {
      setOpenSession(null)
      setMessages([])
      setReply("")

      return
    }

    setOpenSession(key)
    setMessages([])
    setMessagesLoading(true)
    setError("")

    try {
      const list = await account.teamMessages(item.deviceId, item.sessionId)
      setMessages(list)
    } catch (err) {
      setError(errorText(err instanceof Error ? err : new Error(String(err))))
      setOpenSession(null)
    } finally {
      setMessagesLoading(false)
    }
  }

  async function sendReply(item: TeamSession) {
    const text = reply().trim()

    if (!text || busy()) return
    setBusy("send")
    setError("")
    setNotice("")

    try {
      await account.sendTeamMessage(item.deviceId, item.sessionId, text)
      setReply("")
      setNotice("Mensaje enviado al equipo. La app que tenga la sesión abierta lo recibirá en unos segundos.")
    } catch (err) {
      setError(errorText(err instanceof Error ? err : new Error(String(err))))
    } finally {
      setBusy("")
    }
  }

  const statusLine = () => {
    const info = cloud()

    if (!info) return "Cargando tu nube…"

    return `${formatBytes(info.usedBytes)} de ${formatBytes(info.limitBytes)} usados · ${info.sessions} sesiones · ${info.messages} mensajes`
  }

  return (
    <SettingsList>
      <SettingsRow
        title="Nube CraftCode (gratuita y limitada)"
        description={statusLine()}
      >
        <Button variant="ghost" onClick={() => void reload()} disabled={loading() || busy() !== ""}>
          {loading() ? "Cargando…" : "Actualizar"}
        </Button>
      </SettingsRow>

      <Show when={cloud()}>
        {(info) => (
          <div class="cloud-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(info().percent)}>
            <div class="cloud-meter-fill" style={{ width: `${Math.min(100, Math.max(0, info().percent))}%` }} />
            <span class="cloud-meter-label">{info().percent.toFixed(1)}% de tu nube</span>
          </div>
        )}
      </Show>

      <SettingsRow
        title="Equipo (hasta 4 personas)"
        description={
          team()
            ? `${team()!.name} · ${members().length}/${team()!.maxMembers} miembros · nube del equipo: ${formatBytes(team()!.usedBytes)} de ${formatBytes(team()!.limitBytes)}`
            : "Crea un equipo para compartir sesiones de tu nube y colaborar entre 1 y 4 personas en el mismo proyecto."
        }
      >
        <span class="settings-account-muted">{team() ? (isOwner() ? "Eres el dueño" : "Eres miembro") : "Sin equipo"}</span>
      </SettingsRow>

      <Show when={!team()}>
        <form
          class="settings-account-form cloud-form"
          onSubmit={(event) => {
            event.preventDefault()
            const name = newTeamName().trim()

            if (!name) return
            void run("create", async () => {
              const created = await account.createTeam(name)
              setTeam(created)
              setRenameValue(created?.name ?? name)
              setNewTeamName("")
            }, "Equipo creado. Ahora añade hasta 3 miembros con su correo.")
          }}
        >
          <input
            class="settings-input"
            type="text"
            placeholder="Nombre del equipo (ej. Proyecto CraftCode)"
            aria-label="Nombre del equipo"
            value={newTeamName()}
            onInput={(event) => setNewTeamName(event.currentTarget.value)}
            disabled={busy() !== ""}
          />
          <Button type="submit" variant="contrast" disabled={busy() !== "" || newTeamName().trim().length === 0}>
            {busy() === "create" ? "Creando…" : "Crear equipo"}
          </Button>
        </form>
      </Show>

      <Show when={team()}>
        {(current) => (
          <>
            <div class="cloud-block">
              <div class="cloud-block-title">Miembros del equipo</div>
              <For each={members()}>
                {(member) => (
                  <div class="cloud-item">
                    <div class="cloud-item-main">
                      <strong>{member.email}</strong>
                      <span class="settings-account-muted">
                        {member.role === "owner" ? "Dueño" : "Miembro"}
                        {member.userId === me() ? " · tú" : ""}
                      </span>
                    </div>
                    <Show when={(isOwner() && member.role !== "owner") || member.userId === me()}>
                      <Button
                        variant="ghost"
                        disabled={busy() !== ""}
                        onClick={() =>
                          void run(
                            `remove:${member.userId}`,
                            async () => {
                              const next = await account.removeTeamMember(member.userId)
                              setTeam(next)
                            },
                            member.userId === me()
                              ? current().viewerRole === "owner"
                                ? "Saliste del equipo. Como eras el dueño, el equipo se eliminó."
                                : "Saliste del equipo."
                              : "Miembro quitado del equipo.",
                          )
                        }
                      >
                        {member.userId === me() ? "Salir del equipo" : "Quitar"}
                      </Button>
                    </Show>
                  </div>
                )}
              </For>
              <Show when={isOwner()}>
                <form
                  class="settings-account-form cloud-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const email = memberEmail().trim()

                    if (!email) return
                    void run("add-member", async () => {
                      const next = await account.addTeamMember(email)
                      setTeam(next)
                      setMemberEmail("")
                    }, "Miembro añadido al equipo.")
                  }}
                >
                  <input
                    class="settings-input"
                    type="email"
                    placeholder="Correo de la persona a invitar"
                    aria-label="Correo del nuevo miembro"
                    value={memberEmail()}
                    onInput={(event) => setMemberEmail(event.currentTarget.value)}
                    disabled={busy() !== "" || members().length >= current().maxMembers}
                  />
                  <Button
                    type="submit"
                    variant="contrast"
                    disabled={busy() !== "" || memberEmail().trim().length === 0 || members().length >= current().maxMembers}
                  >
                    {busy() === "add-member" ? "Añadiendo…" : members().length >= current().maxMembers ? "Equipo completo" : "Añadir miembro"}
                  </Button>
                </form>
                <p class="settings-account-muted">
                  La persona debe tener cuenta de CraftCode con ese correo. El equipo admite {current().maxMembers} personas como máximo.
                </p>
              </Show>
            </div>

            <Show when={isOwner()}>
              <div class="cloud-block">
                <div class="cloud-block-title">Ajustes del equipo</div>
                <form
                  class="settings-account-form cloud-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const name = renameValue().trim()

                    if (!name) return
                    void run("rename", async () => {
                      const next = await account.renameTeam(name)
                      setTeam(next)
                    }, "Nombre del equipo actualizado.")
                  }}
                >
                  <input
                    class="settings-input"
                    type="text"
                    aria-label="Nombre del equipo"
                    value={renameValue()}
                    onInput={(event) => setRenameValue(event.currentTarget.value)}
                    disabled={busy() !== ""}
                  />
                  <Button type="submit" variant="ghost" disabled={busy() !== "" || renameValue().trim().length === 0}>
                    {busy() === "rename" ? "Guardando…" : "Renombrar"}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy() !== ""}
                    onClick={() =>
                      void run("delete-team", async () => {
                        await account.deleteTeam()
                        setTeam(null)
                      }, "Equipo eliminado. Las sesiones siguen en tu nube.")
                    }
                  >
                    {busy() === "delete-team" ? "Eliminando…" : "Eliminar equipo"}
                  </Button>
                </form>
              </div>
            </Show>

            <div class="cloud-block">
              <div class="cloud-block-title">Sesiones compartidas con el equipo</div>
              <Show
                when={current().sessions.length > 0}
                fallback={<p class="settings-account-muted">Aún no hay sesiones compartidas. Comparte una desde «Mis sesiones en la nube».</p>}
              >
                <For each={current().sessions}>
                  {(item) => (
                    <div class="cloud-session">
                      <div class="cloud-item">
                        <div class="cloud-item-main">
                          <strong>{item.title || "Sesión sin título"}</strong>
                          <span class="settings-account-muted">
                            {item.messageCount} mensajes · {formatBytes(item.bytes)} · de {item.ownerEmail || item.sharedByEmail || "un miembro"}
                          </span>
                        </div>
                        <Button variant="ghost" onClick={() => void toggleMessages(item)}>
                          {openSession() === sessionKey(item) ? "Cerrar" : "Abrir"}
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={busy() !== ""}
                          onClick={() =>
                            void run(
                              `unshare:${sessionKey(item)}`,
                              async () => {
                                const next = await account.unshareTeamSession(item.deviceId, item.sessionId)
                                setTeam(next)

                                if (openSession() === sessionKey(item)) setOpenSession(null)
                              },
                              "Sesión quitada del equipo.",
                            )
                          }
                        >
                          Quitar
                        </Button>
                      </div>
                      <Show when={openSession() === sessionKey(item)}>
                        <div class="cloud-messages">
                          <Show when={messagesLoading()}>
                            <span class="settings-account-muted">Cargando mensajes…</span>
                          </Show>
                          <Show when={!messagesLoading() && messages().length === 0}>
                            <span class="settings-account-muted">Esta sesión aún no tiene mensajes en la nube.</span>
                          </Show>
                          <For each={messages().slice(-60)}>
                            {(message) => (
                              <div class={`cloud-message cloud-message-${message.role}`}>
                                <span class="cloud-message-role">{message.role === "user" ? "Tú / equipo" : message.role}</span>
                                <span class="cloud-message-text">{message.text || "(sin texto)"}</span>
                              </div>
                            )}
                          </For>
                          <form
                            class="settings-account-form cloud-form"
                            onSubmit={(event) => {
                              event.preventDefault()
                              void sendReply(item)
                            }}
                          >
                            <input
                              class="settings-input"
                              type="text"
                              placeholder="Escribe una instrucción para esta sesión…"
                              aria-label="Mensaje para el equipo"
                              value={reply()}
                              onInput={(event) => setReply(event.currentTarget.value)}
                              disabled={busy() !== ""}
                            />
                            <Button type="submit" variant="contrast" disabled={busy() !== "" || reply().trim().length === 0}>
                              {busy() === "send" ? "Enviando…" : "Enviar al equipo"}
                            </Button>
                          </form>
                        </div>
                      </Show>
                    </div>
                  )}
                </For>
              </Show>
            </div>
          </>
        )}
      </Show>

      <div class="cloud-block">
        <div class="cloud-block-title">Mis sesiones en la nube</div>
        <Show
          when={sessions().length > 0}
          fallback={<p class="settings-account-muted">Todavía no hay sesiones sincronizadas en tu nube. Activa la sincronización para subirlas.</p>}
        >
          <For each={sessions().slice(0, 100)}>
            {(item) => (
              <div class="cloud-item">
                <div class="cloud-item-main">
                  <strong>{item.title || "Sesión sin título"}</strong>
                  <span class="settings-account-muted">
                    {item.messages} mensajes · {formatBytes(item.bytes)}
                    {item.deviceName ? ` · ${item.deviceName}` : ""}
                    {item.shared ? " · compartida con tu equipo" : ""}
                  </span>
                </div>
                <Show
                  when={team()}
                  fallback={<span class="settings-account-muted">Crea un equipo para compartirla</span>}
                >
                  <Button
                    variant="ghost"
                    disabled={busy() !== ""}
                    onClick={() =>
                      void run(
                        `share:${sessionKey(item)}`,
                        async () => {
                          const next = item.shared
                            ? await account.unshareTeamSession(item.deviceId, item.sessionId)
                            : await account.shareTeamSession(item.deviceId, item.sessionId)

                          setTeam(next)
                        },
                        item.shared ? "Sesión quitada del equipo." : "Sesión compartida con el equipo.",
                      )
                    }
                  >
                    {item.shared ? "Dejar de compartir" : "Compartir con el equipo"}
                  </Button>
                </Show>
              </div>
            )}
          </For>
        </Show>
      </div>

      <Show when={notice()}>
        <div class="settings-account-success" role="status">
          {notice()}
        </div>
      </Show>
      <Show when={error()}>
        <div class="settings-account-error" role="alert">
          {error()}
        </div>
      </Show>
    </SettingsList>
  )
}
