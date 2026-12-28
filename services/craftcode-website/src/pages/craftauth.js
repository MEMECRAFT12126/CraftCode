import "../site.js"

const API = (
  typeof __CRAFTAUTH_API_URL__ === "string" ? __CRAFTAUTH_API_URL__ : "https://craftauth-api-production.bddjf00.workers.dev"
).replace(/\/+$/, "")

const STORAGE_KEY = "craftauth_session"

const ERROR_MESSAGES = {
  invalid_email: "El correo no parece válido.",
  password_required: "La contraseña es obligatoria.",
  password_too_short: "La contraseña debe tener al menos 8 caracteres.",
  password_too_long: "La contraseña es demasiado larga.",
  password_weak: "La contraseña debe incluir al menos una letra y un número.",
  email_taken: "Ese correo ya está registrado.",
  invalid_credentials: "Correo o contraseña incorrectos.",
  invalid_name: "El nombre del proyecto es obligatorio.",
  invalid_plan: "El plan no es válido.",
  invalid_status: "El estado no es válido.",
  invalid_max_activations: "Las activaciones deben ser un número entre 0 y 10000 (0 = sin límite).",
  invalid_count: "La cantidad debe estar entre 1 y 100.",
  invalid_expires_at: "La fecha de caducidad no es válida.",
  rate_limited: "Demasiados intentos seguidos. Espera unos minutos.",
  invalid_api_key: "La clave del proyecto no es válida.",
  project_not_found: "El proyecto ya no existe.",
  license_not_found: "La licencia no existe.",
  user_not_found: "El usuario no existe.",
  user_banned: "El usuario está bloqueado.",
  activation_limit: "La licencia alcanzó su límite de activaciones.",
  unauthorized: "Tu sesión ha caducado. Vuelve a entrar.",
}

const state = {
  token: null,
  account: null,
  projects: [],
  activeProjectId: null,
  project: null,
  licenses: [],
  users: [],
  tab: "licenses",
  snippet: "curl",
  authMode: "login",
  secret: null,
  loadSeq: 0,
}

function $(selector) {
  return document.querySelector(selector)
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

const authView = $("#ca-auth")
const authForm = $("#ca-auth-form")
const authError = $("#ca-auth-error")
const authSubmit = $("#ca-auth-submit")
const appView = $("#ca-app")
const accountEmail = $("#ca-account-email")
const statusBox = $("#ca-status")
const projectsList = $("#ca-projects-list")
const projectsEmpty = $("#ca-projects-empty")
const projectForm = $("#ca-project-form")
const projectError = $("#ca-project-error")
const emptyBox = $("#ca-empty")
const projectPanel = $("#ca-project-panel")
const secretBanner = $("#ca-secret-banner")
const secretValue = $("#ca-secret-value")
const secretCopy = $("#ca-secret-copy")
const secretDismiss = $("#ca-secret-dismiss")
const projectName = $("#ca-project-name")
const projectCounts = $("#ca-project-counts")
const publicKeyValue = $("#ca-public-key")
const publicCopy = $("#ca-public-copy")
const rotateSecretButton = $("#ca-rotate-secret")
const deleteProjectButton = $("#ca-delete-project")
const licenseForm = $("#ca-license-form")
const licenseError = $("#ca-license-error")
const licenseSuccess = $("#ca-license-success")
const licensesBody = $("#ca-licenses-body")
const licensesEmpty = $("#ca-licenses-empty")
const userForm = $("#ca-user-form")
const userError = $("#ca-user-error")
const userSuccess = $("#ca-user-success")
const usersBody = $("#ca-users-body")
const usersEmpty = $("#ca-users-empty")
const apiUrlText = $("#ca-api-url")
const snippetHint = $("#ca-snippet-hint")
const snippetText = $("#ca-snippet")
const snippetCopy = $("#ca-snippet-copy")

function showStatus(message) {
  if (!statusBox) return
  statusBox.textContent = message ?? ""
  statusBox.hidden = !message
}

function setBox(box, message, visible) {
  if (!box) return
  box.textContent = message ?? ""
  box.hidden = !visible
}

function formatDate(ms) {
  return new Date(ms).toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric" })
}

function formatDateTime(ms) {
  return new Date(ms).toLocaleString("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

function errorMessage(error) {
  if (error instanceof Error && error.message) return error.message
  return "No se pudo completar la acción."
}

async function copyText(value, button) {
  if (!value) return
  let copied = false
  try {
    await navigator.clipboard.writeText(value)
    copied = true
  } catch {
    copied = false
  }
  if (!button) return
  const original = button.dataset.label ?? button.textContent
  button.dataset.label = original
  button.textContent = copied ? "Copiado" : "Copia manualmente"
  setTimeout(() => {
    button.textContent = original
  }, 1600)
}

// ---------- Sesión ----------

function clearSession() {
  state.token = null
  state.account = null
  state.projects = []
  state.activeProjectId = null
  state.project = null
  state.licenses = []
  state.users = []
  state.secret = null
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // almacenamiento no disponible
  }
}

function saveSession(data) {
  state.token = data.token
  state.account = data.account
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ token: data.token, account: data.account, expires_at: data.expires_at }),
    )
  } catch {
    // almacenamiento no disponible
  }
}

function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.token !== "string") return false
    if (typeof parsed.expires_at !== "number" || parsed.expires_at <= Date.now()) {
      localStorage.removeItem(STORAGE_KEY)
      return false
    }
    state.token = parsed.token
    state.account = parsed.account ?? null
    return true
  } catch {
    return false
  }
}

async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = { "content-type": "application/json" }
  if (auth && state.token) headers.authorization = `Bearer ${state.token}`
  let response
  try {
    response = await fetch(`${API}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new Error("No se pudo conectar con CraftAuth. Revisa tu conexión e inténtalo de nuevo.")
  }
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearSession()
      renderAuthState()
      setBox(authError, ERROR_MESSAGES.unauthorized, true)
    }
    const error = new Error(ERROR_MESSAGES[data?.code] ?? data?.error ?? `Error HTTP ${response.status}`)
    error.status = response.status
    error.code = data?.code
    throw error
  }
  return data
}

function renderAuthState() {
  const signedIn = Boolean(state.token)
  if (appView) appView.hidden = !signedIn
  if (authView) authView.hidden = signedIn
  if (accountEmail) accountEmail.textContent = state.account?.email ?? ""
  if (!signedIn) {
    showStatus("")
  }
}

function renderAuthMode() {
  document.querySelectorAll("[data-auth-mode]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.authMode === state.authMode)
  })
  if (authSubmit) authSubmit.textContent = state.authMode === "login" ? "Entrar" : "Crear cuenta"
  const password = authForm?.elements?.password
  if (password) password.autocomplete = state.authMode === "login" ? "current-password" : "new-password"
}

// ---------- Proyectos ----------

function updateProjectInList(project) {
  const index = state.projects.findIndex((item) => item.id === project.id)
  if (index >= 0) state.projects[index] = project
  else state.projects.unshift(project)
}

function renderProjects() {
  if (!projectsList) return
  projectsList.replaceChildren()
  if (projectsEmpty) projectsEmpty.hidden = state.projects.length > 0
  for (const project of state.projects) {
    const button = el("button", "ca-project-item")
    button.type = "button"
    button.classList.toggle("is-active", project.id === state.activeProjectId)
    button.append(el("span", "", project.name))
    button.append(
      el("span", "", `${project.counts.active_licenses}/${project.counts.licenses} lic · ${project.counts.users} usr`),
    )
    button.addEventListener("click", () => {
      void selectProject(project.id)
    })
    projectsList.append(button)
  }
}

async function loadProjects() {
  const data = await api("/v1/projects")
  state.projects = data?.projects ?? []
  if (state.activeProjectId && !state.projects.some((project) => project.id === state.activeProjectId)) {
    state.activeProjectId = null
    state.project = null
  }
  if (!state.activeProjectId && state.projects.length > 0) {
    state.activeProjectId = state.projects[0].id
  }
  renderProjects()
  if (state.activeProjectId) await loadProject(state.activeProjectId)
  else renderProject()
}

async function selectProject(projectId) {
  if (state.activeProjectId === projectId && state.project?.id === projectId) {
    renderProject()
    return
  }
  state.activeProjectId = projectId
  renderProjects()
  await loadProject(projectId)
}

async function loadProject(projectId) {
  const seq = ++state.loadSeq
  try {
    const [project, licenses, users] = await Promise.all([
      api(`/v1/projects/${projectId}`),
      api(`/v1/projects/${projectId}/licenses`),
      api(`/v1/projects/${projectId}/users`),
    ])
    if (seq !== state.loadSeq) return
    state.project = project.project
    state.licenses = licenses.licenses ?? []
    state.users = users.users ?? []
    updateProjectInList(state.project)
    renderProjects()
    renderProject()
  } catch (error) {
    if (seq !== state.loadSeq) return
    if (state.token) showStatus(errorMessage(error))
  }
}

async function refreshProject() {
  if (!state.project) return
  const projectId = state.project.id
  const seq = ++state.loadSeq
  const [project, licenses, users] = await Promise.all([
    api(`/v1/projects/${projectId}`),
    api(`/v1/projects/${projectId}/licenses`),
    api(`/v1/projects/${projectId}/users`),
  ])
  if (seq !== state.loadSeq) return
  state.project = project.project
  state.licenses = licenses.licenses ?? []
  state.users = users.users ?? []
  updateProjectInList(state.project)
  renderProjects()
  renderProject()
}

function renderProject() {
  const project = state.project
  if (!project) {
    if (emptyBox) emptyBox.hidden = false
    if (projectPanel) projectPanel.hidden = true
    return
  }
  if (emptyBox) emptyBox.hidden = true
  if (projectPanel) projectPanel.hidden = false
  if (projectName) projectName.textContent = project.name
  if (projectCounts) {
    projectCounts.textContent = `${project.counts.active_licenses} licencias activas de ${project.counts.licenses} · ${project.counts.users} usuarios`
  }
  if (publicKeyValue) publicKeyValue.textContent = project.public_key
  renderSecret()
  renderTabs()
  renderLicenses()
  renderUsers()
  renderSnippet()
}

function renderSecret() {
  const secret = state.secret
  const visible = Boolean(secret && state.project && secret.projectId === state.project.id)
  if (secretBanner) secretBanner.hidden = !visible
  if (visible && secretValue) secretValue.textContent = secret.value
}

function renderTabs() {
  document.querySelectorAll("[data-tab]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.tab === state.tab)
  })
  for (const name of ["licenses", "users", "integration"]) {
    const panel = $(`#ca-tab-${name}`)
    if (panel) panel.hidden = name !== state.tab
  }
}

// ---------- Licencias ----------

function licenseStatus(license) {
  if (license.status !== "active") return { label: "Revocada", className: "is-off" }
  if (license.expires_at !== null && license.expires_at <= Date.now()) return { label: "Caducada", className: "is-off" }
  return { label: "Activa", className: "is-on" }
}

function actionButton(label, onClick, extraClass = "") {
  const button = el("button", `ca-btn-icon ${extraClass}`.trim(), label)
  button.type = "button"
  button.addEventListener("click", () => {
    void onClick()
  })
  return button
}

async function licenseAction(action) {
  setBox(licenseError, "", false)
  setBox(licenseSuccess, "", false)
  try {
    await action()
    await refreshProject()
  } catch (error) {
    if (!state.token) return
    setBox(licenseError, errorMessage(error), true)
  }
}

function renderLicenses() {
  if (!licensesBody) return
  licensesBody.replaceChildren()
  const licenses = state.licenses
  if (licensesEmpty) licensesEmpty.hidden = licenses.length > 0
  for (const license of licenses) {
    const row = el("tr")
    const keyCell = el("td")
    keyCell.append(el("code", "", license.key))
    row.append(keyCell)
    row.append(el("td", "", license.plan))

    const statusCell = el("td")
    const status = licenseStatus(license)
    statusCell.append(el("span", `ca-chip ${status.className}`, status.label))
    row.append(statusCell)

    const max = license.max_activations === 0 ? "∞" : String(license.max_activations)
    row.append(el("td", "", `${license.activations}/${max}`))
    row.append(el("td", "", license.expires_at === null ? "Nunca" : formatDate(license.expires_at)))
    row.append(el("td", "", license.note ?? "—"))

    const actionsCell = el("td")
    const actions = el("div", "ca-table-actions")
    actions.append(actionButton("Copiar", () => copyText(license.key, actions.firstElementChild)))
    if (license.status === "active") {
      actions.append(
        actionButton(
          "Revocar",
          () =>
            licenseAction(async () => {
              await api(`/v1/projects/${state.project.id}/licenses/${license.id}`, {
                method: "PATCH",
                body: { status: "revoked" },
              })
            }),
          "ca-danger",
        ),
      )
    } else {
      actions.append(
        actionButton("Reactivar", () =>
          licenseAction(async () => {
            await api(`/v1/projects/${state.project.id}/licenses/${license.id}`, {
              method: "PATCH",
              body: { status: "active" },
            })
          }),
        ),
      )
    }
    if (license.activations > 0) {
      actions.append(
        actionButton("Reiniciar", () =>
          licenseAction(async () => {
            await api(`/v1/projects/${state.project.id}/licenses/${license.id}/reset`, { method: "POST" })
          }),
        ),
      )
    }
    actions.append(
      actionButton(
        "Eliminar",
        () => {
          if (!confirm(`¿Eliminar la licencia ${license.key}? Esta acción no se puede deshacer.`)) return
          void licenseAction(async () => {
            await api(`/v1/projects/${state.project.id}/licenses/${license.id}`, { method: "DELETE" })
          })
        },
        "ca-danger",
      ),
    )
    actionsCell.append(actions)
    row.append(actionsCell)
    licensesBody.append(row)
  }
}

// ---------- Usuarios ----------

async function userAction(action) {
  setBox(userError, "", false)
  setBox(userSuccess, "", false)
  try {
    await action()
    await refreshProject()
  } catch (error) {
    if (!state.token) return
    setBox(userError, errorMessage(error), true)
  }
}

function renderUsers() {
  if (!usersBody) return
  usersBody.replaceChildren()
  const users = state.users
  if (usersEmpty) usersEmpty.hidden = users.length > 0
  for (const user of users) {
    const row = el("tr")
    row.append(el("td", "", user.email))
    row.append(el("td", "", user.name ?? "—"))

    const statusCell = el("td")
    statusCell.append(el("span", `ca-chip ${user.banned ? "is-off" : "is-on"}`, user.banned ? "Bloqueado" : "Activo"))
    row.append(statusCell)

    row.append(el("td", "", formatDate(user.created_at)))
    row.append(el("td", "", user.last_login_at ? formatDateTime(user.last_login_at) : "Nunca"))

    const actionsCell = el("td")
    const actions = el("div", "ca-table-actions")
    actions.append(
      actionButton(user.banned ? "Desbloquear" : "Bloquear", () =>
        userAction(async () => {
          await api(`/v1/projects/${state.project.id}/users/${user.id}`, {
            method: "PATCH",
            body: { banned: !user.banned },
          })
        }),
      ),
    )
    actions.append(
      actionButton(
        "Eliminar",
        () => {
          if (!confirm(`¿Eliminar al usuario ${user.email}? Se cerrarán sus sesiones.`)) return
          void userAction(async () => {
            await api(`/v1/projects/${state.project.id}/users/${user.id}`, { method: "DELETE" })
          })
        },
        "ca-danger",
      ),
    )
    actionsCell.append(actions)
    row.append(actionsCell)
    usersBody.append(row)
  }
}

// ---------- Integración ----------

function renderSnippet() {
  if (!state.project) return
  if (apiUrlText) apiUrlText.textContent = API
  const key = state.project.public_key
  document.querySelectorAll("[data-snippet]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.snippet === state.snippet)
  })
  if (state.snippet === "curl") {
    if (snippetHint) snippetHint.textContent = "Sustituye la licencia y los datos de ejemplo por los tuyos. La clave pública sirve para apps y webs; para llamadas desde servidor usa la clave secreta (sk_) en lugar de pk_."
    if (snippetText) {
      snippetText.textContent = [
        `API="${API}"`,
        `KEY="${key}"`,
        "",
        "# Comprobar la conexión",
        `curl -s "$API/v1/client/ping" -H "x-api-key: $KEY"`,
        "",
        "# Validar una licencia",
        `curl -s "$API/v1/client/license/validate" \\`,
        `  -H "x-api-key: $KEY" -H "content-type: application/json" \\`,
        `  -d '{"license_key":"CA-XXXX-XXXX-XXXX-XXXX","device_id":"mi-equipo"}'`,
        "",
        "# Activar una licencia en un dispositivo",
        `curl -s "$API/v1/client/license/activate" \\`,
        `  -H "x-api-key: $KEY" -H "content-type: application/json" \\`,
        `  -d '{"license_key":"CA-XXXX-XXXX-XXXX-XXXX","device_id":"mi-equipo","device_name":"PC de casa"}'`,
        "",
        "# Registrar un usuario",
        `curl -s "$API/v1/client/register" \\`,
        `  -H "x-api-key: $KEY" -H "content-type: application/json" \\`,
        `  -d '{"email":"usuario@correo.com","password":"Password123","name":"Ana"}'`,
      ].join("\n")
    }
    return
  }
  if (snippetHint) snippetHint.textContent = "Ejemplo de cliente con la clave pública. Guarda el token de usuario (cau_…) en tu app y envíalo como Bearer en /me y /logout."
  if (!snippetText) return
  snippetText.textContent = [
    "// CraftAuth · cliente JavaScript",
    'const API = "' + API + '"',
    'const KEY = "' + key + '"',
    'const headers = { "x-api-key": KEY, "content-type": "application/json" }',
    "",
    "export async function register(email, password, name) {",
    "  const res = await fetch(`${API}/v1/client/register`, {",
    '    method: "POST", headers, body: JSON.stringify({ email, password, name }),',
    "  })",
    "  const data = await res.json()",
    "  if (!res.ok) throw new Error(data.error)",
    "  return data.token // Bearer cau_...",
    "}",
    "",
    "export async function login(email, password) {",
    "  const res = await fetch(`${API}/v1/client/login`, {",
    '    method: "POST", headers, body: JSON.stringify({ email, password }),',
    "  })",
    "  const data = await res.json()",
    "  if (!res.ok) throw new Error(data.error)",
    "  return data.token",
    "}",
    "",
    "export async function me(token) {",
    "  const res = await fetch(`${API}/v1/client/me`, {",
    '    headers: { authorization: `Bearer ${token}` },',
    "  })",
    "  return res.json()",
    "}",
    "",
    "export async function activateLicense(licenseKey, deviceId) {",
    "  const res = await fetch(`${API}/v1/client/license/activate`, {",
    '    method: "POST", headers,',
    "    body: JSON.stringify({ license_key: licenseKey, device_id: deviceId }),",
    "  })",
    "  return res.json() // { valid, license, activation }",
    "}",
  ].join("\n")
}

// ---------- Eventos ----------

document.querySelectorAll("[data-auth-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    state.authMode = button.dataset.authMode === "register" ? "register" : "login"
    setBox(authError, "", false)
    renderAuthMode()
  })
})

authForm?.addEventListener("submit", async (event) => {
  event.preventDefault()
  setBox(authError, "", false)
  const email = String(authForm.elements.email?.value ?? "").trim()
  const password = String(authForm.elements.password?.value ?? "")
  if (!email || !password) {
    setBox(authError, "Escribe tu correo y tu contraseña.", true)
    return
  }
  if (authSubmit) authSubmit.disabled = true
  try {
    const data = await api(state.authMode === "login" ? "/v1/auth/login" : "/v1/auth/register", {
      method: "POST",
      body: { email, password },
      auth: false,
    })
    saveSession(data)
    authForm.reset()
    renderAuthState()
    await loadProjects()
    renderProject()
  } catch (error) {
    setBox(authError, errorMessage(error), true)
  } finally {
    if (authSubmit) authSubmit.disabled = false
  }
})

$("#ca-logout")?.addEventListener("click", async () => {
  try {
    await api("/v1/auth/logout", { method: "POST" })
  } catch {
    // cerramos la sesión local aunque la API no responda
  }
  clearSession()
  renderAuthState()
  renderProjects()
  renderProject()
})

projectForm?.addEventListener("submit", async (event) => {
  event.preventDefault()
  setBox(projectError, "", false)
  const name = String(projectForm.elements.name?.value ?? "").trim()
  if (!name) {
    setBox(projectError, "Escribe un nombre para el proyecto.", true)
    return
  }
  try {
    const data = await api("/v1/projects", { method: "POST", body: { name } })
    projectForm.reset()
    state.secret = { projectId: data.project.id, value: data.secret_key }
    state.activeProjectId = data.project.id
    await loadProjects()
  } catch (error) {
    setBox(projectError, errorMessage(error), true)
  }
})

secretCopy?.addEventListener("click", () => {
  void copyText(state.secret?.value, secretCopy)
})

secretDismiss?.addEventListener("click", () => {
  state.secret = null
  renderSecret()
})

publicCopy?.addEventListener("click", () => {
  void copyText(state.project?.public_key, publicCopy)
})

rotateSecretButton?.addEventListener("click", async () => {
  if (!state.project) return
  if (!confirm("¿Rotar la clave secreta? La clave secreta anterior dejará de funcionar. La clave pública no cambia.")) return
  setBox(licenseError, "", false)
  setBox(licenseSuccess, "", false)
  try {
    const data = await api(`/v1/projects/${state.project.id}/rotate-secret`, { method: "POST" })
    state.secret = { projectId: state.project.id, value: data.secret_key }
    await refreshProject()
  } catch (error) {
    if (state.token) showStatus(errorMessage(error))
  }
})

deleteProjectButton?.addEventListener("click", async () => {
  if (!state.project) return
  if (
    !confirm(
      `¿Eliminar el proyecto "${state.project.name}"? Se borrarán sus licencias, activaciones y usuarios. Esta acción no se puede deshacer.`,
    )
  )
    return
  try {
    await api(`/v1/projects/${state.project.id}`, { method: "DELETE" })
    state.activeProjectId = null
    state.project = null
    state.secret = null
    await loadProjects()
  } catch (error) {
    if (state.token) showStatus(errorMessage(error))
  }
})

document.querySelectorAll("[data-tab]").forEach((button) => {
  button.addEventListener("click", () => {
    state.tab = button.dataset.tab ?? "licenses"
    renderTabs()
  })
})

document.querySelectorAll("[data-snippet]").forEach((button) => {
  button.addEventListener("click", () => {
    state.snippet = button.dataset.snippet === "js" ? "js" : "curl"
    renderSnippet()
  })
})

snippetCopy?.addEventListener("click", () => {
  void copyText(snippetText?.textContent, snippetCopy)
})

licenseForm?.addEventListener("submit", async (event) => {
  event.preventDefault()
  if (!state.project) return
  setBox(licenseError, "", false)
  setBox(licenseSuccess, "", false)
  const data = new FormData(licenseForm)
  const plan = String(data.get("plan") ?? "standard")
  const maxActivations = Number(data.get("max_activations") ?? 1)
  const count = Number(data.get("count") ?? 1)
  const expiresRaw = String(data.get("expires_at") ?? "").trim()
  const note = String(data.get("note") ?? "").trim()
  const payload = { plan, max_activations: maxActivations, count }
  if (expiresRaw) {
    const expiresMs = new Date(`${expiresRaw}T23:59:59`).getTime()
    if (!Number.isFinite(expiresMs)) {
      setBox(licenseError, ERROR_MESSAGES.invalid_expires_at, true)
      return
    }
    payload.expires_at = expiresMs
  }
  if (note) payload.note = note
  try {
    const result = await api(`/v1/projects/${state.project.id}/licenses`, { method: "POST", body: payload })
    const created = result?.licenses ?? []
    const keys = created.map((license) => license.key)
    const summary =
      keys.length <= 5 ? keys.join(", ") : `${keys.slice(0, 5).join(", ")} y ${keys.length - 5} más`
    setBox(
      licenseSuccess,
      keys.length === 1 ? `Licencia creada: ${summary}` : `Se crearon ${keys.length} licencias: ${summary}`,
      true,
    )
    licenseForm.reset()
    await refreshProject()
  } catch (error) {
    if (state.token) setBox(licenseError, errorMessage(error), true)
  }
})

userForm?.addEventListener("submit", async (event) => {
  event.preventDefault()
  if (!state.project) return
  setBox(userError, "", false)
  setBox(userSuccess, "", false)
  const data = new FormData(userForm)
  const email = String(data.get("email") ?? "").trim()
  const password = String(data.get("password") ?? "")
  const name = String(data.get("name") ?? "").trim()
  if (!email || !password) {
    setBox(userError, "Escribe el correo y la contraseña del usuario.", true)
    return
  }
  const payload = { email, password }
  if (name) payload.name = name
  try {
    await api(`/v1/projects/${state.project.id}/users`, { method: "POST", body: payload })
    userForm.reset()
    setBox(userSuccess, "Usuario creado. Ya puede iniciar sesión desde tu app con /v1/client/login.", true)
    await refreshProject()
  } catch (error) {
    if (state.token) setBox(userError, errorMessage(error), true)
  }
})

// ---------- Arranque ----------

async function init() {
  renderAuthMode()
  if (!loadSession()) {
    renderAuthState()
    return
  }
  renderAuthState()
  try {
    const data = await api("/v1/auth/me")
    state.account = data.account
    renderAuthState()
    await loadProjects()
  } catch {
    if (!state.token) return
    clearSession()
    renderAuthState()
  }
}

void init()
