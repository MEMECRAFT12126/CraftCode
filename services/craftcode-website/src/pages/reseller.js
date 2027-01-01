import "../site.js"

const API = __ACCOUNT_API_URL__
const TOKEN_KEY = "craftcode_reseller_token"

const ERROR_MESSAGES = {
  invalid_credentials: "Usuario o contraseña incorrectos.",
  rate_limited: "Demasiados intentos seguidos. Espera unos minutos.",
  unauthorized: "Tu sesión ha caducado. Vuelve a entrar.",
  reseller_taken: "Ese usuario o correo ya está en uso.",
  invalid_username: "El usuario debe tener 3 a 32 caracteres: letras, números, puntos, guiones o guiones bajos.",
  invalid_email: "El correo no parece válido.",
  password_too_short: "La contraseña debe tener al menos 8 caracteres.",
  password_too_long: "La contraseña es demasiado larga.",
  password_weak: "La contraseña debe incluir al menos una letra y un número.",
  password_required: "Escribe una contraseña.",
  invalid_count: "La cantidad debe estar entre 1 y 50.",
  invalid_max_uses: "Los usos máximos deben estar entre 1 y 1000.",
  invalid_duration: "La duración debe estar entre 1 y 3650 días.",
  invalid_expires_at: "La fecha de caducidad no es válida.",
  invalid_plan: "Elige un plan.",
  plan_not_found: "El plan ya no existe.",
  plan_inactive: "Ese plan no está disponible.",
  email_taken: "Ya existe una cuenta con ese correo.",
  license_not_found: "La licencia no existe.",
  license_used: "La licencia ya se canjeó; revócala en lugar de eliminarla.",
  user_not_found: "El usuario no existe.",
}

const state = {
  token: localStorage.getItem(TOKEN_KEY) ?? "",
  reseller: null,
  plans: [],
  licenses: [],
  users: [],
}

function $(selector) {
  return document.querySelector(selector)
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char])
}

function formatDate(ms) {
  if (!ms) return "Sin caducidad"
  return new Date(ms).toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric" })
}

function formatDateTime(ms) {
  if (!ms) return "—"
  return new Date(ms).toLocaleString("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

function errorMessage(error) {
  return ERROR_MESSAGES[error?.code] ?? error?.message ?? "Ocurrió un error. Inténtalo de nuevo."
}

function setLoginError(message) {
  const box = $("#reseller-login-error")
  if (!box) return
  box.textContent = message ?? ""
  box.hidden = !message
}

function setFormError(id, message) {
  const box = $(`#${id}`)
  if (!box) return
  box.textContent = message ?? ""
  box.hidden = !message
}

function setStatus(message) {
  const box = $("#reseller-status")
  if (box) box.textContent = message ?? ""
}

function setNotice(html) {
  const box = $("#reseller-notice")
  if (!box) return
  box.hidden = !html
  box.innerHTML = html ?? ""
}

async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { accept: "application/json" }
  if (body !== undefined) headers["content-type"] = "application/json"
  if (auth && state.token) headers.authorization = `Bearer ${state.token}`
  let response
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error("No se pudo conectar con CraftCode. Revisa tu conexión.")
  }
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearSession()
      showLogin(ERROR_MESSAGES.unauthorized)
    }
    const error = new Error(data?.error ?? `Error HTTP ${response.status}`)
    error.code = data?.code
    error.status = response.status
    throw error
  }
  return data
}

function showLogin(message) {
  const panel = $("#reseller-panel")
  const login = $("#reseller-login")
  if (panel) panel.hidden = true
  if (login) login.hidden = false
  setLoginError(message ?? "")
}

function showPanel() {
  const panel = $("#reseller-panel")
  const login = $("#reseller-login")
  if (login) login.hidden = true
  if (panel) panel.hidden = false
}

function clearSession() {
  state.token = ""
  state.reseller = null
  state.licenses = []
  state.users = []
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
    // almacenamiento no disponible
  }
}

function planLabel(id) {
  return state.plans.find((plan) => plan.id === id)?.name ?? id
}

function licenseStatus(license) {
  if (license.status === "revoked") return "revocada"
  if (license.status === "redeemed" || Number(license.uses) >= Number(license.max_uses)) return "canjeada"
  if (license.expires_at && Number(license.expires_at) <= Date.now()) return "caducada"
  return "activa"
}

function licenseStatusLabel(status) {
  return { activa: "Disponible", canjeada: "Canjeada", revocada: "Revocada", caducada: "Caducada" }[status] ?? status
}

function renderPlans() {
  const options = state.plans
    .map((plan) => `<option value="${esc(plan.id)}">${esc(plan.name)}${Number(plan.price_cents) > 0 ? ` · ${(Number(plan.price_cents) / 100).toLocaleString("es-ES", { minimumFractionDigits: 2 })} €` : ""}</option>`)
    .join("")
  for (const id of ["#reseller-license-plan", "#reseller-user-plan"]) {
    const select = $(id)
    if (!select) continue
    const current = select.value
    select.innerHTML = options || '<option value="basico">Básico</option>'
    if (state.plans.some((plan) => plan.id === current)) select.value = current
  }
}

function renderHeader() {
  const reseller = state.reseller
  const first = String(reseller?.name ?? "reseller").trim().split(/\s+/)[0] || "reseller"
  const name = $("#reseller-name")
  const role = $("#reseller-role")
  const firstName = $("#reseller-first-name")
  if (name) name.textContent = reseller?.name ?? "Reseller"
  if (role) role.textContent = `@${reseller?.username ?? "reseller"} · ${reseller?.email ?? "Panel de equipo"}`
  if (firstName) firstName.textContent = first
  if (reseller) {
    const statLicenses = $("#reseller-stat-licenses")
    const statAvailable = $("#reseller-stat-available")
    const statUsers = $("#reseller-stat-users")
    if (statLicenses) statLicenses.textContent = String(state.licenses.length)
    if (statAvailable) statAvailable.textContent = String(state.licenses.filter((license) => licenseStatus(license) === "activa").length)
    if (statUsers) statUsers.textContent = String(state.users.length)
  }
}

function renderLicenses() {
  const host = $("#reseller-licenses-list")
  if (!host) return
  if (state.licenses.length === 0) {
    host.innerHTML = '<p class="rs-muted">Todavía no has creado licencias. Crea la primera arriba.</p>'
    return
  }
  host.innerHTML = `<table class="rs-table">
    <thead><tr><th>Código</th><th>Plan</th><th>Usos</th><th>Duración</th><th>Caduca el código</th><th>Estado</th><th>Nota</th><th>Acciones</th></tr></thead>
    <tbody>${state.licenses
      .map((license) => {
        const status = licenseStatus(license)
        const actions = [
          `<button class="button button-quiet button-compact" type="button" data-license-action="copy" data-code="${esc(license.code)}">Copiar</button>`,
          status === "activa" || status === "caducada"
            ? `<button class="button button-quiet button-compact" type="button" data-license-action="revoke" data-id="${esc(license.id)}">Revocar</button>`
            : "",
          status === "revocada"
            ? `<button class="button button-quiet button-compact" type="button" data-license-action="reactivate" data-id="${esc(license.id)}">Reactivar</button>`
            : "",
          Number(license.uses) === 0
            ? `<button class="button button-quiet button-compact rs-danger" type="button" data-license-action="delete" data-id="${esc(license.id)}">Eliminar</button>`
            : "",
        ]
          .filter(Boolean)
          .join("")
        return `<tr>
          <td><code class="rs-code">${esc(license.code)}</code></td>
          <td><strong>${esc(license.plan_name ?? planLabel(license.plan_id))}</strong></td>
          <td>${esc(license.uses)} / ${license.max_uses === 0 ? "∞" : esc(license.max_uses)}</td>
          <td>${esc(license.duration_days)} días</td>
          <td>${license.expires_at ? esc(formatDate(license.expires_at)) : "Nunca"}</td>
          <td><span class="rs-pill" data-status="${status}">${esc(licenseStatusLabel(status))}</span></td>
          <td>${esc(license.note ?? "—")}</td>
          <td class="rs-actions">${actions}</td>
        </tr>`
      })
      .join("")}</tbody>
  </table>`
}

function renderUsers() {
  const host = $("#reseller-users-list")
  if (!host) return
  if (state.users.length === 0) {
    host.innerHTML = '<p class="rs-muted">Todavía no has creado usuarios. Crea el primero arriba.</p>'
    return
  }
  host.innerHTML = `<table class="rs-table">
    <thead><tr><th>Correo</th><th>Plan</th><th>Caduca el plan</th><th>Creado</th><th>Acciones</th></tr></thead>
    <tbody>${state.users
      .map((user) => {
        const options = state.plans
          .map((plan) => `<option value="${esc(plan.id)}" ${plan.id === user.plan_id ? "selected" : ""}>${esc(plan.name)}</option>`)
          .join("")
        return `<tr data-user-row="${esc(user.id)}">
          <td><strong>${esc(user.email)}</strong></td>
          <td><select class="rs-select" data-user-plan aria-label="Plan para ${esc(user.email)}">${options || `<option value="${esc(user.plan_id)}">${esc(user.plan_name)}</option>`}</select></td>
          <td>${user.expires_at ? esc(formatDate(user.expires_at)) : "Sin caducidad"}</td>
          <td>${esc(formatDateTime(user.created_at))}</td>
          <td class="rs-actions"><button class="button button-primary button-compact" type="button" data-user-action="save" data-id="${esc(user.id)}">Aplicar plan</button></td>
        </tr>`
      })
      .join("")}</tbody>
  </table>`
}

function render() {
  renderHeader()
  renderPlans()
  renderLicenses()
  renderUsers()
}

async function loadLicenses() {
  const data = await api("/reseller/licenses")
  state.licenses = data?.licenses ?? []
  renderHeader()
  renderLicenses()
}

async function loadUsers() {
  const data = await api("/reseller/users")
  state.users = data?.users ?? []
  renderHeader()
  renderUsers()
}

async function loadAll() {
  setStatus("Cargando panel…")
  try {
    const [plansData, licensesData, usersData] = await Promise.all([
      api("/plans", { auth: false }),
      api("/reseller/licenses"),
      api("/reseller/users"),
    ])
    state.plans = plansData?.plans ?? []
    state.licenses = licensesData?.licenses ?? []
    state.users = usersData?.users ?? []
    setStatus("")
    render()
  } catch (error) {
    if (!state.token) return
    setStatus(`No se pudo cargar el panel: ${errorMessage(error)}`)
  }
}

async function copyText(value, button) {
  let ok = false
  try {
    await navigator.clipboard.writeText(value)
    ok = true
  } catch {
    try {
      const area = document.createElement("textarea")
      area.value = value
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
  if (button) button.textContent = ok ? "Copiado" : "No se pudo copiar"
  setTimeout(() => {
    if (button) button.textContent = "Copiar"
  }, 1400)
}

function endOfDay(value) {
  const trimmed = String(value ?? "").trim()
  if (!trimmed) return undefined
  const ms = new Date(`${trimmed}T23:59:59`).getTime()
  if (!Number.isFinite(ms)) throw new Error("La fecha no es válida.")
  return ms
}

$("#reseller-login-form")?.addEventListener("submit", async (event) => {
  event.preventDefault()
  setLoginError("")
  const identifier = String($("#reseller-identifier")?.value ?? "").trim()
  const password = String($("#reseller-password")?.value ?? "")
  if (!identifier || !password) {
    setLoginError("Escribe tu usuario o correo y tu contraseña.")
    return
  }
  const submit = $("#reseller-login-submit")
  if (submit) {
    submit.disabled = true
    submit.textContent = "Entrando…"
  }
  try {
    const data = await api("/reseller/login", { method: "POST", body: { identifier, password }, auth: false })
    state.token = data.token
    state.reseller = data.reseller
    try {
      localStorage.setItem(TOKEN_KEY, data.token)
    } catch {
      // La sesión sigue activa en esta pestaña.
    }
    $("#reseller-login-form")?.reset()
    showPanel()
    await loadAll()
  } catch (error) {
    setLoginError(errorMessage(error))
  } finally {
    if (submit) {
      submit.disabled = false
      submit.textContent = "Entrar al panel"
    }
  }
})

$("#reseller-logout")?.addEventListener("click", async () => {
  try {
    await api("/reseller/logout", { method: "POST" })
  } catch {
    // La sesión local se cierra igualmente.
  }
  clearSession()
  setStatus("")
  setNotice("")
  showLogin("")
})

$("#reseller-license-form")?.addEventListener("submit", async (event) => {
  event.preventDefault()
  const form = event.currentTarget
  setFormError("reseller-license-error", "")
  const payload = {
    plan_id: String(form.elements.plan_id.value ?? ""),
    count: Number(form.elements.count.value || 1),
    duration_days: Number(form.elements.duration_days.value || 30),
    max_uses: Number(form.elements.max_uses.value || 1),
    note: String(form.elements.note.value ?? "").trim(),
  }
  try {
    const expires = endOfDay(form.elements.expires_at.value)
    if (expires !== undefined) payload.expires_at = expires
  } catch (error) {
    setFormError("reseller-license-error", error.message)
    return
  }
  if (!payload.note) delete payload.note
  const submit = form.querySelector('button[type="submit"]')
  if (submit) submit.disabled = true
  try {
    const result = await api("/reseller/licenses", { method: "POST", body: payload })
    const keys = result?.keys ?? []
    setNotice(`<div><b>${keys.length === 1 ? "Licencia creada" : `${keys.length} licencias creadas`}:</b> <code>${esc(keys.join(", "))}</code></div><button class="button button-quiet button-compact" type="button" data-copy-notice="${esc(keys.join("\\n"))}">Copiar todas</button>`)
    form.reset()
    form.elements.count.value = "1"
    form.elements.duration_days.value = "30"
    form.elements.max_uses.value = "1"
    await loadLicenses()
    setStatus("Licencia creada correctamente.")
  } catch (error) {
    if (state.token) setFormError("reseller-license-error", errorMessage(error))
  } finally {
    if (submit) submit.disabled = false
  }
})

$("#reseller-user-form")?.addEventListener("submit", async (event) => {
  event.preventDefault()
  const form = event.currentTarget
  setFormError("reseller-user-error", "")
  const payload = {
    email: String(form.elements.email.value ?? "").trim(),
    password: String(form.elements.password.value ?? ""),
    plan_id: String(form.elements.plan_id.value ?? ""),
  }
  try {
    const expires = endOfDay(form.elements.expires_at.value)
    if (expires !== undefined) payload.expires_at = expires
  } catch (error) {
    setFormError("reseller-user-error", error.message)
    return
  }
  const submit = form.querySelector('button[type="submit"]')
  if (submit) submit.disabled = true
  try {
    await api("/reseller/users", { method: "POST", body: payload })
    setNotice(`<div><b>Usuario creado:</b> <code>${esc(payload.email)}</code>. Ya puede entrar en CraftCode con su contraseña.</div>`)
    form.reset()
    await loadUsers()
    setStatus("Usuario creado correctamente.")
  } catch (error) {
    if (state.token) setFormError("reseller-user-error", errorMessage(error))
  } finally {
    if (submit) submit.disabled = false
  }
})

$("#reseller-notice")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-copy-notice]")
  if (button) void copyText(button.dataset.copyNotice ?? "", button)
})

$("#reseller-licenses-list")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-license-action]")
  if (!button) return
  const action = button.dataset.licenseAction
  const id = button.dataset.id
  if (action === "copy") {
    void copyText(button.dataset.code ?? "", button)
    return
  }
  if (!id) return
  try {
    if (action === "revoke" || action === "reactivate") {
      await api(`/reseller/licenses/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: { status: action === "revoke" ? "revoked" : "active" },
      })
      setStatus(action === "revoke" ? "Licencia revocada." : "Licencia reactivada.")
    } else if (action === "delete") {
      if (!confirm("¿Eliminar esta licencia? Esta acción no se puede deshacer.")) return
      await api(`/reseller/licenses/${encodeURIComponent(id)}`, { method: "DELETE" })
      setStatus("Licencia eliminada.")
    }
    await loadLicenses()
  } catch (error) {
    if (state.token) setStatus(errorMessage(error))
  }
})

$("#reseller-users-list")?.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-user-action]")
  if (!button) return
  const id = button.dataset.id
  const row = button.closest("tr")
  const select = row?.querySelector("[data-user-plan]")
  if (!id || !select) return
  const planId = select.value
  try {
    const current = state.users.find((user) => user.id === id)
    await api(`/reseller/users/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: { plan_id: planId, expires_at: current?.expires_at ?? null },
    })
    setStatus("Plan del usuario actualizado.")
    await loadUsers()
  } catch (error) {
    if (state.token) setStatus(errorMessage(error))
  }
})

$("#reseller-licenses-refresh")?.addEventListener("click", () => void loadLicenses())
$("#reseller-users-refresh")?.addEventListener("click", () => void loadUsers())

void (async () => {
  if (!state.token) {
    showLogin("")
    return
  }
  try {
    const me = await api("/reseller/me")
    state.reseller = me?.reseller ?? null
    showPanel()
    await loadAll()
  } catch {
    if (!state.token) showLogin("")
  }
})()
