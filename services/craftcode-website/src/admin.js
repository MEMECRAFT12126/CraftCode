import "./style.css"
import "./dashboard.css"
import { initTurnstile } from "./turnstile.js"

const API = __ACCOUNT_API_URL__
const TOKEN_KEY = "craftcode_admin_token"

const loginView = document.querySelector("#admin-login")
const loginForm = document.querySelector("#admin-login-form")
const emailInput = document.querySelector("#admin-email")
const passwordInput = document.querySelector("#admin-password")
const loginError = document.querySelector("#admin-login-error")
const panel = document.querySelector("#admin-panel")
const userLabel = document.querySelector("#admin-user")
const logoutButton = document.querySelector("#admin-logout")
const statusMessage = document.querySelector("#admin-status")
const stateBadge = document.querySelector("#admin-state-badge")
const stateText = document.querySelector("#admin-state-text")
const form = document.querySelector("#admin-form")
const maintenanceInput = document.querySelector("#admin-maintenance")
const messageInput = document.querySelector("#admin-message")
const saveButton = document.querySelector("#admin-save")
const updateButton = document.querySelector("#admin-update-button")
const updateStatus = document.querySelector("#admin-update-status")
const announceInput = document.querySelector("#admin-announce-message")
const announceButton = document.querySelector("#admin-announce-button")
const announceLast = document.querySelector("#admin-announce-last")
const announceStatus = document.querySelector("#admin-announce-status")
const turnstileBox = document.querySelector("#turnstile-container")
const tabButtons = Array.from(document.querySelectorAll("[data-admin-tab]"))
const tabPanels = Array.from(document.querySelectorAll("[data-admin-panel]"))
const statsHost = document.querySelector("#admin-stats")
const seriesHost = document.querySelector("#admin-series")
const plansHost = document.querySelector("#admin-plans-list")
const planForm = document.querySelector("#admin-plan-form")
const planFormTitle = document.querySelector("#admin-plan-form-title")
const planCancel = document.querySelector("#admin-plan-cancel")
const planError = document.querySelector("#admin-plan-error")
const accountsHost = document.querySelector("#admin-accounts-list")
const accountsStatus = document.querySelector("#admin-accounts-status")
const accountsSummary = document.querySelector("#admin-accounts-summary")
const accountSearch = document.querySelector("#admin-account-search")
const accountPlanFilter = document.querySelector("#admin-account-plan-filter")
const statsRefresh = document.querySelector("#admin-stats-refresh")
const usageSeriesHost = document.querySelector("#admin-usage-series")
const announcementsHost = document.querySelector("#admin-announcements-list")
const announcementsStatus = document.querySelector("#admin-announcements-status")
const announcementsRefresh = document.querySelector("#admin-announce-refresh")
const promotionsHost = document.querySelector("#admin-promotions-list")
const promotionsStatus = document.querySelector("#admin-promotions-status")
const promotionsFilter = document.querySelector("#admin-promotions-filter")
const promotionsRefresh = document.querySelector("#admin-promotions-refresh")
const leaderboardHost = document.querySelector("#admin-leaderboard-list")
const leaderboardStatus = document.querySelector("#admin-leaderboard-status")
const leaderboardRefresh = document.querySelector("#admin-leaderboard-refresh")
const resellersHost = document.querySelector("#admin-resellers-list")
const resellersStatus = document.querySelector("#admin-resellers-status")
const resellerForm = document.querySelector("#admin-reseller-form")
const resellerFormTitle = document.querySelector("#admin-reseller-form-title")
const resellerCancel = document.querySelector("#admin-reseller-cancel")
const resellerError = document.querySelector("#admin-reseller-error")
const resellersRefresh = document.querySelector("#admin-resellers-refresh")
const cloudStatsHost = document.querySelector("#admin-cloud-stats")
const cloudTeamsHost = document.querySelector("#admin-cloud-teams")
const cloudSessionsHost = document.querySelector("#admin-cloud-sessions")
const cloudStatus = document.querySelector("#admin-cloud-status")
const cloudRefresh = document.querySelector("#admin-cloud-refresh")
let resetTurnstile = () => {}
let turnstileToken = ""
let plans = []
let accounts = []
let resellers = []
let accountQuery = ""
let accountPlanFilterValue = ""
let promotionStatusFilter = ""
let supportsAnnouncementHistory = null
let accountTimer

let token = sessionStorage.getItem(TOKEN_KEY) || localStorage.getItem("craftcode_token")

async function api(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  })
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    const error = new Error(data?.message ?? data?.error ?? `HTTP ${response.status}`)
    error.status = response.status
    error.code = data?.code
    throw error
  }
  return data
}

function handleSessionError(error) {
  if (error.status !== 401 && error.status !== 403) return false
  token = null
  sessionStorage.removeItem(TOKEN_KEY)
  showLogin(error.status === 403 ? "Esta cuenta no tiene permisos de administrador." : "La sesión expiró. Vuelve a entrar.")
  return true
}

function setStatus(text) {
  statusMessage.textContent = text ?? ""
}

function showLogin(message) {
  panel.hidden = true
  loginView.hidden = false
  loginError.textContent = message ?? ""
  loginError.hidden = !message
}

function showPanel() {
  loginView.hidden = true
  panel.hidden = false
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char])
}

function formatNumber(value) {
  return new Intl.NumberFormat("es-ES").format(Number(value ?? 0))
}

function formatHours(seconds) {
  const hours = Number(seconds ?? 0) / 3600
  return hours.toLocaleString("es-ES", { maximumFractionDigits: 1 }) + " h"
}

function formatPrice(cents) {
  return (Number(cents ?? 0) / 100).toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " €"
}

function formatDaily(seconds) {
  if (!Number.isFinite(Number(seconds)) || Number(seconds) <= 0) return "Ilimitado"
  return (Number(seconds) / 3600).toLocaleString("es-ES", { maximumFractionDigits: 1 }) + " h/día"
}

function formatDate(ms) {
  if (!ms) return "Sin caducidad"
  return new Date(ms).toLocaleDateString("es-ES")
}

function renderState(status) {
  const active = status?.maintenance === true
  stateBadge.textContent = active ? "En mantenimiento" : "Activo"
  stateBadge.classList.toggle("is-paused", active)
  stateText.textContent = active
    ? "CraftCode está pausado para todos los usuarios."
    : "CraftCode funciona con normalidad."
  maintenanceInput.checked = active
  messageInput.value = status?.message ?? ""
  const announcement = status?.announcement
  announceLast.textContent = announcement
    ? `Último mensaje enviado: «${announcement.message}» (${new Date(announcement.created_at).toLocaleString("es-ES")}).`
    : "Todavía no has enviado ningún mensaje."
}

async function loadStatus() {
  setStatus("Cargando estado…")
  try {
    const status = await api("/admin/status")
    renderState(status)
    setStatus("")
    return true
  } catch (error) {
    if (handleSessionError(error)) return false
    setStatus(`No se pudo cargar el estado: ${error.message}`)
    return false
  }
}

async function loadStats() {
  if (!statsHost) return
  statsHost.innerHTML = '<p class="admin-muted">Cargando contadores…</p>'
  try {
    const stats = await api("/admin/stats")
    supportsAnnouncementHistory = stats?.announcements_total !== undefined
    const hasValue = (value) => value !== undefined && value !== null
    const downloadSeries = stats?.downloads?.series ?? []
    const hasUsageSeries = !!stats?.usage && Array.isArray(stats.usage.series)
    const usageRaw = hasUsageSeries ? stats.usage.series : []
    const downloads14 = downloadSeries.reduce((sum, item) => sum + Number(item.count ?? 0), 0)
    const usage14 = usageRaw.reduce((sum, item) => sum + Number(item.seconds ?? 0), 0)
    const cards = [
      ["Usuarios totales", formatNumber(stats?.users?.total), "blue"],
      ["Nuevos hoy", formatNumber(stats?.users?.today), "green"],
      ["Activos hoy", formatNumber(stats?.active_today), "green"],
      ["Descargas totales", formatNumber(stats?.downloads?.total), "blue"],
      ["Descargas (14 días)", formatNumber(downloads14), "violet"],
      ["Descargas hoy", formatNumber(stats?.downloads?.today), "violet"],
      ["Uso total (14 días)", hasUsageSeries ? formatHours(usage14) : "—", "violet"],
      ["Uso hoy", formatHours(stats?.usage_seconds_today), "blue"],
      ["Cuentas Pro", formatNumber(stats?.premium_accounts), "amber"],
      ["Promociones pendientes", hasValue(stats?.promotions?.pending) ? formatNumber(stats.promotions.pending) : "—", "amber"],
      ["Sesiones activas", hasValue(stats?.active_sessions) ? formatNumber(stats.active_sessions) : "—", "green"],
      ["Dispositivos", hasValue(stats?.devices_total) ? formatNumber(stats.devices_total) : "—", "blue"],
      ["Avisos enviados", hasValue(stats?.announcements_total) ? formatNumber(stats.announcements_total) : "—", "pink"],
    ]
    statsHost.innerHTML = cards
      .map(([label, value, tone]) => `<div class="admin-stat" data-tone="${esc(tone)}"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`)
      .join("")
    renderSeries(downloadSeries)
    if (!hasUsageSeries) {
      if (usageSeriesHost) usageSeriesHost.innerHTML = '<p class="admin-muted">La API conectada todavía no envía el desglose diario de uso.</p>'
    } else {
      const usage = stats.usage.series.map((item) => ({
        day: item.day,
        count: Math.round((Number(item.seconds ?? 0) / 3600) * 10) / 10,
      }))
      renderSeries(usage, usageSeriesHost, "h de uso")
    }
  } catch (error) {
    if (handleSessionError(error)) return
    statsHost.innerHTML = `<p class="admin-muted">No se pudieron cargar los contadores: ${esc(error.message)}</p>`
  }
}

function renderSeries(series, host = seriesHost, unit = "descargas") {
  if (!host) return
  if (series.length === 0) {
    host.innerHTML = '<p class="admin-muted">Todavía no hay datos en este periodo.</p>'
    return
  }
  const max = Math.max(1, ...series.map((item) => Number(item.count)))
  host.innerHTML = series
    .map((item) => {
      const height = Math.round((Number(item.count) / max) * 100)
      const [, month, day] = String(item.day).split("-")
      return `<div class="admin-series-col" title="${esc(item.day)}: ${esc(item.count)} ${esc(unit)}">
        <span class="admin-series-value">${esc(item.count)}</span>
        <div class="admin-series-bar"><i style="height:${height}%"></i></div>
        <span class="admin-series-day">${esc(day)}/${esc(month)}</span>
      </div>`
    })
    .join("")
}

async function loadPlans() {
  if (!plansHost) return
  try {
    const data = await api("/admin/plans")
    plans = data?.plans ?? []
    renderAccountPlanFilter()
    if (plans.length === 0) {
      plansHost.innerHTML = '<p class="admin-muted">Todavía no hay planes.</p>'
      return
    }
    plansHost.innerHTML = `<table class="admin-table">
      <thead><tr><th>Plan</th><th>Precio</th><th>Límite diario</th><th>Visible</th><th>Acciones</th></tr></thead>
      <tbody>${plans
        .map(
          (plan) => `<tr>
            <td><strong>${esc(plan.name)}</strong><code>${esc(plan.id)}</code><br /><small>${esc(plan.description ?? "")}</small></td>
            <td>${esc(formatPrice(plan.price_cents))}/mes</td>
            <td>${esc(formatDaily(plan.daily_seconds))}</td>
            <td>${plan.active ? "Sí" : "No"}</td>
            <td class="admin-actions">
              <button class="button button-quiet button-compact" type="button" data-plan-edit="${esc(plan.id)}">Editar</button>
              ${
                plan.id === "basico"
                  ? ""
                  : `<button class="button button-quiet button-compact admin-danger" type="button" data-plan-delete="${esc(plan.id)}">Borrar</button>`
              }
            </td>
          </tr>`,
        )
        .join("")}</tbody></table>`
  } catch (error) {
    if (handleSessionError(error)) return
    plansHost.innerHTML = `<p class="admin-muted">No se pudieron cargar los planes: ${esc(error.message)}</p>`
  }
}

function resetPlanForm() {
  if (!planForm) return
  planForm.reset()
  planForm.elements.original_id.value = ""
  planForm.elements.id.disabled = false
  planForm.elements.active.checked = true
  if (planFormTitle) planFormTitle.textContent = "Nuevo plan"
  if (planCancel) planCancel.hidden = true
  if (planError) planError.hidden = true
}

function editPlan(id) {
  const plan = plans.find((item) => item.id === id)
  if (!plan || !planForm) return
  planForm.elements.original_id.value = plan.id
  planForm.elements.id.value = plan.id
  planForm.elements.id.disabled = true
  planForm.elements.name.value = plan.name
  planForm.elements.price_cents.value = plan.price_cents
  planForm.elements.hours.value = Number(plan.daily_seconds) / 3600
  planForm.elements.description.value = plan.description ?? ""
  planForm.elements.active.checked = Boolean(plan.active)
  if (planFormTitle) planFormTitle.textContent = `Editar plan: ${plan.name}`
  if (planCancel) planCancel.hidden = false
  if (planError) planError.hidden = true
  planForm.scrollIntoView({ behavior: "smooth", block: "nearest" })
}

async function deletePlan(id) {
  const plan = plans.find((item) => item.id === id)
  if (!plan) return
  if (!confirm(`¿Borrar el plan ${plan.name}? Las cuentas con ese plan vuelven al plan Básico.`)) return
  try {
    await api(`/admin/plans/${encodeURIComponent(id)}`, { method: "DELETE" })
    setStatus(`Plan ${plan.name} borrado.`)
    await loadPlans()
    await loadAccounts()
  } catch (error) {
    if (handleSessionError(error)) return
    setStatus(`No se pudo borrar el plan: ${error.message}`)
  }
}

async function loadAccounts() {
  if (!accountsHost) return
  accountsHost.innerHTML = '<p class="admin-muted">Cargando cuentas…</p>'
  try {
    const query = accountQuery.trim()
    const data = await api(`/admin/accounts${query ? `?q=${encodeURIComponent(query)}` : ""}`)
    const all = data?.accounts ?? []
    const premiumCount = all.filter((item) => !item.is_admin && item.plan_id && item.plan_id !== "basico").length
    const adminCount = all.filter((item) => item.is_admin).length
    accounts = all.filter((item) => {
      if (!accountPlanFilterValue) return true
      if (accountPlanFilterValue === "admin") return item.is_admin === true
      return item.plan_id === accountPlanFilterValue
    })
    if (accountsSummary) {
      accountsSummary.textContent = `${all.length} cuentas · ${premiumCount} con plan de pago · ${adminCount} administradores${accountPlanFilterValue ? ` · mostrando ${accounts.length}` : ""}`
    }
    if (accounts.length === 0) {
      accountsHost.innerHTML = `<p class="admin-muted">${query || accountPlanFilterValue ? "Ninguna cuenta coincide con los filtros." : "Todavía no hay cuentas registradas."}</p>`
      return
    }
    accountsHost.innerHTML = `<table class="admin-table">
      <thead><tr><th>Cuenta</th><th>Plan actual</th><th>Asignar plan</th><th>Caduca el</th><th></th></tr></thead>
      <tbody>${accounts
        .map((account) => {
          const options = plans
            .map((plan) => `<option value="${esc(plan.id)}" ${plan.id === account.plan_id ? "selected" : ""}>${esc(plan.name)}</option>`)
            .join("")
          const expiryDate = account.expires_at ? new Date(account.expires_at).toISOString().slice(0, 10) : ""
          const expired = account.plan_expired ? " · caducado" : ""
          return `<tr data-account-row="${esc(account.id)}">
            <td><strong>${esc(account.email)}</strong><br /><small>${account.is_admin ? "Administrador · sin límite" : `Alta ${esc(formatDate(account.created_at))}`}</small></td>
            <td>${esc(account.is_admin ? "Administrador" : account.plan_name)}<br /><small>${esc(account.is_admin ? "Sin límite diario" : `${formatDaily(account.daily_seconds)} · ${formatDate(account.expires_at)}${expired}`)}</small></td>
            <td><select aria-label="Plan para ${esc(account.email)}">${options}</select></td>
            <td><input type="date" aria-label="Caducidad para ${esc(account.email)}" value="${esc(expiryDate)}" /></td>
            <td class="admin-actions"><button class="button button-primary button-compact" type="button" data-account-save="${esc(account.id)}">Aplicar</button><button class="button button-quiet button-compact" type="button" data-account-logout="${esc(account.id)}">Cerrar sesiones</button></td>
          </tr>`
        })
        .join("")}</tbody></table>`
    if (accountsStatus) accountsStatus.textContent = ""
  } catch (error) {
    if (handleSessionError(error)) return
    accountsHost.innerHTML = `<p class="admin-muted">No se pudieron cargar las cuentas: ${esc(error.message)}</p>`
  }
}

async function saveAccount(row, button) {
  const id = button.dataset.accountSave
  const select = row.querySelector("select")
  const dateInput = row.querySelector('input[type="date"]')
  const planId = select?.value ?? "basico"
  const rawDate = dateInput?.value ?? ""
  let expiresAt = null
  if (rawDate) {
    const parsed = new Date(`${rawDate}T23:59:59`).getTime()
    if (!Number.isFinite(parsed)) {
      if (accountsStatus) accountsStatus.textContent = "Fecha no válida."
      return
    }
    expiresAt = parsed
  }
  button.disabled = true
  if (accountsStatus) accountsStatus.textContent = "Guardando plan…"
  try {
    await api(`/admin/accounts/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify({ plan_id: planId === "basico" ? null : planId, expires_at: expiresAt }),
    })
    if (accountsStatus) accountsStatus.textContent = "Plan guardado."
    await loadAccounts()
    await loadStats()
  } catch (error) {
    if (handleSessionError(error)) return
    if (accountsStatus) accountsStatus.textContent = `No se pudo guardar el plan: ${error.message}`
  } finally {
    button.disabled = false
  }
}

function resellerErrorMessage(error) {
  const messages = {
    reseller_taken: "Ese usuario o correo ya está en uso.",
    invalid_username: "El usuario debe tener 3 a 32 caracteres: letras, números, puntos, guiones o guiones bajos.",
    invalid_email: "El correo no parece válido.",
    invalid_name: "Escribe un nombre para el reseller.",
    password_too_short: "La contraseña debe tener al menos 8 caracteres.",
    password_too_long: "La contraseña es demasiado larga.",
    password_weak: "La contraseña debe incluir al menos una letra y un número.",
    password_required: "Escribe una contraseña para el reseller.",
  }
  return messages[error.code] ?? error.message
}

function showResellerError(message) {
  if (!resellerError) return
  resellerError.textContent = message ?? ""
  resellerError.hidden = !message
}

async function loadResellers() {
  if (!resellersHost) return
  if (resellersStatus) resellersStatus.textContent = "Cargando equipo…"
  try {
    const data = await api("/admin/resellers")
    resellers = data?.resellers ?? []
    if (resellers.length === 0) {
      resellersHost.innerHTML = '<p class="admin-muted">Todavía no hay resellers. Crea el primero con el formulario de abajo.</p>'
      if (resellersStatus) resellersStatus.textContent = ""
      return
    }
    resellersHost.innerHTML = `<table class="admin-table">
      <thead><tr><th>Reseller</th><th>Estado</th><th>Licencias</th><th>Usuarios</th><th>Último acceso</th><th>Acciones</th></tr></thead>
      <tbody>${resellers
        .map(
          (item) => `<tr>
            <td><strong>${esc(item.name)}</strong><br /><small>@${esc(item.username)} · ${esc(item.email)}</small></td>
            <td><span class="admin-pill is-${item.active ? "approved" : "rejected"}">${item.active ? "Activo" : "Inactivo"}</span></td>
            <td>${formatNumber(item.licenses_count)}</td>
            <td>${formatNumber(item.users_count)}</td>
            <td>${item.last_login_at ? esc(new Date(item.last_login_at).toLocaleString("es-ES")) : "Nunca"}</td>
            <td class="admin-actions">
              <button class="button button-quiet button-compact" type="button" data-reseller-edit="${esc(item.id)}">Editar</button>
              <button class="button button-quiet button-compact ${item.active ? "admin-danger" : ""}" type="button" data-reseller-toggle="${item.active ? "off" : "on"}" data-reseller-id="${esc(item.id)}">${item.active ? "Desactivar" : "Reactivar"}</button>
            </td>
          </tr>`,
        )
        .join("")}</tbody></table>`
    if (resellersStatus) resellersStatus.textContent = `${resellers.length} ${resellers.length === 1 ? "reseller" : "resellers"}.`
  } catch (error) {
    if (handleSessionError(error)) return
    resellersHost.innerHTML = `<p class="admin-muted">No se pudo cargar el equipo: ${esc(resellerErrorMessage(error))}</p>`
  }
}

function resetResellerForm() {
  if (!resellerForm) return
  resellerForm.reset()
  resellerForm.elements.original_id.value = ""
  resellerForm.elements.active.checked = true
  resellerForm.elements.password.placeholder = "Mínimo 8, letra y número"
  if (resellerFormTitle) resellerFormTitle.textContent = "Nuevo reseller"
  if (resellerCancel) resellerCancel.hidden = true
  showResellerError("")
}

function editReseller(id) {
  const item = resellers.find((reseller) => reseller.id === id)
  if (!item || !resellerForm) return
  resellerForm.elements.original_id.value = item.id
  resellerForm.elements.name.value = item.name
  resellerForm.elements.username.value = item.username
  resellerForm.elements.email.value = item.email
  resellerForm.elements.password.value = ""
  resellerForm.elements.password.placeholder = "Dejar vacío para no cambiar"
  resellerForm.elements.active.checked = Boolean(item.active)
  if (resellerFormTitle) resellerFormTitle.textContent = `Editar reseller: ${item.name}`
  if (resellerCancel) resellerCancel.hidden = false
  showResellerError("")
  resellerForm.scrollIntoView({ behavior: "smooth", block: "nearest" })
}

async function toggleReseller(id, activate, button) {
  if (!id) return
  button.disabled = true
  try {
    if (activate) {
      await api(`/admin/resellers/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ active: true }) })
      setStatus("Reseller reactivado.")
    } else {
      if (!confirm("¿Desactivar este reseller? Se cerrarán sus sesiones y no podrá entrar al panel.")) return
      await api(`/admin/resellers/${encodeURIComponent(id)}`, { method: "DELETE" })
      setStatus("Reseller desactivado.")
    }
    await loadResellers()
  } catch (error) {
    if (handleSessionError(error)) return
    setStatus(`No se pudo actualizar el reseller: ${resellerErrorMessage(error)}`)
  } finally {
    button.disabled = false
  }
}

function formatBytes(value) {
  const bytes = Number(value ?? 0)
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB"
  const mb = bytes / (1024 * 1024)
  if (mb >= 1024) return (mb / 1024).toLocaleString("es-ES", { maximumFractionDigits: 2 }) + " GB"
  return mb.toLocaleString("es-ES", { maximumFractionDigits: mb >= 10 ? 1 : 2 }) + " MB"
}

async function loadCloud() {
  if (!cloudStatsHost) return
  if (cloudStatus) cloudStatus.textContent = "Cargando la nube…"
  cloudStatsHost.innerHTML = '<p class="admin-muted">Cargando la nube…</p>'
  try {
    const data = await api("/admin/cloud")
    const storage = data?.storage ?? {}
    const totals = data?.totals ?? {}
    const teams = data?.teams ?? []
    const sessions = data?.sessions ?? []
    const cards = [
      ["Almacenamiento D1 usado", formatBytes(storage.d1_bytes), "blue"],
      ["Almacenamiento D1 libre", formatBytes(storage.d1_remaining_bytes), "green"],
      ["Datos de sesiones (nube)", formatBytes(storage.cloud_message_bytes), "violet"],
      ["Sesiones nuestras", formatNumber(totals.own_sessions), "blue"],
      ["Datos de nuestras sesiones", formatBytes(totals.own_bytes), "violet"],
      ["Sesiones en equipos", formatNumber(totals.team_sessions), "amber"],
      ["Datos compartidos en equipos", formatBytes(totals.team_bytes), "amber"],
      ["Equipos", formatNumber(totals.teams), "green"],
      ["Usuarios", formatNumber(totals.users), "blue"],
      ["Dispositivos", formatNumber(totals.devices), "blue"],
      ["Sesiones sincronizadas", formatNumber(totals.sessions), "pink"],
      ["Mensajes sincronizados", formatNumber(totals.messages), "pink"],
      ["Cuota gratis por usuario", formatBytes(storage.cloud_free_bytes), "green"],
      ["Cuota gratis por equipo", formatBytes(storage.team_free_bytes) + " · " + formatNumber(storage.team_max_members) + " personas", "green"],
    ]
    cloudStatsHost.innerHTML = cards
      .map(([label, value, tone]) => '<div class="admin-stat" data-tone="' + esc(tone) + '"><span>' + esc(label) + '</span><strong>' + esc(value) + '</strong></div>')
      .join("")
    if (cloudTeamsHost) {
      if (teams.length === 0) {
        cloudTeamsHost.innerHTML = '<p class="admin-muted">Todavía no hay equipos creados.</p>'
      } else {
        const rows = teams
          .map((team) => {
            const members = team.members
              .map((m) => esc(m.email) + (m.role === "owner" ? " (dueño)" : " (miembro)"))
              .join("<br />")
            const created = team.created_at ? esc(new Date(team.created_at).toLocaleString("es-ES")) : "—"
            return (
              "<tr><td><strong>" + esc(team.name) + "</strong></td><td>" + esc(team.owner_email) + "</td><td>" + members +
              "</td><td>" + formatNumber(team.sessions) + "</td><td>" + esc(formatBytes(team.used_bytes)) + " / " +
              esc(formatBytes(team.limit_bytes)) + "</td><td>" + created + "</td></tr>"
            )
          })
          .join("")
        cloudTeamsHost.innerHTML =
          '<table class="admin-table"><thead><tr><th>Equipo</th><th>Dueño</th><th>Miembros</th><th>Sesiones</th><th>Nube usada</th><th>Creado</th></tr></thead><tbody>' +
          rows +
          "</tbody></table>"
      }
    }
    if (cloudSessionsHost) {
      if (sessions.length === 0) {
        cloudSessionsHost.innerHTML = '<p class="admin-muted">Todavía no hay sesiones en la nube.</p>'
      } else {
        const rows = sessions
          .map((item) => {
            const updated = item.time_updated ? esc(new Date(item.time_updated).toLocaleString("es-ES")) : "—"
            return (
              "<tr><td><strong>" + esc(item.title || "Sesión sin título") + "</strong><br /><small>" + esc(item.directory || item.session_id) +
              "</small></td><td>" + esc(item.owner_email || "—") + "</td><td>" + esc(item.device_name || item.device_id) +
              "</td><td>" + formatNumber(item.messages) + "</td><td>" + esc(formatBytes(item.bytes)) + "</td><td>" +
              (item.team_id ? "Sí" : "No") + "</td><td>" + updated + "</td></tr>"
            )
          })
          .join("")
        cloudSessionsHost.innerHTML =
          '<table class="admin-table"><thead><tr><th>Sesión</th><th>Dueño</th><th>Dispositivo</th><th>Mensajes</th><th>Tamaño</th><th>En equipo</th><th>Actualizada</th></tr></thead><tbody>' +
          rows +
          "</tbody></table>"
      }
    }
    if (cloudStatus) cloudStatus.textContent = ""
  } catch (error) {
    if (handleSessionError(error)) return
    if (cloudStatus) cloudStatus.textContent = "No se pudo cargar la nube: " + error.message
    cloudStatsHost.innerHTML = '<p class="admin-muted">No se pudo cargar la nube.</p>'
  }
}

function setTab(name) {
  tabButtons.forEach((button) => {
    const on = button.dataset.adminTab === name
    button.classList.toggle("is-active", on)
    button.setAttribute("aria-selected", on ? "true" : "false")
  })
  tabPanels.forEach((tabPanel) => {
    tabPanel.hidden = tabPanel.dataset.adminPanel !== name
  })
  if (name === "overview") void loadStats()
  if (name === "state") void loadAnnouncements()
  if (name === "plans") void loadPlans()
  if (name === "accounts") {
    renderAccountPlanFilter()
    void loadAccounts()
  }
  if (name === "promotions") void loadPromotions()
  if (name === "leaderboard") void loadLeaderboard()
  if (name === "team") void loadResellers()
  if (name === "cloud") void loadCloud()
}

async function enterPanel(email) {
  userLabel.textContent = email ? `Sesión iniciada como ${email}.` : ""
  showPanel()
  resetPlanForm()
  setTab("overview")
  await loadStatus()
  await Promise.all([loadStats(), loadPlans(), loadAccounts()])
}

function renderAccountPlanFilter() {
  if (!accountPlanFilter) return
  const options = ['<option value="">Todos los planes</option>']
  for (const plan of plans) options.push(`<option value="${esc(plan.id)}">${esc(plan.name)}</option>`)
  options.push('<option value="admin">Administrador</option>')
  accountPlanFilter.innerHTML = options.join("")
  const valid =
    accountPlanFilterValue === "" ||
    accountPlanFilterValue === "admin" ||
    plans.some((plan) => plan.id === accountPlanFilterValue)
  accountPlanFilterValue = valid ? accountPlanFilterValue : ""
  accountPlanFilter.value = accountPlanFilterValue
}

async function loadAnnouncements() {
  if (!announcementsHost) return
  if (supportsAnnouncementHistory === false) {
    announcementsHost.innerHTML = '<p class="admin-muted">La API conectada todavía no ofrece el historial de avisos.</p>'
    return
  }
  announcementsHost.innerHTML = '<p class="admin-muted">Cargando historial…</p>'
  try {
    const data = await api("/admin/announcements")
    const items = data?.announcements ?? []
    if (items.length === 0) {
      announcementsHost.innerHTML = '<p class="admin-muted">No hay mensajes enviados todavía.</p>'
      return
    }
    announcementsHost.innerHTML = items
      .map(
        (item) => `<div class="admin-feed-item">
          <div><strong>${esc(item.message)}</strong><br /><small>${esc(new Date(item.created_at).toLocaleString("es-ES"))} · #${esc(item.id)}</small></div>
          <button class="button button-quiet button-compact admin-danger" type="button" data-announce-delete="${esc(item.id)}">Borrar</button>
        </div>`,
      )
      .join("")
    if (announcementsStatus) announcementsStatus.textContent = ""
  } catch (error) {
    if (handleSessionError(error)) return
    if (error.status === 404) {
      supportsAnnouncementHistory = false
      announcementsHost.innerHTML = '<p class="admin-muted">La API conectada todavía no ofrece el historial de avisos.</p>'
      return
    }
    announcementsHost.innerHTML = `<p class="admin-muted">No se pudo cargar el historial: ${esc(error.message)}</p>`
  }
}

async function deleteAnnouncement(id, button) {
  if (!confirm("¿Borrar este mensaje? Si era el último, las apps dejarán de mostrarlo.")) return
  button.disabled = true
  try {
    await api(`/admin/announcements/${encodeURIComponent(id)}`, { method: "DELETE" })
    if (announcementsStatus) announcementsStatus.textContent = "Mensaje borrado."
    await loadAnnouncements()
    await loadStatus()
    await loadStats()
  } catch (error) {
    if (handleSessionError(error)) return
    if (announcementsStatus) announcementsStatus.textContent = `No se pudo borrar: ${error.message}`
  } finally {
    button.disabled = false
  }
}

async function loadPromotions() {
  if (!promotionsHost) return
  if (promotionsStatus) promotionsStatus.textContent = "Cargando promociones…"
  try {
    const data = await api("/admin/promotions")
    const all = data?.promotions ?? []
    const rows = promotionStatusFilter ? all.filter((item) => item.status === promotionStatusFilter) : all
    if (rows.length === 0) {
      promotionsHost.innerHTML = `<p class="admin-muted">${promotionStatusFilter ? "No hay promociones con ese estado." : "Todavía no hay promociones."}</p>`
      if (promotionsStatus) promotionsStatus.textContent = ""
      return
    }
    const statusLabel = { pending: "Pendiente", approved: "Aprobada", rejected: "Rechazada" }
    const placementLabel = { web: "Web", app: "App", both: "Web y app" }
    promotionsHost.innerHTML = `<table class="admin-table">
      <thead><tr><th>Anunciante / contacto</th><th>Promoción</th><th>Dónde</th><th>Plan</th><th>Estado</th><th>Fecha</th><th>Acciones</th></tr></thead>
      <tbody>${rows
        .map((item) => {
          const status = ["pending", "approved", "rejected"].includes(item.status) ? item.status : "pending"
          return `<tr>
            <td><strong>${esc(item.advertiser)}</strong><br /><small>${esc(item.email)}</small></td>
            <td><strong>${esc(item.title)}</strong><br /><small>${esc(item.description)}</small><br /><a href="${esc(item.url)}" target="_blank" rel="noopener">Abrir enlace ↗</a></td>
            <td>${esc(placementLabel[item.placement] ?? item.placement)}</td>
            <td>${esc(item.plan)}</td>
            <td><span class="admin-pill is-${status}">${esc(statusLabel[status])}</span></td>
            <td>${esc(new Date(item.created_at).toLocaleDateString("es-ES"))}</td>
            <td class="admin-actions">
              ${status !== "approved" ? `<button class="button button-primary button-compact" type="button" data-promotion-action="approved" data-promotion-id="${esc(item.id)}">Aprobar</button>` : ""}
              ${status !== "rejected" ? `<button class="button button-quiet button-compact admin-danger" type="button" data-promotion-action="rejected" data-promotion-id="${esc(item.id)}">Rechazar</button>` : ""}
              ${status !== "pending" ? `<button class="button button-quiet button-compact" type="button" data-promotion-action="pending" data-promotion-id="${esc(item.id)}">Pendiente</button>` : ""}
            </td>
          </tr>`
        })
        .join("")}</tbody></table>`
    if (promotionsStatus) promotionsStatus.textContent = `${rows.length} de ${all.length} promociones.`
  } catch (error) {
    if (handleSessionError(error)) return
    promotionsHost.innerHTML = `<p class="admin-muted">No se pudieron cargar las promociones: ${esc(error.message)}</p>`
  }
}

async function reviewPromotion(id, status, button) {
  button.disabled = true
  if (promotionsStatus) promotionsStatus.textContent = "Guardando estado…"
  try {
    await api(`/admin/promotions/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify({ status }) })
    if (promotionsStatus) promotionsStatus.textContent = "Estado actualizado."
    await loadPromotions()
    await loadStats()
  } catch (error) {
    if (handleSessionError(error)) return
    if (promotionsStatus) promotionsStatus.textContent = `No se pudo actualizar: ${error.message}`
  } finally {
    button.disabled = false
  }
}

async function loadLeaderboard() {
  if (!leaderboardHost) return
  if (leaderboardStatus) leaderboardStatus.textContent = "Cargando ranking…"
  try {
    const data = await api("/leaderboard")
    const users = data?.users ?? []
    if (users.length === 0) {
      leaderboardHost.innerHTML = '<p class="admin-muted">Todavía no hay actividad en el ranking.</p>'
      if (leaderboardStatus) leaderboardStatus.textContent = ""
      return
    }
    leaderboardHost.innerHTML = `<table class="admin-table">
      <thead><tr><th>#</th><th>Nombre</th><th>Nivel</th><th>XP</th><th>Mensajes</th></tr></thead>
      <tbody>${users
        .map(
          (item) => `<tr>
            <td>${esc(item.rank)}</td>
            <td><strong>${esc(item.name || "Sin nombre")}</strong></td>
            <td>${esc(item.level)}</td>
            <td>${formatNumber(item.xp)}</td>
            <td>${formatNumber(item.messages)}</td>
          </tr>`,
        )
        .join("")}</tbody></table>`
    if (leaderboardStatus) leaderboardStatus.textContent = ""
  } catch (error) {
    if (handleSessionError(error)) return
    leaderboardHost.innerHTML = `<p class="admin-muted">No se pudo cargar el ranking: ${esc(error.message)}</p>`
  }
}

async function logoutAccount(id, button) {
  if (!confirm("¿Cerrar todas las sesiones de esta cuenta? Tendrá que iniciar sesión de nuevo.")) return
  button.disabled = true
  if (accountsStatus) accountsStatus.textContent = "Cerrando sesiones…"
  try {
    const data = await api(`/admin/accounts/${encodeURIComponent(id)}/logout`, { method: "POST" })
    if (accountsStatus) accountsStatus.textContent = `Sesiones cerradas: ${data?.revoked ?? 0}.`
    await loadStats()
  } catch (error) {
    if (handleSessionError(error)) return
    if (accountsStatus) accountsStatus.textContent = `No se pudieron cerrar las sesiones: ${error.message}`
  } finally {
    button.disabled = false
  }
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault()
  loginError.hidden = true
  loginError.textContent = ""
  const email = emailInput.value.trim()
  const password = passwordInput.value
  if (!email || !password) {
    loginError.textContent = "Escribe tu correo o usuario y tu contraseña."
    loginError.hidden = false
    return
  }
  const submit = document.querySelector("#admin-login-submit")
  submit.disabled = true
  try {
    const data = await api("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, turnstileToken }),
    })
    token = data.token
    sessionStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem("craftcode_last_email", email)
    passwordInput.value = ""
    await enterPanel(data.user?.email ?? email)
  } catch (error) {
    loginError.textContent =
      error.code === "captcha_required"
        ? "Confirma que no eres un robot antes de continuar."
        : error.status === 401
          ? "Correo, usuario o contraseña incorrectos."
          : error.status === 429
            ? "Demasiados intentos. Espera unos minutos y vuelve a probar."
            : "No se pudo iniciar sesión. Inténtalo de nuevo."
    loginError.hidden = false
    resetTurnstile()
  } finally {
    submit.disabled = false
  }
})

form.addEventListener("submit", async (event) => {
  event.preventDefault()
  saveButton.disabled = true
  setStatus("Guardando…")
  try {
    const status = await api("/admin/status", {
      method: "PUT",
      body: JSON.stringify({ maintenance: maintenanceInput.checked, message: messageInput.value }),
    })
    renderState(status)
    setStatus(status.maintenance ? "Mantenimiento activado para todos los usuarios." : "Mantenimiento desactivado. CraftCode vuelve a funcionar.")
  } catch (error) {
    if (handleSessionError(error)) return
    setStatus(`No se pudo guardar: ${error.message}`)
  } finally {
    saveButton.disabled = false
  }
})

announceButton?.addEventListener("click", async () => {
  const message = announceInput.value.trim()
  if (!message) {
    announceStatus.textContent = "Escribe un mensaje antes de enviarlo."
    return
  }
  announceButton.disabled = true
  announceStatus.textContent = "Enviando mensaje…"
  try {
    const data = await api("/admin/announce", { method: "POST", body: JSON.stringify({ message }) })
    const announcement = data?.announcement
    const when = announcement?.created_at ? new Date(announcement.created_at).toLocaleTimeString("es-ES") : "ahora"
    announceInput.value = ""
    supportsAnnouncementHistory = null
    announceStatus.textContent = `Mensaje enviado a todos los usuarios: «${announcement?.message ?? message}» (${when}).`
    announceLast.textContent = announcement
      ? `Último mensaje enviado: «${announcement.message}» (${new Date(announcement.created_at).toLocaleString("es-ES")}).`
      : announceLast.textContent
    void loadAnnouncements()
    void loadStats()
  } catch (error) {
    if (handleSessionError(error)) return
    announceStatus.textContent = `No se pudo enviar el mensaje: ${error.message}`
  } finally {
    announceButton.disabled = false
  }
})

updateButton?.addEventListener("click", async () => {
  updateButton.disabled = true
  updateStatus.textContent = "Enviando actualización…"
  try {
    const status = await api("/admin/update", { method: "POST" })
    const when = status?.update_at ? new Date(status.update_at).toLocaleString("es-ES") : "ahora"
    updateStatus.textContent = `Actualización enviada a todas las computadoras (${when}). Las apps abiertas buscarán y descargarán la nueva versión en menos de un minuto.`
  } catch (error) {
    if (handleSessionError(error)) return
    updateStatus.textContent = `No se pudo enviar la actualización: ${error.message}`
  } finally {
    updateButton.disabled = false
  }
})

tabButtons.forEach((button) => button.addEventListener("click", () => setTab(button.dataset.adminTab)))
cloudRefresh?.addEventListener("click", () => void loadCloud())

plansHost?.addEventListener("click", (event) => {
  const edit = event.target.closest("[data-plan-edit]")
  if (edit) {
    editPlan(edit.dataset.planEdit)
    return
  }
  const remove = event.target.closest("[data-plan-delete]")
  if (remove) void deletePlan(remove.dataset.planDelete)
})

planForm?.addEventListener("submit", async (event) => {
  event.preventDefault()
  if (planError) planError.hidden = true
  const original = String(planForm.elements.original_id.value ?? "")
  const name = String(planForm.elements.name.value ?? "").trim()
  if (!name) {
    showPlanError("Escribe un nombre para el plan.")
    return
  }
  const hours = Number(planForm.elements.hours.value || 0)
  if (!Number.isFinite(hours) || hours < 0) {
    showPlanError("Las horas al día deben ser 0 o más.")
    return
  }
  const payload = {
    id: String(planForm.elements.id.value ?? "").trim(),
    name,
    price_cents: Math.max(0, Math.round(Number(planForm.elements.price_cents.value || 0))),
    daily_seconds: Math.round(hours * 3600),
    description: String(planForm.elements.description.value ?? "").trim(),
    active: planForm.elements.active.checked,
  }
  const submit = planForm.querySelector('button[type="submit"]')
  if (submit) submit.disabled = true
  try {
    await api(original ? `/admin/plans/${encodeURIComponent(original)}` : "/admin/plans", {
      method: original ? "PATCH" : "POST",
      body: JSON.stringify(payload),
    })
    setStatus(original ? `Plan ${name} actualizado.` : `Plan ${name} creado.`)
    resetPlanForm()
    await loadPlans()
    await loadAccounts()
  } catch (error) {
    if (handleSessionError(error)) return
    showPlanError(error.message)
  } finally {
    if (submit) submit.disabled = false
  }
})

function showPlanError(message) {
  if (!planError) return
  planError.textContent = message
  planError.hidden = !message
}

planCancel?.addEventListener("click", resetPlanForm)

resellersHost?.addEventListener("click", (event) => {
  const edit = event.target.closest("[data-reseller-edit]")
  if (edit) {
    editReseller(edit.dataset.resellerEdit)
    return
  }
  const toggle = event.target.closest("[data-reseller-toggle]")
  if (toggle) void toggleReseller(toggle.dataset.resellerId, toggle.dataset.resellerToggle === "on", toggle)
})

resellerForm?.addEventListener("submit", async (event) => {
  event.preventDefault()
  showResellerError("")
  const original = String(resellerForm.elements.original_id.value ?? "")
  const name = String(resellerForm.elements.name.value ?? "").trim()
  const username = String(resellerForm.elements.username.value ?? "").trim().toLowerCase()
  const email = String(resellerForm.elements.email.value ?? "").trim().toLowerCase()
  const password = String(resellerForm.elements.password.value ?? "")
  if (!name) {
    showResellerError("Escribe un nombre para el reseller.")
    return
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) {
    showResellerError("El usuario debe tener 3 a 32 caracteres: letras, números, puntos, guiones o guiones bajos.")
    return
  }
  if (!email) {
    showResellerError("Escribe un correo para el reseller.")
    return
  }
  if (!original && !password) {
    showResellerError("Escribe una contraseña para el reseller.")
    return
  }
  if (password && (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password))) {
    showResellerError("La contraseña debe tener al menos 8 caracteres e incluir una letra y un número.")
    return
  }
  const payload = { name, username, email, active: resellerForm.elements.active.checked }
  if (password) payload.password = password
  const submit = resellerForm.querySelector('button[type="submit"]')
  if (submit) submit.disabled = true
  try {
    await api(original ? `/admin/resellers/${encodeURIComponent(original)}` : "/admin/resellers", {
      method: original ? "PATCH" : "POST",
      body: JSON.stringify(payload),
    })
    setStatus(original ? `Reseller ${name} actualizado.` : `Reseller ${name} creado.`)
    resetResellerForm()
    await loadResellers()
  } catch (error) {
    if (handleSessionError(error)) return
    showResellerError(resellerErrorMessage(error))
  } finally {
    if (submit) submit.disabled = false
  }
})

resellerCancel?.addEventListener("click", resetResellerForm)
resellersRefresh?.addEventListener("click", () => void loadResellers())

accountsHost?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-account-save]")
  if (!button) return
  const row = button.closest("tr")
  if (row) void saveAccount(row, button)
})

accountSearch?.addEventListener("input", () => {
  accountQuery = accountSearch.value
  clearTimeout(accountTimer)
  accountTimer = setTimeout(() => void loadAccounts(), 250)
})

accountPlanFilter?.addEventListener("change", () => {
  accountPlanFilterValue = accountPlanFilter.value
  void loadAccounts()
})

statsRefresh?.addEventListener("click", () => void loadStats())
announcementsRefresh?.addEventListener("click", () => void loadAnnouncements())
promotionsRefresh?.addEventListener("click", () => void loadPromotions())
leaderboardRefresh?.addEventListener("click", () => void loadLeaderboard())

promotionsFilter?.addEventListener("change", () => {
  promotionStatusFilter = promotionsFilter.value
  void loadPromotions()
})

announcementsHost?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-announce-delete]")
  if (button) void deleteAnnouncement(button.dataset.announceDelete, button)
})

promotionsHost?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-promotion-action]")
  if (button) void reviewPromotion(button.dataset.promotionId, button.dataset.promotionAction, button)
})

accountsHost?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-account-logout]")
  if (button) void logoutAccount(button.dataset.accountLogout, button)
})

logoutButton.addEventListener("click", () => {
  token = null
  sessionStorage.removeItem(TOKEN_KEY)
  setStatus("")
  showLogin()
})

if (!emailInput.value) emailInput.value = localStorage.getItem("craftcode_last_email") ?? ""

void api("/auth/providers")
  .then((data) => {
    if (data?.turnstileSiteKey && turnstileBox) {
      resetTurnstile = initTurnstile(turnstileBox, data.turnstileSiteKey, (token) => {
        turnstileToken = token
      })
    }
  })
  .catch(() => {})

if (token) {
  void (async () => {
    showPanel()
    setTab("overview")
    const ok = await loadStatus()
    if (ok) {
      try {
        const me = await api("/auth/me")
        userLabel.textContent = `Sesión iniciada como ${me.user.email}.`
      } catch {
        // The status request already proved the session; the email label is optional.
      }
      await Promise.all([loadStats(), loadPlans(), loadAccounts()])
    }
  })()
} else {
  showLogin()
}
