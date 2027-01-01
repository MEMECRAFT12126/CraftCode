// CraftAuth Panel: web propia del panel de CraftAuth. Usa la API real de CraftAuth
// y comparte la sesión (localStorage "craftauth_session") con la web de SDKs.

import "../site.js"

const API = (
  typeof __CRAFTAUTH_API_URL__ === "string" ? __CRAFTAUTH_API_URL__ : "https://craftauth-api-production.bddjf00.workers.dev"
).replace(/\/+$/, "")

const STORAGE_KEY = "craftauth_session"
const PROJECT_KEY = "craftauth_panel_project"
const THEME_KEY = "craftauth_panel_theme"

const ERROR_MESSAGES = {
  invalid_email: "El correo no parece válido.",
  password_required: "La contraseña es obligatoria.",
  password_too_short: "La contraseña debe tener al menos 4 caracteres.",
  password_too_long: "La contraseña es demasiado larga.",
  email_taken: "Ese correo ya está registrado.",
  username_taken: "Ese usuario ya está registrado.",
  invalid_username: "El usuario no es válido. Usa entre 2 y 80 caracteres sin espacios.",
  user_expired: "Tu cuenta ha caducado.",
  invalid_credentials: "Usuario o contraseña incorrectos.",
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
  invalid_category: "La clasificación de licencia no es válida.",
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
  route: "resumen",
  authMode: "login",
  licenseFilter: "todas",
  licenseCategory: "todas",
  licenseSearch: "",
  userSearch: "",
  snippet: "curl",
  ping: null,
  notice: null,
}

const LICENSE_CATEGORY_LABELS = {
  standard: "Estándar",
  trial: "Prueba",
  pro: "Pro",
  enterprise: "Empresa",
  lifetime: "De por vida",
  subscription: "Suscripción",
  education: "Educación",
  internal: "Interno",
  beta: "Beta",
}

function categoryLabel(category) {
  return LICENSE_CATEGORY_LABELS[category] ?? category ?? "Estándar"
}

function $(selector) {
  return document.querySelector(selector)
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char])
}

function formatDate(ms) {
  if (!ms) return "—"
  return new Date(ms).toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric" })
}

function formatDateTime(ms) {
  if (!ms) return "—"
  return new Date(ms).toLocaleString("es-ES", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
}

function relativeTime(ms) {
  if (!ms) return "—"
  const diff = Date.now() - ms
  if (diff < 60_000) return "ahora"
  const min = Math.floor(diff / 60_000)
  if (min < 60) return `hace ${min} min`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  return days < 30 ? `hace ${days} d` : formatDate(ms)
}

function initials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  return parts.slice(0, 2).map((part) => part[0]).join("").toUpperCase()
}

// Etiqueta pública de la cuenta: nunca mostramos el correo en la interfaz.
function accountName(account = state.account) {
  const email = String(account?.email ?? "").trim()
  const local = email.includes("@") ? email.split("@")[0] : email
  return local.replace(/[._-]+/g, " ").trim() || "Cuenta CraftAuth"
}

function accountLabel(account = state.account) {
  const name = accountName(account)
  return name.charAt(0).toUpperCase() + name.slice(1)
}

// Cada usuario se identifica por su nombre de usuario; su correo no se muestra.
function userLabel(user) {
  return user?.username || user?.name || "usuario"
}

function errorMessage(error) {
  if (error instanceof Error && error.message) return error.message
  return "No se pudo completar la acción."
}

const loginView = $("#ca-login")
const appView = $("#ca-app")
const viewRoot = $("#cp-view")
const navRoot = $("#cp-nav")
const toastBox = $("#cp-toast")
const projectSelect = $("#cp-project-select")
const projectWrap = $("#cp-project-wrap")

let toastTimer = null
function toast(message) {
  if (!toastBox) return
  toastBox.textContent = message
  toastBox.classList.add("is-on")
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toastBox.classList.remove("is-on"), 2600)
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
  toast(copied ? "Copiado al portapapeles" : "No se pudo copiar. Selecciona el texto.")
  if (!button) return
  const original = button.dataset.label ?? button.textContent
  button.dataset.label = original
  button.textContent = copied ? "Copiado" : "Copia manual"
  setTimeout(() => { button.textContent = original }, 1600)
}

// ---------- Sesión compartida con CraftAuth ----------

function clearSession() {
  state.token = null
  state.account = null
  state.projects = []
  state.activeProjectId = null
  state.project = null
  state.licenses = []
  state.users = []
  state.ping = null
  state.notice = null
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(PROJECT_KEY)
  } catch {}
}

function saveSession(data) {
  if (!data || typeof data.token !== "string") throw new Error("CraftAuth no devolvió una sesión válida.")
  state.token = data.token
  state.account = data.account ?? null
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ token: data.token, account: data.account ?? null, expires_at: data.expires_at }))
  } catch {}
}

function loadSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.token !== "string") return false
    if (typeof parsed.expires_at === "number" && parsed.expires_at <= Date.now()) {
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
    response = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new Error("No se pudo conectar con CraftAuth. Revisa tu conexión e inténtalo de nuevo.")
  }
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok) {
    if (response.status === 401 && auth) {
      clearSession()
      showLogin(ERROR_MESSAGES.unauthorized)
    }
    const error = new Error(ERROR_MESSAGES[data?.code] ?? data?.error ?? `Error HTTP ${response.status}`)
    error.status = response.status
    error.code = data?.code
    throw error
  }
  return data
}

// ---------- Tema ----------

function applyTheme() {
  const theme = state.theme === "light" ? "light" : "dark"
  document.documentElement.dataset.t = theme
  const button = $("#cp-theme")
  if (button) {
    button.title = theme === "dark" ? "Cambiar a tema claro" : "Cambiar a tema oscuro"
    button.setAttribute("aria-label", button.title)
  }
}

function initTheme() {
  let theme = null
  try {
    theme = localStorage.getItem(THEME_KEY)
  } catch {}
  if (theme !== "light" && theme !== "dark") {
    theme = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  }
  state.theme = theme
  applyTheme()
}

function toggleTheme() {
  state.theme = state.theme === "dark" ? "light" : "dark"
  try {
    localStorage.setItem(THEME_KEY, state.theme)
  } catch {}
  const swap = () => applyTheme()
  if (document.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    document.startViewTransition(swap)
  } else swap()
}

// ---------- Acceso ----------

function setLoginError(message) {
  const box = $("#lp-error")
  if (!box) return
  box.textContent = message ?? ""
  box.hidden = !message
}

function renderLoginMode() {
  const register = state.authMode === "register"
  document.querySelectorAll(".lp-tab").forEach((button) => {
    const active = button.dataset.mode === state.authMode
    button.classList.toggle("is-active", active)
    button.setAttribute("aria-selected", String(active))
  })
  const title = $("#lp-form-title")
  if (title) title.textContent = register ? "Crea tu cuenta de CraftAuth" : "Entra a tu panel"
  const confirmWrap = $("#lp-confirm-wrap")
  if (confirmWrap) confirmWrap.hidden = !register
  const emailLabel = $("#lp-email-label")
  if (emailLabel) emailLabel.textContent = register ? "Correo electrónico" : "Correo o usuario"
  const password = $("#lp-password")
  if (password) password.autocomplete = register ? "new-password" : "current-password"
  const submit = $("#lp-submit")
  if (submit && !submit.classList.contains("load")) submit.textContent = register ? "Crear cuenta" : "Entrar"
  const foot = $("#lp-foot")
  if (foot) {
    foot.innerHTML = register
      ? '¿Ya tienes cuenta? <button type="button" class="lp-link" data-mode="login">Entra aquí</button>'
      : '¿Aún no tienes cuenta? <button type="button" class="lp-link" data-mode="register">Créala aquí</button>'
  }
}

function showLogin(message) {
  appView.hidden = true
  loginView.hidden = false
  renderLoginMode()
  setLoginError(message ?? "")
}

function renderAccount() {
  const emailEl = $("#cp-account-email")
  if (emailEl) emailEl.textContent = accountLabel()
  const avatar = $("#cp-avatar")
  if (avatar) avatar.textContent = initials(accountName()) || "C"
}

function showApp() {
  loginView.hidden = true
  appView.hidden = false
  renderAccount()
  render()
}

loginView?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-mode]")
  if (!button) return
  state.authMode = button.dataset.mode === "register" ? "register" : "login"
  setLoginError("")
  renderLoginMode()
})

$("#lp-form")?.addEventListener("submit", async (event) => {
  event.preventDefault()
  const email = String($("#lp-email")?.value ?? "").trim()
  const password = String($("#lp-password")?.value ?? "")
  const confirm = String($("#lp-confirm")?.value ?? "")
  if (!email || !password) {
    setLoginError("Escribe tu correo o usuario y tu contraseña.")
    return
  }
  if (state.authMode === "register" && password !== confirm) {
    setLoginError("Las contraseñas no coinciden.")
    return
  }
  const submit = $("#lp-submit")
  submit?.classList.add("load")
  if (submit) submit.disabled = true
  try {
    const data = await api(state.authMode === "login" ? "/v1/auth/login" : "/v1/auth/register", {
      method: "POST",
      body: { email, password },
      auth: false,
    })
    const wasRegister = state.authMode === "register"
    // Al entrar con otra cuenta se limpia todo lo de la sesión anterior.
    clearSession()
    saveSession(data)
    $("#lp-form")?.reset()
    setLoginError("")
    await reloadData({ render: false })
    showApp()
    if (wasRegister) toast("Cuenta creada. Crea tu primer proyecto.")
  } catch (error) {
    setLoginError(errorMessage(error))
  } finally {
    submit?.classList.remove("load")
    if (submit) {
      submit.disabled = false
      submit.textContent = state.authMode === "register" ? "Crear cuenta" : "Entrar"
    }
  }
})

$("#cp-logout")?.addEventListener("click", async () => {
  try {
    await api("/v1/auth/logout", { method: "POST" })
  } catch {}
  clearSession()
  state.authMode = "login"
  state.route = "resumen"
  try {
    history.replaceState(null, "", location.pathname + location.search)
  } catch {}
  $('#lp-form')?.reset()
  showLogin("")
})

// ---------- Menús y rutas propias ----------

const ICONS = {
  resumen: "M3 3h8v8H3zM13 3h8v5h-8zM13 12h8v9h-8zM3 15h8v6H3z",
  proyectos: "M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z",
  licencias: "M15 3a6 6 0 1 1-5.6 8.2L3 17.6V21h4v-3h3v-3l1-1A6 6 0 0 1 15 3z",
  usuarios: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-8 14-8 14 0M17 4a4 4 0 0 1 0 7M18 15c3 1 4 3 4 6",
  api: "M8 7l-5 5 5 5M16 7l5 5-5 5",
  sdk: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5",
  cuenta: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-7 16-7 16 0",
}

const ROUTES = [
  { id: "resumen", label: "Resumen", kicker: "Vista general", title: "Tu auth, de un vistazo." },
  { id: "proyectos", label: "Proyectos", kicker: "Proyectos y claves", title: "Tus proyectos." },
  { id: "licencias", label: "Licencias", kicker: "Control de acceso", title: "Licencias y activaciones." },
  { id: "usuarios", label: "Usuarios", kicker: "Usuarios finales", title: "Usuarios de tus apps." },
  { id: "api", label: "API", kicker: "Desarrolladores", title: "API y credenciales." },
  { id: "sdk", label: "SDKs", kicker: "Integración", title: "SDKs oficiales." },
  { id: "cuenta", label: "Cuenta", kicker: "Tu cuenta", title: "Cuenta y seguridad." },
]

const PROJECT_ROUTES = new Set(["resumen", "licencias", "usuarios", "api"])

function routeFromHash() {
  const match = /^#\/([a-z]+)/.exec(location.hash)
  const id = match?.[1]
  return ROUTES.some((route) => route.id === id) ? id : "resumen"
}

function renderNav() {
  if (!navRoot) return
  navRoot.innerHTML = ROUTES.map((route) => {
    const active = route.id === state.route
    return `<a href="#/${route.id}" class="${active ? "is-active" : ""}" ${active ? 'aria-current="page"' : ""} data-route="${route.id}"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[route.id]}"/></svg>${route.label}</a>`
  }).join("")
}

function setPrimary(label, action) {
  const button = $("#cp-primary")
  if (!button) return
  button.textContent = label
  button.dataset.action = action
  button.hidden = false
}

function renderHeader() {
  const def = ROUTES.find((route) => route.id === state.route) ?? ROUTES[0]
  const main = $("#cp-main")
  if (main) main.dataset.view = state.route
  const kicker = $("#cp-kicker")
  const title = $("#cp-title")
  if (kicker) kicker.textContent = def.kicker
  if (title) title.textContent = def.title

  const showProject = PROJECT_ROUTES.has(state.route) && state.projects.length > 0
  if (projectWrap) projectWrap.hidden = !showProject
  if (showProject && projectSelect) {
    projectSelect.innerHTML = state.projects
      .map((project) => `<option value="${esc(project.id)}" ${project.id === state.activeProjectId ? "selected" : ""}>${esc(project.name)}</option>`)
      .join("")
  }

  const primary = $("#cp-primary")
  const headLink = $("#cp-head-link")
  if (primary) primary.hidden = true
  if (headLink) headLink.hidden = true
  const hasProject = Boolean(state.project)
  if (state.route === "resumen" || state.route === "proyectos") {
    setPrimary("Crear proyecto", "project")
  } else if (state.route === "licencias") {
    if (hasProject) setPrimary("Crear licencias", "license")
    else setPrimary("Crear proyecto", "project")
  } else if (state.route === "usuarios") {
    if (hasProject) setPrimary("Crear usuario", "user")
    else setPrimary("Crear proyecto", "project")
  } else if (state.route === "api") {
    if (!hasProject) setPrimary("Crear proyecto", "project")
  } else if (state.route === "sdk" && headLink) {
    headLink.href = "/craftauth-sdk"
    headLink.target = "_blank"
    headLink.rel = "noopener"
    headLink.innerHTML = 'Abrir web de SDKs <span aria-hidden="true">↗</span>'
    headLink.hidden = false
  }
  applyTheme()
}

function render() {
  if (appView.hidden) return
  state.route = routeFromHash()
  const def = ROUTES.find((route) => route.id === state.route) ?? ROUTES[0]
  renderNav()
  renderHeader()
  const previousRoute = viewRoot.dataset.route ?? ""
  viewRoot.innerHTML = VIEW_RENDERERS[state.route]()
  viewRoot.dataset.route = state.route
  document.title = `${def.label} · CraftAuth Panel`
  if (previousRoute !== state.route) {
    viewRoot.classList.remove("enter")
    void viewRoot.offsetWidth
    viewRoot.classList.add("enter")
    window.scrollTo(0, 0)
  }
  animateCounters()
}

window.addEventListener("hashchange", () => {
  if (appView.hidden) return
  const next = routeFromHash()
  if (next === state.route && viewRoot.dataset.route === next) return
  state.route = next
  render()
})

// ---------- Datos reales de CraftAuth ----------

function persistProject() {
  try {
    if (state.activeProjectId) localStorage.setItem(PROJECT_KEY, state.activeProjectId)
    else localStorage.removeItem(PROJECT_KEY)
  } catch {}
}

async function fetchProjectBundle(projectId) {
  const [project, licenses, users] = await Promise.all([
    api(`/v1/projects/${projectId}`),
    api(`/v1/projects/${projectId}/licenses`),
    api(`/v1/projects/${projectId}/users`),
  ])
  return { project: project.project, licenses: licenses.licenses ?? [], users: users.users ?? [] }
}

async function reloadData({ render: shouldRender = true } = {}) {
  const data = await api("/v1/projects")
  state.projects = data.projects ?? []
  let saved = null
  try {
    saved = localStorage.getItem(PROJECT_KEY)
  } catch {}
  const candidate = state.activeProjectId ?? saved
  state.activeProjectId = candidate && state.projects.some((project) => project.id === candidate) ? candidate : (state.projects[0]?.id ?? null)
  persistProject()
  if (state.activeProjectId) {
    const bundle = await fetchProjectBundle(state.activeProjectId)
    state.project = bundle.project
    state.licenses = bundle.licenses
    state.users = bundle.users
  } else {
    state.project = null
    state.licenses = []
    state.users = []
  }
  if (shouldRender) render()
}

async function reloadProject(projectId = state.activeProjectId) {
  if (!projectId) return
  const bundle = await fetchProjectBundle(projectId)
  if (state.activeProjectId !== projectId) return
  state.project = bundle.project
  state.licenses = bundle.licenses
  state.users = bundle.users
  const index = state.projects.findIndex((project) => project.id === projectId)
  if (index >= 0) state.projects[index] = bundle.project
}

async function selectProject(projectId) {
  if (!projectId) return
  state.activeProjectId = projectId
  state.ping = null
  state.notice = null
  state.licenseSearch = ""
  state.userSearch = ""
  // Evita mostrar datos del proyecto anterior si el nuevo falla al cargar.
  state.project = null
  state.licenses = []
  state.users = []
  persistProject()
  try {
    await reloadProject(projectId)
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
  render()
}

async function refreshData() {
  try {
    await reloadData()
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function refreshProjectData() {
  try {
    await reloadProject()
    render()
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function openProjectLicenses(projectId) {
  await selectProject(projectId)
  if (state.route === "licencias") render()
  else location.hash = "#/licencias"
}

function licenseState(license) {
  if (license.status !== "active") return "revocada"
  if (license.expires_at !== null && license.expires_at <= Date.now()) return "caducada"
  return "activa"
}

function licenseStateLabel(license) {
  return { activa: "Activa", caducada: "Caducada", revocada: "Revocada" }[licenseState(license)]
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`
}

function planLabel(plan) {
  return { standard: "Estándar", pro: "Pro", lifetime: "De por vida" }[plan] ?? plan
}

function licenseStatusColor(license) {
  return { activa: "var(--ok)", caducada: "var(--warn)", revocada: "var(--bad)" }[licenseState(license)]
}

// ---------- Diálogos de creación ----------

function openDialog(id) {
  const dialog = document.getElementById(id)
  if (!dialog) return
  if (!dialog.open) dialog.showModal()
}

function setFormError(id, message) {
  const box = document.getElementById(id)
  if (!box) return
  box.textContent = message ?? ""
  box.hidden = !message
}

function showSecret(value) {
  const code = $("#dlg-secret-value")
  if (code) code.textContent = value ?? ""
  openDialog("dlg-secret")
}

function initDialogs() {
  document.addEventListener("click", (event) => {
    const closer = event.target.closest("[data-close]")
    if (closer) closer.closest("dialog")?.close()
  })

  const projectForm = $("#form-project")
  projectForm?.addEventListener("submit", async (event) => {
    event.preventDefault()
    setFormError("project-error", "")
    const name = String(projectForm.elements.name.value ?? "").trim()
    if (!name) {
      setFormError("project-error", "Escribe un nombre para el proyecto.")
      return
    }
    try {
      const data = await api("/v1/projects", { method: "POST", body: { name } })
      projectForm.reset()
      $("#dlg-project")?.close()
      state.activeProjectId = data.project.id
      state.ping = null
      state.notice = null
      persistProject()
      await reloadData()
      showSecret(data.secret_key)
      toast("Proyecto creado")
    } catch (error) {
      if (state.token) setFormError("project-error", errorMessage(error))
    }
  })

  const renameForm = $("#form-rename")
  renameForm?.addEventListener("submit", async (event) => {
    event.preventDefault()
    setFormError("rename-error", "")
    const name = String(renameForm.elements.name.value ?? "").trim()
    if (!name || !state.renameProjectId) {
      setFormError("rename-error", "Escribe un nombre para el proyecto.")
      return
    }
    try {
      await api(`/v1/projects/${state.renameProjectId}`, { method: "PATCH", body: { name } })
      renameForm.reset()
      $("#dlg-rename")?.close()
      state.renameProjectId = null
      await reloadData()
      toast("Proyecto renombrado")
    } catch (error) {
      if (state.token) setFormError("rename-error", errorMessage(error))
    }
  })

  const licenseForm = $("#form-license")
  licenseForm?.addEventListener("submit", async (event) => {
    event.preventDefault()
    if (!state.project) return
    setFormError("license-error", "")
    const plan = String(licenseForm.elements.plan.value || "standard")
    const category = String(licenseForm.elements.category.value || "standard")
    const maxActivations = Number(licenseForm.elements.max_activations.value)
    const count = Number(licenseForm.elements.count.value)
    const expiresRaw = String(licenseForm.elements.expires_at.value ?? "").trim()
    const note = String(licenseForm.elements.note.value ?? "").trim()
    if (!Number.isInteger(maxActivations) || maxActivations < 0 || maxActivations > 10000) {
      setFormError("license-error", ERROR_MESSAGES.invalid_max_activations)
      return
    }
    if (!Number.isInteger(count) || count < 1 || count > 100) {
      setFormError("license-error", ERROR_MESSAGES.invalid_count)
      return
    }
    const payload = { plan, category, max_activations: maxActivations, count }
    if (expiresRaw) {
      const expiresMs = new Date(`${expiresRaw}T23:59:59`).getTime()
      if (!Number.isFinite(expiresMs)) {
        setFormError("license-error", ERROR_MESSAGES.invalid_expires_at)
        return
      }
      payload.expires_at = expiresMs
    }
    if (note) payload.note = note
    try {
      const result = await api(`/v1/projects/${state.project.id}/licenses`, { method: "POST", body: payload })
      const keys = (result?.licenses ?? []).map((license) => license.key)
      licenseForm.reset()
      $("#dlg-license")?.close()
      state.notice = { type: "licenses", keys }
      state.licenseFilter = "todas"
      state.licenseCategory = "todas"
      state.licenseSearch = ""
      await refreshData()
      toast(keys.length === 1 ? "Licencia creada" : `${keys.length} licencias creadas`)
    } catch (error) {
      if (state.token) setFormError("license-error", errorMessage(error))
    }
  })

  const userForm = $("#form-user")
  userForm?.addEventListener("submit", async (event) => {
    event.preventDefault()
    if (!state.project) return
    setFormError("user-error", "")
    const username = String(userForm.elements.username.value ?? "").trim()
    const password = String(userForm.elements.password.value ?? "")
    const name = String(userForm.elements.name.value ?? "").trim()
    const expiresRaw = String(userForm.elements.expires_at.value ?? "").trim()
    if (!username || !password) {
      setFormError("user-error", "Escribe el usuario y la contraseña.")
      return
    }
    if (password.length < 4) {
      setFormError("user-error", "La contraseña debe tener al menos 4 caracteres.")
      return
    }
    const payload = { username, password }
    if (name) payload.name = name
    if (expiresRaw) {
      const expiresMs = new Date(`${expiresRaw}T23:59:59`).getTime()
      if (!Number.isFinite(expiresMs)) {
        setFormError("user-error", ERROR_MESSAGES.invalid_expires_at)
        return
      }
      payload.expires_at = expiresMs
    }
    try {
      await api(`/v1/projects/${state.project.id}/users`, { method: "POST", body: payload })
      userForm.reset()
      $("#dlg-user")?.close()
      state.notice = { type: "users", usernames: [username] }
      state.userSearch = ""
      await refreshData()
      toast("Usuario creado")
    } catch (error) {
      if (state.token) setFormError("user-error", errorMessage(error))
    }
  })

  $("#dlg-secret-copy")?.addEventListener("click", () => {
    void copyText($("#dlg-secret-value")?.textContent ?? "", $("#dlg-secret-copy"))
  })
}

// ---------- Acciones reales ----------

async function deleteLicense(id) {
  const license = state.licenses.find((item) => item.id === id)
  if (!license || !state.project) return
  if (!confirm(`¿Eliminar la licencia ${license.key}? Esta acción no se puede deshacer.`)) return
  try {
    await api(`/v1/projects/${state.project.id}/licenses/${id}`, { method: "DELETE" })
    await refreshProjectData()
    toast("Licencia eliminada")
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function toggleLicense(id) {
  const license = state.licenses.find((item) => item.id === id)
  if (!license || !state.project) return
  const nextStatus = license.status === "active" ? "revoked" : "active"
  try {
    await api(`/v1/projects/${state.project.id}/licenses/${id}`, { method: "PATCH", body: { status: nextStatus } })
    await refreshProjectData()
    toast(nextStatus === "active" ? "Licencia reactivada" : "Licencia revocada")
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function resetLicense(id) {
  if (!state.project) return
  try {
    await api(`/v1/projects/${state.project.id}/licenses/${id}/reset`, { method: "POST" })
    await refreshProjectData()
    toast("Activaciones reiniciadas")
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function toggleUser(id) {
  const user = state.users.find((item) => item.id === id)
  if (!user || !state.project) return
  try {
    await api(`/v1/projects/${state.project.id}/users/${id}`, { method: "PATCH", body: { banned: !user.banned } })
    await refreshProjectData()
    toast(user.banned ? "Usuario desbloqueado" : "Usuario bloqueado")
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function editUserExpiry(id) {
  const user = state.users.find((item) => item.id === id)
  if (!user || !state.project) return
  const current = user.expires_at ? new Date(user.expires_at).toISOString().slice(0, 10) : ""
  const value = prompt(`¿Cuándo caduca el usuario ${userLabel(user)}? (AAAA-MM-DD, vacío = nunca)`, current)
  if (value === null) return
  const trimmed = value.trim()
  let expiresAt = null
  if (trimmed) {
    const ms = new Date(`${trimmed}T23:59:59`).getTime()
    if (!Number.isFinite(ms)) {
      toast(ERROR_MESSAGES.invalid_expires_at)
      return
    }
    expiresAt = ms
  }
  try {
    await api(`/v1/projects/${state.project.id}/users/${id}`, { method: "PATCH", body: { expires_at: expiresAt } })
    await refreshProjectData()
    toast(expiresAt ? "Caducidad guardada" : "El usuario ya no caduca")
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function deleteUser(id) {
  const user = state.users.find((item) => item.id === id)
  if (!user || !state.project) return
  if (!confirm(`¿Eliminar al usuario ${userLabel(user)}? Se cerrarán sus sesiones.`)) return
  try {
    await api(`/v1/projects/${state.project.id}/users/${id}`, { method: "DELETE" })
    await refreshProjectData()
    toast("Usuario eliminado")
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function rotateSecret(id) {
  const project = state.projects.find((item) => item.id === id)
  if (!project) return
  if (!confirm("¿Rotar la clave secreta? La clave secreta anterior dejará de funcionar. La clave pública no cambia.")) return
  try {
    const data = await api(`/v1/projects/${id}/rotate-secret`, { method: "POST" })
    await reloadData()
    showSecret(data.secret_key)
    toast("Clave secreta rotada")
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function deleteProject(id) {
  const project = state.projects.find((item) => item.id === id)
  if (!project) return
  if (
    !confirm(
      `¿Eliminar el proyecto "${project.name}"? Se borrarán sus licencias, activaciones y usuarios. Esta acción no se puede deshacer.`,
    )
  )
    return
  try {
    await api(`/v1/projects/${id}`, { method: "DELETE" })
    if (state.activeProjectId === id) {
      state.activeProjectId = null
      state.project = null
      state.licenses = []
      state.users = []
      state.ping = null
      persistProject()
    }
    await reloadData()
    toast("Proyecto eliminado")
  } catch (error) {
    if (state.token) toast(errorMessage(error))
  }
}

async function pingApi() {
  if (!state.project) return
  state.ping = { loading: true }
  render()
  try {
    const response = await fetch(`${API}/v1/client/ping`, { headers: { "x-api-key": state.project.public_key } })
    const text = await response.text()
    let body = text
    try {
      body = JSON.stringify(JSON.parse(text), null, 2)
    } catch {}
    state.ping = { ok: response.ok, status: response.status, text: body.slice(0, 600) }
  } catch (error) {
    state.ping = { ok: false, status: 0, text: errorMessage(error) }
  }
  render()
}

async function changePassword(form) {
  setFormError("account-error", "")
  const currentPassword = String(form.elements.currentPassword.value ?? "")
  const newPassword = String(form.elements.newPassword.value ?? "")
  const confirmPassword = String(form.elements.confirmPassword.value ?? "")
  if (!currentPassword || !newPassword) {
    setFormError("account-error", "Escribe tu contraseña actual y la nueva.")
    return
  }
  if (newPassword !== confirmPassword) {
    setFormError("account-error", "La nueva contraseña no coincide con la repetición.")
    return
  }
  try {
    await api("/v1/auth/password", { method: "POST", body: { currentPassword, newPassword } })
    form.reset()
    toast("Contraseña actualizada. Las otras sesiones se cerraron.")
  } catch (error) {
    if (state.token) setFormError("account-error", errorMessage(error))
  }
}

// ---------- Menú: Resumen ----------

function last7Series(items, accessor) {
  const days = 7
  const buckets = Array(days).fill(0)
  const end = new Date()
  end.setHours(23, 59, 59, 999)
  for (const item of items) {
    const time = accessor(item)
    if (!time) continue
    const diffDays = Math.floor((end.getTime() - time) / 86_400_000)
    if (diffDays >= 0 && diffDays < days) buckets[days - 1 - diffDays] += 1
  }
  return buckets
}

function cumulative(series) {
  let total = 0
  return series.map((value) => (total += value))
}

function areaChart(series, color, height = 52) {
  const values = series.length > 1 ? series : [0, 0]
  const max = Math.max(...values, 1) * 1.15
  const step = 600 / (values.length - 1)
  const points = values.map((value, index) => [index * step, height - (value / max) * height])
  const line = points.reduce((path, [x, y], index) => {
    if (index === 0) return `M${x} ${y}`
    const [prevX, prevY] = points[index - 1]
    return `${path}C${x - step / 2} ${prevY} ${x - step / 2} ${y} ${x} ${y}`
  }, "")
  const id = `g${Math.random().toString(36).slice(2)}`
  return `<svg viewBox="0 0 600 ${height}" preserveAspectRatio="none" width="100%" height="${height}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".45"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${line}V${height}H0z" fill="url(#${id})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="3" vector-effect="non-scaling-stroke"/></svg>`
}

function emptyProjectView(title, text, action = "project") {
  return `<section class="cp-card cp-empty">
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    <button class="cp-btn go" type="button" data-act="${action}">${action === "project" ? "Crear proyecto" : "Ir al panel"}</button>
  </section>`
}

function recentEvents() {
  const events = []
  for (const user of state.users) {
    const name = userLabel(user)
    if (user.last_login_at) events.push({ time: user.last_login_at, text: `${name} inició sesión` })
    events.push({ time: user.created_at, text: `Usuario creado: ${name}` })
  }
  for (const license of state.licenses) {
    events.push({ time: license.created_at, text: `Licencia ${license.key} creada · ${planLabel(license.plan)}` })
    if (license.revoked_at) events.push({ time: license.revoked_at, text: `Licencia ${license.key} revocada` })
  }
  return events.filter((event) => event.time).sort((a, b) => b.time - a.time).slice(0, 6)
}

function renderResumenView() {
  const project = state.project
  const counts = project?.counts ?? { licenses: 0, active_licenses: 0, users: 0 }
  const licenseSeries = last7Series(state.licenses, (license) => license.created_at)
  const userSeries = last7Series(state.users, (user) => user.created_at)
  const projectSeries = last7Series(state.projects, (item) => item.created_at)
  const activations = state.licenses.reduce((sum, license) => sum + Number(license.activations ?? 0), 0)
  const kpis = [
    { label: "Proyectos", value: state.projects.length, sub: "en tu cuenta", g: "#6d4aff", h: "#9b5cff", series: projectSeries },
    { label: "Licencias activas", value: counts.active_licenses, sub: `de ${counts.licenses} emitidas`, g: "#0284c7", h: "#0fb5c9", series: licenseSeries },
    { label: "Licencias totales", value: counts.licenses, sub: project ? project.name : "sin proyecto activo", g: "#e11d72", h: "#ff5f7e", series: cumulative(licenseSeries) },
    { label: "Usuarios finales", value: counts.users, sub: `${activations} activaciones`, g: "#d9660b", h: "#f59e0b", series: userSeries },
  ]
  const active = state.licenses.filter((license) => licenseState(license) === "activa").length
  const expired = state.licenses.filter((license) => licenseState(license) === "caducada").length
  const revoked = state.licenses.filter((license) => licenseState(license) === "revocada").length
  const total = state.licenses.length
  const pctActive = total ? (active / total) * 100 : 0
  const pctExpired = total ? ((active + expired) / total) * 100 : 0
  const donutStyle = total ? `style="--a:${pctActive}%;--b:${pctExpired}%"` : 'style="background:conic-gradient(var(--line) 0 100%)"'
  const events = recentEvents()
  return `<div class="cp-kpis">${kpis
    .map(
      (kpi, index) => `<div class="cp-kpi" style="--g:${kpi.g};--h:${kpi.h}">
        <div class="kpi-label"><span>${esc(kpi.label)}</span><span aria-hidden="true">↗</span></div>
        <div class="num" data-count="${kpi.value}" data-index="${index}">${kpi.value}</div>
        <small>${esc(kpi.sub)}</small>
        ${areaChart(kpi.series, "#ffffff")}
      </div>`,
    )
    .join("")}</div>
  <div class="cp-split">
    <div class="cp-card">
      <div class="cp-head-row"><h2>Estado de licencias</h2><span class="cp-muted">${project ? esc(project.name) : "Sin proyecto"}</span></div>
      <div class="cp-donut" ${donutStyle}><span><div class="num">${Math.round(pctActive)}%</div>activas</span></div>
      <div class="cp-legend">
        <div><span><i class="cp-dot" style="--s:var(--ok)"></i>Activas</span><b>${active}</b></div>
        <div><span><i class="cp-dot" style="--s:var(--warn)"></i>Caducadas</span><b>${expired}</b></div>
        <div><span><i class="cp-dot" style="--s:var(--bad)"></i>Revocadas</span><b>${revoked}</b></div>
      </div>
    </div>
    <div class="cp-card">
      <div class="cp-head-row"><h2>Tus proyectos</h2><a class="cp-muted" href="#/proyectos">Ver todos</a></div>
      ${
        state.projects.length
          ? `<div class="cp-project-mini">${state.projects
              .slice(0, 5)
              .map(
                (item) => `<button type="button" data-act="open-project-licenses" data-id="${esc(item.id)}"><span><b>${esc(item.name)}</b><br><small>${item.counts.active_licenses}/${item.counts.licenses} ${item.counts.licenses === 1 ? "licencia" : "licencias"} · ${plural(item.counts.users, "usuario", "usuarios")}</small></span><span aria-hidden="true">→</span></button>`,
              )
              .join("")}</div>`
          : `<p class="cp-muted">Aún no tienes proyectos. Crea el primero para emitir licencias y usuarios.</p>`
      }
    </div>
  </div>
  <div class="cp-card">
    <div class="cp-head-row"><h2>Últimos movimientos del proyecto</h2><span class="cp-muted">Datos reales de tu cuenta</span></div>
    ${
      events.length
        ? `<div class="cp-feed">${events.map((event) => `<p>${esc(event.text)}<small>${esc(formatDateTime(event.time))}</small></p>`).join("")}</div>`
        : `<p class="cp-muted">Todavía no hay movimientos. Crea un proyecto y una licencia para verlos aquí.</p>`
    }
  </div>`
}

// ---------- Menú: Proyectos ----------

function renderProyectosView() {
  if (!state.projects.length) {
    return emptyProjectView("Aún no tienes proyectos.", "Crea tu primer proyecto para obtener tus claves pk_ y sk_, emitir licencias y gestionar usuarios.")
  }
  return `<div class="cp-projects-grid">${state.projects
    .map((project) => {
      const active = project.id === state.activeProjectId
      return `<article class="proj-card ${active ? "is-active" : ""}">
        <div class="proj-head">
          <h3>${esc(project.name)}</h3>
          ${active ? '<span class="cp-pill" style="--s:var(--ok)">Activo</span>' : ""}
        </div>
        <div class="proj-stats">
          <span>${project.counts.active_licenses}/${project.counts.licenses} ${project.counts.licenses === 1 ? "licencia" : "licencias"}</span>
          <span>${plural(project.counts.users, "usuario", "usuarios")}</span>
          <span>Creado ${esc(formatDate(project.created_at))}</span>
        </div>
        <div class="proj-key">
          <code>${esc(project.public_key)}</code>
          <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="copy" data-copy="${esc(project.public_key)}">Copiar pk</button>
        </div>
        <div class="proj-actions">
          <button class="cp-btn go cp-btn-small" type="button" data-act="open-project-licenses" data-id="${esc(project.id)}">Licencias</button>
          <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="project-rename" data-id="${esc(project.id)}">Renombrar</button>
          <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="project-rotate" data-id="${esc(project.id)}">Rotar secreto</button>
          <button class="cp-btn cp-btn-ghost cp-btn-small cp-btn-danger" type="button" data-act="project-delete" data-id="${esc(project.id)}">Eliminar</button>
        </div>
      </article>`
    })
    .join("")}</div>
  <div class="cp-card"><p class="cp-muted">La clave pública <code>pk_live_…</code> se usa en apps y webs. La clave secreta <code>sk_live_…</code> solo se muestra al crear o rotar el proyecto y se usa desde tu servidor.</p></div>`
}

// ---------- Menú: Licencias ----------

function filteredLicenses() {
  const query = state.licenseSearch.trim().toLowerCase()
  return state.licenses.filter((license) => {
    if (state.licenseFilter !== "todas" && licenseState(license) !== state.licenseFilter) return false
    if (state.licenseCategory !== "todas" && (license.category ?? "standard") !== state.licenseCategory) return false
    if (!query) return true
    return [
      license.key,
      license.plan,
      planLabel(license.plan),
      license.category ?? "standard",
      categoryLabel(license.category),
      license.note ?? "",
      licenseStateLabel(license),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query)
  })
}

function licenseRowsHtml() {
  const rows = filteredLicenses()
  if (rows.length === 0) {
    const message = state.licenses.length === 0 ? "Este proyecto todavía no tiene licencias. Crea la primera." : "No hay licencias con ese filtro o búsqueda."
    return `<tr><td colspan="8" class="cp-muted">${message}</td></tr>`
  }
  return rows
    .map((license) => {
      const status = licenseState(license)
      const max = license.max_activations === 0 ? "∞" : String(license.max_activations)
      const width = license.max_activations === 0 ? Math.min(100, license.activations * 8) : Math.min(100, (license.activations / Math.max(1, license.max_activations)) * 100)
      return `<tr>
        <td><code class="cp-code">${esc(license.key)}</code></td>
        <td><span class="cp-pill" style="--s:var(--v)">${esc(planLabel(license.plan))}</span></td>
        <td><span class="cp-pill" style="--s:var(--ok)">${esc(categoryLabel(license.category))}</span></td>
        <td><span class="cp-pill" style="--s:${licenseStatusColor(license)}">${licenseStateLabel(license)}</span></td>
        <td>${license.activations} / ${max}<div class="cp-bar"><i style="width:${width}%"></i></div></td>
        <td>${license.expires_at ? esc(formatDate(license.expires_at)) : "Nunca"}</td>
        <td>${esc(license.note ?? "—")}</td>
        <td class="cp-actions">
          <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="copy" data-copy="${esc(license.key)}">Copiar</button>
          ${
            license.status === "active"
              ? `<button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="lic-revoke" data-id="${esc(license.id)}">Revocar</button>`
              : `<button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="lic-reactivate" data-id="${esc(license.id)}">Reactivar</button>`
          }
          ${license.activations > 0 ? `<button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="lic-reset" data-id="${esc(license.id)}">Reiniciar</button>` : ""}
          <button class="cp-btn cp-btn-ghost cp-btn-small cp-btn-danger" type="button" data-act="lic-delete" data-id="${esc(license.id)}">Eliminar</button>
        </td>
      </tr>`
    })
    .join("")
}

function refreshLicenseRows() {
  const body = $("#lic-rows")
  if (body) body.innerHTML = licenseRowsHtml()
  const count = $("#lic-visible-count")
  if (count) {
    const visible = filteredLicenses().length
    count.textContent = `${visible} de ${plural(state.licenses.length, "licencia", "licencias")}`
  }
}

function renderLicenciasView() {
  if (!state.project) {
    return emptyProjectView("Sin proyecto activo.", "Crea un proyecto para emitir licencias, activarlas y controlar sus dispositivos.")
  }
  const all = state.licenses
  const active = all.filter((license) => licenseState(license) === "activa").length
  const expired = all.filter((license) => licenseState(license) === "caducada").length
  const revoked = all.filter((license) => licenseState(license) === "revocada").length
  const notice =
    state.notice?.type === "licenses" && state.notice.keys.length
      ? `<div class="cp-notice">
          <div><b>${state.notice.keys.length === 1 ? "Licencia creada" : `${state.notice.keys.length} licencias creadas`}:</b>
          <code>${esc(state.notice.keys.slice(0, 6).join(", "))}${state.notice.keys.length > 6 ? ` … y ${state.notice.keys.length - 6} más` : ""}</code></div>
          <div class="cp-notice-actions">
            <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="copy-notice">Copiar todas</button>
            <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="dismiss-notice">Cerrar</button>
          </div>
        </div>`
      : ""
  return `${notice}
  <div class="cp-toolbar">
    <div class="cp-stats-inline">
      <span class="cp-stat-chip"><i style="--s:var(--ok)"></i>${plural(active, "activa", "activas")}</span>
      <span class="cp-stat-chip"><i style="--s:var(--warn)"></i>${plural(expired, "caducada", "caducadas")}</span>
      <span class="cp-stat-chip"><i style="--s:var(--bad)"></i>${plural(revoked, "revocada", "revocadas")}</span>
    </div>
    <span id="lic-visible-count" class="cp-muted">${filteredLicenses().length} de ${plural(all.length, "licencia", "licencias")}</span>
  </div>
  <div class="cp-toolbar">
    <input id="lic-search" class="cp-search" type="search" placeholder="Buscar clave, plan, categoría o nota…" aria-label="Buscar licencias" value="${esc(state.licenseSearch)}" />
    <select id="lic-category-filter" class="cp-search" aria-label="Filtrar licencias por categoría">
      <option value="todas" ${state.licenseCategory === "todas" ? "selected" : ""}>Todas las categorías</option>
      ${Object.entries(LICENSE_CATEGORY_LABELS)
        .map(([value, label]) => `<option value="${value}" ${state.licenseCategory === value ? "selected" : ""}>${label}</option>`)
        .join("")}
    </select>
    <div class="cp-chips" role="group" aria-label="Filtrar licencias por estado">
      ${[["todas", "Todas"], ["activa", "Activas"], ["caducada", "Caducadas"], ["revocada", "Revocadas"]]
        .map(([value, label]) => `<button class="cp-chip ${state.licenseFilter === value ? "is-active" : ""}" type="button" data-license-filter="${value}">${label}</button>`)
        .join("")}
    </div>
  </div>
  <div class="cp-card cp-table-wrap cp-card--scroll">
    <div class="cp-table-scroll">
      <table class="cp-table">
        <thead><tr><th>Clave</th><th>Plan</th><th>Categoría</th><th>Estado</th><th>Activaciones</th><th>Caduca</th><th>Nota</th><th>Acciones</th></tr></thead>
        <tbody id="lic-rows">${licenseRowsHtml()}</tbody>
      </table>
    </div>
  </div>`
}

// ---------- Menú: Usuarios ----------

function userState(user) {
  if (user.banned) return "bloqueado"
  if (user.expired || (user.expires_at !== null && user.expires_at !== undefined && user.expires_at <= Date.now())) return "caducado"
  return "activo"
}

function userStateLabel(user) {
  return { activo: "Activo", bloqueado: "Bloqueado", caducado: "Caducado" }[userState(user)]
}

function filteredUsers() {
  const query = state.userSearch.trim().toLowerCase()
  return state.users.filter((user) => {
    if (!query) return true
    return [user.username ?? "", user.name ?? "", userStateLabel(user)]
      .join(" ")
      .toLowerCase()
      .includes(query)
  })
}

function userRowsHtml() {
  const rows = filteredUsers()
  if (rows.length === 0) {
    const message = state.users.length === 0 ? "Este proyecto todavía no tiene usuarios. Crea el primero." : "No hay usuarios con esa búsqueda."
    return `<tr><td colspan="7" class="cp-muted">${message}</td></tr>`
  }
  return rows
    .map((user) => {
      const status = userState(user)
      const color = status === "activo" ? "var(--ok)" : status === "caducado" ? "var(--warn)" : "var(--bad)"
      const expiry = user.expires_at ? esc(formatDate(user.expires_at)) : "Nunca"
      return `<tr>
        <td><span class="cp-av">${esc(initials(user.name || user.username || "usuario"))}</span>${esc(userLabel(user))}</td>
        <td>${esc(user.name ?? "—")}</td>
        <td><span class="cp-pill" style="--s:${color}">${userStateLabel(user)}</span></td>
        <td>${expiry}</td>
        <td>${esc(formatDate(user.created_at))}</td>
        <td>${user.last_login_at ? esc(formatDateTime(user.last_login_at)) : "Nunca"}</td>
        <td class="cp-actions">
          <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="user-expiry" data-id="${esc(user.id)}">Caducidad</button>
          <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="${user.banned ? "user-unblock" : "user-block"}" data-id="${esc(user.id)}">${user.banned ? "Desbloquear" : "Bloquear"}</button>
          <button class="cp-btn cp-btn-ghost cp-btn-small cp-btn-danger" type="button" data-act="user-delete" data-id="${esc(user.id)}">Eliminar</button>
        </td>
      </tr>`
    })
    .join("")
}

function refreshUserRows() {
  const body = $("#user-rows")
  if (body) body.innerHTML = userRowsHtml()
  const count = $("#user-visible-count")
  if (count) count.textContent = `${filteredUsers().length} de ${plural(state.users.length, "usuario", "usuarios")}`
}

function renderUsuariosView() {
  if (!state.project) {
    return emptyProjectView("Sin proyecto activo.", "Crea un proyecto para registrar usuarios finales y controlar sus sesiones.")
  }
  const all = state.users
  const blocked = all.filter((user) => user.banned).length
  const expired = all.filter((user) => userState(user) === "caducado").length
  const active = all.length - blocked - expired
  const notice =
    state.notice?.type === "users" && state.notice.usernames?.length
      ? `<div class="cp-notice">
          <div><b>Usuario creado:</b> <code>${esc(state.notice.usernames.join(", "))}</code> Ya puede iniciar sesión desde tu app con <code>/v1/client/login</code>.</div>
          <div class="cp-notice-actions"><button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="dismiss-notice">Cerrar</button></div>
        </div>`
      : ""
  return `${notice}
  <div class="cp-toolbar">
    <div class="cp-stats-inline">
      <span class="cp-stat-chip"><i style="--s:var(--ok)"></i>${plural(active, "activo", "activos")}</span>
      <span class="cp-stat-chip"><i style="--s:var(--warn)"></i>${plural(expired, "caducado", "caducados")}</span>
      <span class="cp-stat-chip"><i style="--s:var(--bad)"></i>${plural(blocked, "bloqueado", "bloqueados")}</span>
    </div>
    <span id="user-visible-count" class="cp-muted">${filteredUsers().length} de ${plural(all.length, "usuario", "usuarios")}</span>
  </div>
  <div class="cp-toolbar">
    <input id="user-search" class="cp-search" type="search" placeholder="Buscar por usuario o nombre…" aria-label="Buscar usuarios" value="${esc(state.userSearch)}" />
  </div>
  <p class="cp-muted">Cada usuario tiene su propia cuenta y sus propias sesiones. Aquí se muestra solo su nombre de usuario: los correos no se publican.</p>
  <div class="cp-card cp-table-wrap cp-card--scroll">
    <div class="cp-table-scroll">
      <table class="cp-table">
        <thead><tr><th>Usuario</th><th>Nombre</th><th>Estado</th><th>Caduca</th><th>Alta</th><th>Último acceso</th><th>Acciones</th></tr></thead>
        <tbody id="user-rows">${userRowsHtml()}</tbody>
      </table>
    </div>
  </div>`
}

// ---------- Menú: API ----------

const API_ENDPOINTS = [
  ["GET", "/v1/client/ping", "Comprobar la conexión con la clave del proyecto"],
  ["POST", "/v1/client/register", "Registrar un usuario final"],
  ["POST", "/v1/client/login", "Iniciar sesión y obtener un token cau_…"],
  ["GET", "/v1/client/me", "Datos del usuario autenticado (Bearer cau_…)"],
  ["POST", "/v1/client/license/validate", "Validar una licencia"],
  ["POST", "/v1/client/license/activate", "Activar una licencia en un dispositivo"],
  ["POST", "/v1/client/license/deactivate", "Liberar una activación"],
  ["GET", "/v1/server/project", "Proyecto y contadores (clave secreta sk_)"],
  ["GET", "/v1/server/licenses", "Listar licencias desde tu servidor"],
  ["POST", "/v1/server/licenses", "Crear licencias desde tu servidor"],
  ["GET", "/v1/server/users", "Listar usuarios finales"],
  ["POST", "/v1/server/users", "Crear un usuario final"],
]

const METHOD_COLORS = { GET: "var(--ok)", POST: "var(--v)", PATCH: "var(--warn)", DELETE: "var(--bad)" }

function apiSnippet(project) {
  const key = project.public_key
  if (state.snippet === "js") {
    return `// CraftAuth · cliente JavaScript
const API = "${API}"
const KEY = "${key}"
const headers = { "x-api-key": KEY, "content-type": "application/json" }

export async function login(email, password) {
  const res = await fetch(\`\${API}/v1/client/login\`, {
    method: "POST", headers, body: JSON.stringify({ email, password }),
  })
  const data = await res.json()
  if (!res.ok) throw new Error(data.error)
  return data.token // Bearer cau_...
}

export async function activateLicense(licenseKey, deviceId) {
  const res = await fetch(\`\${API}/v1/client/license/activate\`, {
    method: "POST", headers,
    body: JSON.stringify({ license_key: licenseKey, device_id: deviceId }),
  })
  return res.json() // { valid, license, activation }
}`
  }
  if (state.snippet === "python") {
    return `# CraftAuth · cliente Python
from craftauth import CraftAuth

auth = CraftAuth(api_url="${API}", api_key="${key}")

# Comprobar la conexión
print(auth.ping())

# Validar una licencia
result = auth.validate_license("CA-XXXX-XXXX-XXXX-XXXX", device_id="mi-equipo")
print(result)`
  }
  return `API="${API}"
KEY="${key}"

# Comprobar la conexión
curl -s "$API/v1/client/ping" -H "x-api-key: $KEY"

# Validar una licencia
curl -s "$API/v1/client/license/validate" \
  -H "x-api-key: $KEY" -H "content-type: application/json" \
  -d '{"license_key":"CA-XXXX-XXXX-XXXX-XXXX","device_id":"mi-equipo"}'

# Activar una licencia en un dispositivo
curl -s "$API/v1/client/license/activate" \
  -H "x-api-key: $KEY" -H "content-type: application/json" \
  -d '{"license_key":"CA-XXXX-XXXX-XXXX-XXXX","device_id":"mi-equipo","device_name":"PC de casa"}'

# Registrar un usuario
curl -s "$API/v1/client/register" \
  -H "x-api-key: $KEY" -H "content-type: application/json" \
  -d '{"email":"usuario@correo.com","password":"Password123","name":"Ana"}'`
}

function renderApiView() {
  const project = state.project
  if (!project) {
    return emptyProjectView("Sin proyecto activo.", "Crea un proyecto para ver su URL de API, sus claves y los ejemplos de conexión.")
  }
  const ping = state.ping
    ? state.ping.loading
      ? `<div class="cp-ping">Comprobando <code>/v1/client/ping</code>…</div>`
      : `<div class="cp-ping ${state.ping.ok ? "ok" : "bad"}"><b>${state.ping.ok ? "Conexión correcta" : "La comprobación falló"}${state.ping.status ? ` · HTTP ${state.ping.status}` : ""}</b><pre>${esc(state.ping.text)}</pre></div>`
    : ""
  return `<section class="api-hero">
    <div class="cp-head-row"><h2>Conecta tu proyecto</h2><span class="cp-pill" style="--s:var(--ok)">CraftAuth API</span></div>
    <p class="cp-muted">Usa la clave pública <code>pk_live_…</code> en apps y webs. La clave secreta <code>sk_live_…</code> se usa solo desde tu servidor.</p>
    <div class="api-url">
      <code>${esc(API)}</code>
      <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="copy" data-copy="${esc(API)}">Copiar URL</button>
    </div>
    <div class="api-grid">
      <div class="api-cred">
        <strong>Clave pública · cliente</strong>
        <div class="api-url"><code>${esc(project.public_key)}</code><button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="copy" data-copy="${esc(project.public_key)}">Copiar pk</button></div>
      </div>
      <div class="api-cred">
        <strong>Clave secreta · servidor</strong>
        <p class="cp-muted">Solo se muestra al crear o rotar el proyecto. No la incrustes en una app.</p>
        <div><button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="project-rotate" data-id="${esc(project.id)}">Rotar clave secreta</button></div>
      </div>
    </div>
    <div><button class="cp-btn go" type="button" data-act="api-ping">Probar conexión con /v1/client/ping</button></div>
    ${ping}
  </section>
  <div class="api-grid">
    <section class="cp-card">
      <div class="cp-head-row"><h2>Endpoints HTTP</h2><span class="cp-muted">JSON · x-api-key</span></div>
      <div class="api-endpoints">${API_ENDPOINTS.map(
        ([method, path, description]) => `<div class="api-endpoint"><span class="method" style="--s:${METHOD_COLORS[method] ?? "var(--v)"}">${method}</span><code>${esc(path)}</code><span>${esc(description)}</span></div>`,
      ).join("")}</div>
    </section>
    <section class="cp-card">
      <div class="cp-head-row"><h2>Ejemplo listo para copiar</h2><span class="cp-muted">${esc(project.name)}</span></div>
      <div class="cp-snippet-tabs" role="tablist" aria-label="Lenguaje del ejemplo">
        ${[["curl", "cURL"], ["js", "JavaScript"], ["python", "Python"]]
          .map(([value, label]) => `<button class="cp-chip ${state.snippet === value ? "is-active" : ""}" type="button" data-snippet="${value}">${label}</button>`)
          .join("")}
      </div>
      <pre class="cp-pre"><code>${esc(apiSnippet(project))}</code></pre>
      <div style="margin-top:12px; display:flex; flex-wrap:wrap; gap:8px">
        <button class="cp-btn cp-btn-ghost cp-btn-small" type="button" data-act="copy-snippet">Copiar ejemplo</button>
        <a class="cp-btn cp-btn-ghost cp-btn-small" href="/sdk/craftauth/README.md" target="_blank" rel="noopener">Guía paso a paso ↗</a>
      </div>
    </section>
  </div>`
}

// ---------- Menú: SDKs ----------

function renderSdkView() {
  const key = state.project?.public_key ?? "pk_live_TU_CLAVE"
  const sdks = [
    {
      lang: "JavaScript",
      color: "#ffb627",
      name: "craftauth.mjs",
      file: "/sdk/craftauth/javascript/craftauth.mjs",
      example: "/sdk/craftauth/javascript/example.mjs",
      desc: "Navegador, Node.js 18+, Bun y Deno. Sin dependencias: usa fetch.",
      add: "Copia craftauth.mjs a tu proyecto e impórtalo. No hace falta instalar nada.",
      snippet: `import { CraftAuth } from "./craftauth.mjs"\n\nconst auth = new CraftAuth({\n  apiKey: "${key}",\n})`,
    },
    {
      lang: "C#",
      color: "#7c5cff",
      name: "CraftAuth.cs",
      file: "/sdk/craftauth/csharp/CraftAuth.cs",
      example: "/sdk/craftauth/csharp/Example.cs",
      desc: ".NET 6 o posterior. Un solo archivo, sin paquetes externos.",
      add: "Copia CraftAuth.cs a tu proyecto .NET y usa using CraftAuth;.",
      snippet: `using CraftAuth;\n\nusing var auth = new CraftAuthClient(\n  API_URL, "${key}");`,
    },
    {
      lang: "C++",
      color: "#22d3ee",
      name: "craftauth.hpp",
      file: "/sdk/craftauth/cpp/craftauth.hpp",
      example: "/sdk/craftauth/cpp/example.cpp",
      desc: "C++17 con libcurl. Una sola cabecera para tu proyecto.",
      add: "Copia craftauth.hpp a tu proyecto y compila con g++ -std=c++17 tu_app.cpp -lcurl.",
      snippet: `#include "craftauth.hpp"\n\ncraftauth::Client auth(\n  API_URL, "${key}");`,
    },
    {
      lang: "Python",
      color: "#10b981",
      name: "craftauth.py",
      file: "/sdk/craftauth/python/craftauth.py",
      example: "/sdk/craftauth/python/example.py",
      desc: "Python 3.8 o posterior. Solo librería estándar, sin instalar nada.",
      add: "Copia craftauth.py a tu proyecto e impórtalo con from craftauth import CraftAuth.",
      snippet: `from craftauth import CraftAuth\n\nauth = CraftAuth(\n  api_key="${key}",\n)`,
    },
    {
      lang: "PHP",
      color: "#8993be",
      name: "CraftAuth.php",
      file: "/sdk/craftauth/php/CraftAuth.php",
      example: "/sdk/craftauth/php/example.php",
      desc: "PHP 8.0 o posterior con la extensión curl. Un solo archivo, sin Composer.",
      add: "Copia CraftAuth.php a tu proyecto, inclúyelo con require_once y usa use CraftAuth\\CraftAuth;.",
      snippet: `require_once "CraftAuth.php";\n\n$auth = new \\CraftAuth\\CraftAuth(\n  "${key}");`,
    },
    {
      lang: "Go",
      color: "#00add8",
      name: "craftauth.go",
      file: "/sdk/craftauth/go/craftauth.go",
      example: "/sdk/craftauth/go/example.go",
      desc: "Go 1.18 o posterior. Solo biblioteca estándar, sin dependencias.",
      add: "Copia craftauth.go a la carpeta del paquete craftauth y usa craftauth.New(\"${key}\").",
      snippet: `import craftauth "craftauth"\n\nauth := craftauth.New(\n  "${key}")`,
    },
    {
      lang: "Java",
      color: "#f89820",
      name: "CraftAuth.java",
      file: "/sdk/craftauth/java/CraftAuth.java",
      example: "/sdk/craftauth/java/Example.java",
      desc: "Java 11 o posterior con java.net.http. Sin librerías externas.",
      add: "Copia CraftAuth.java a tu proyecto y crea new CraftAuth(\"${key}\").",
      snippet: `CraftAuth auth = new CraftAuth(\n  "${key}");`,
    },
    {
      lang: "Ruby",
      color: "#cc342d",
      name: "craftauth.rb",
      file: "/sdk/craftauth/ruby/craftauth.rb",
      example: "/sdk/craftauth/ruby/example.rb",
      desc: "Ruby 2.7 o posterior. Solo librería estándar, sin gemas.",
      add: "Copia craftauth.rb a tu proyecto, usa require_relative y crea CraftAuth::Client.new.",
      snippet: `require_relative "craftauth"\n\nauth = CraftAuth::Client.new(\n  api_key: "${key}")`,
    },
  ]
  return `<div class="cp-card">
    <div class="cp-head-row">
      <div><h2>SDKs oficiales de CraftAuth</h2><p class="cp-muted">JavaScript, C#, C++, Python, PHP, Go, Java y Ruby. Todos incluyen ejemplo y guía de instalación.</p></div>
      <a class="cp-btn go" href="/craftauth-sdk" target="_blank" rel="noopener">Abrir CraftAuth SDKs ↗</a>
    </div>
    <p class="cp-muted">La web de SDKs es otro menú independiente con tus credenciales, descargas, guía y repositorio.</p>
  </div>
  <div class="sdk-grid">${sdks
    .map(
      (sdk) => `<article class="sdk-card" style="--s:${sdk.color}">
        <span class="sdk-lang">${sdk.lang}</span>
        <h3>${sdk.name}</h3>
        <p class="cp-muted">${sdk.desc}</p>
        <pre class="cp-pre"><code>${esc(sdk.snippet)}</code></pre>
        <p class="cp-muted"><strong>Cómo añadir:</strong> ${sdk.add}</p>
        <div class="sdk-links">
          <a class="cp-btn go cp-btn-small" href="${sdk.file}" download>Descargar SDK</a>
          <a href="${sdk.example}" download>Ver ejemplo</a>
          <a href="https://github.com/MEMECRAFT12126/CraftAuth" target="_blank" rel="noopener">GitHub ↗</a>
        </div>
      </article>`,
    )
    .join("")}</div>
  <div class="cp-card">
    <div class="cp-head-row">
      <div><h2>Guía paso a paso</h2><p class="cp-muted">Crea la cuenta, el proyecto, las licencias y los usuarios, y conecta tu app con el SDK.</p></div>
      <a class="cp-btn cp-btn-ghost" href="/sdk/craftauth/README.md" target="_blank" rel="noopener">Abrir guía ↗</a>
    </div>
  </div>`
}

// ---------- Menú: Cuenta ----------

function renderCuentaView() {
  return `<div class="account-grid">
    <section class="cp-card">
      <div class="cp-head-row"><h2>Perfil</h2><span class="cp-pill" style="--s:var(--ok)">Sesión activa</span></div>
      <div class="account-profile">
        <span class="cp-av">${esc(initials(accountName()) || "C")}</span>
        <div><h3 style="font-size:17px">${esc(accountLabel())}</h3><p class="cp-muted">Cuenta de desarrollador de CraftAuth · correo oculto por privacidad</p></div>
      </div>
      <div class="account-rows">
        <div><span>ID de cuenta</span><code class="cp-code">${esc(state.account?.id ?? "—")}</code></div>
        <div><span>Panel</span><span>CraftAuth Panel · web independiente</span></div>
        <div><span>Servicios</span><span>API, licencias, usuarios y SDKs</span></div>
        <div><span>Proyectos</span><span>${state.projects.length}</span></div>
      </div>
      <div style="margin-top:16px; display:flex; flex-wrap:wrap; gap:8px">
        <a class="cp-btn cp-btn-ghost cp-btn-small" href="/craftauth">Sitio CraftAuth ↗</a>
        <a class="cp-btn cp-btn-ghost cp-btn-small" href="/craftauth-sdk">Web de SDKs ↗</a>
        <button class="cp-btn cp-btn-ghost cp-btn-small cp-btn-danger" type="button" data-act="logout">Cerrar sesión</button>
      </div>
    </section>
    <section class="cp-card">
      <div class="cp-head-row"><h2>Cambiar contraseña</h2></div>
      <p class="cp-muted" style="margin-bottom:14px">Al cambiarla se cierran las demás sesiones abiertas de tu cuenta.</p>
      <form id="cp-password-form" class="cp-form-stack" novalidate>
        <label>Contraseña actual<input name="currentPassword" type="password" autocomplete="current-password" required /></label>
        <label>Nueva contraseña<input name="newPassword" type="password" autocomplete="new-password" placeholder="Mínimo 8, letra y número" required /></label>
        <label>Repite la nueva contraseña<input name="confirmPassword" type="password" autocomplete="new-password" required /></label>
        <p id="account-error" class="cp-form-error" role="alert" hidden></p>
        <div><button class="cp-btn go" type="submit">Actualizar contraseña</button></div>
      </form>
    </section>
  </div>`
}

const VIEW_RENDERERS = {
  resumen: renderResumenView,
  proyectos: renderProyectosView,
  licencias: renderLicenciasView,
  usuarios: renderUsuariosView,
  api: renderApiView,
  sdk: renderSdkView,
  cuenta: renderCuentaView,
}

// ---------- Eventos de vista y cabecera ----------

$("#cp-primary")?.addEventListener("click", () => {
  const action = $("#cp-primary")?.dataset.action
  if (action === "project") openDialog("dlg-project")
  else if (action === "license" && state.project) {
    setFormError("license-error", "")
    openDialog("dlg-license")
  } else if (action === "user" && state.project) {
    setFormError("user-error", "")
    openDialog("dlg-user")
  }
})

projectSelect?.addEventListener("change", () => {
  void selectProject(projectSelect.value)
})

$("#cp-theme")?.addEventListener("click", toggleTheme)

viewRoot?.addEventListener("input", (event) => {
  const target = event.target
  if (target.id === "lic-search") {
    state.licenseSearch = target.value
    refreshLicenseRows()
  } else if (target.id === "user-search") {
    state.userSearch = target.value
    refreshUserRows()
  }
})

viewRoot?.addEventListener("change", (event) => {
  const target = event.target
  if (target.id === "lic-category-filter") {
    state.licenseCategory = target.value
    refreshLicenseRows()
  }
})

viewRoot?.addEventListener("submit", (event) => {
  if (event.target.id === "cp-password-form") {
    event.preventDefault()
    void changePassword(event.target)
  }
})

viewRoot?.addEventListener("click", (event) => {
  const filter = event.target.closest("[data-license-filter]")
  if (filter) {
    state.licenseFilter = filter.dataset.licenseFilter ?? "todas"
    render()
    return
  }
  const snippet = event.target.closest("[data-snippet]")
  if (snippet) {
    state.snippet = snippet.dataset.snippet === "js" ? "js" : snippet.dataset.snippet === "python" ? "python" : "curl"
    render()
    return
  }
  const button = event.target.closest("[data-act]")
  if (!button) return
  const action = button.dataset.act
  const id = button.dataset.id
  if (action === "copy") void copyText(button.dataset.copy ?? "", button)
  else if (action === "copy-notice") {
    const keys = state.notice?.type === "licenses" ? state.notice.keys : state.notice?.usernames ?? []
    void copyText(keys.join("\n"), button)
  } else if (action === "copy-snippet" && state.project) void copyText(apiSnippet(state.project), button)
  else if (action === "dismiss-notice") {
    state.notice = null
    render()
  } else if (action === "api-ping") void pingApi()
  else if (action === "project") openDialog("dlg-project")
  else if (action === "license" && state.project) openDialog("dlg-license")
  else if (action === "user" && state.project) openDialog("dlg-user")
  else if (action === "open-project-licenses" && id) void openProjectLicenses(id)
  else if (action === "project-rename" && id) {
    const project = state.projects.find((item) => item.id === id)
    if (!project) return
    state.renameProjectId = id
    setFormError("rename-error", "")
    const input = $("#rename-name")
    if (input) input.value = project.name
    openDialog("dlg-rename")
  } else if (action === "project-rotate" && id) void rotateSecret(id)
  else if (action === "project-delete" && id) void deleteProject(id)
  else if (action === "lic-revoke" || action === "lic-reactivate") void toggleLicense(id)
  else if (action === "lic-reset") void resetLicense(id)
  else if (action === "lic-delete") void deleteLicense(id)
  else if (action === "user-block" || action === "user-unblock") void toggleUser(id)
  else if (action === "user-expiry") void editUserExpiry(id)
  else if (action === "user-delete") void deleteUser(id)
  else if (action === "logout") $("#cp-logout")?.click()
})

// ---------- Animaciones y fondo del acceso ----------

function animateCounters() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  for (const node of document.querySelectorAll("#cp-view [data-count]")) {
    const value = Number(node.dataset.count) || 0
    const start = performance.now()
    const step = (now) => {
      const progress = Math.max(0, Math.min(1, (now - start) / 800))
      node.textContent = String(Math.round(value * (1 - (1 - progress) ** 3)))
      if (progress < 1) requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }
}

document.addEventListener("pointerdown", (event) => {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const target = event.target.closest?.("button, .cp-btn, .cp-nav a")
  if (!target) return
  const rect = target.getBoundingClientRect()
  const ripple = document.createElement("span")
  ripple.className = "rip"
  ripple.style.left = `${event.clientX - rect.left}px`
  ripple.style.top = `${event.clientY - rect.top}px`
  target.append(ripple)
  setTimeout(() => ripple.remove(), 600)
})

document.addEventListener("pointermove", (event) => {
  const card = event.target.closest?.(".cp-card")
  if (!card) return
  const rect = card.getBoundingClientRect()
  card.style.setProperty("--mx", `${event.clientX - rect.left}px`)
  card.style.setProperty("--my", `${event.clientY - rect.top}px`)
})

loginView?.addEventListener("pointermove", (event) => {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const pass = $("#lp-pass")
  if (!pass) return
  pass.style.setProperty("--y", `${((event.clientX / window.innerWidth) - 0.5) * 30}deg`)
  pass.style.setProperty("--x", `${(0.5 - (event.clientY / window.innerHeight)) * 24}deg`)
})

function initCanvas() {
  const canvas = $("#lp-canvas")
  const ctx = canvas?.getContext("2d")
  if (!canvas || !ctx) return
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  const dots = Array.from({ length: 42 }, () => ({
    x: Math.random(),
    y: Math.random(),
    a: (Math.random() - 0.5) / 1500,
    b: (Math.random() - 0.5) / 1500,
  }))
  function drawNet() {
    if (loginView.hidden) return
    const width = (canvas.width = canvas.clientWidth)
    const height = (canvas.height = canvas.clientHeight)
    if (!width || !height) return
    ctx.clearRect(0, 0, width, height)
    ctx.fillStyle = "#c8bbff"
    for (const dot of dots) {
      if (!calm) {
        dot.x = (dot.x + dot.a + 1) % 1
        dot.y = (dot.y + dot.b + 1) % 1
      }
      ctx.beginPath()
      ctx.arc(dot.x * width, dot.y * height, 1.8, 0, Math.PI * 2)
      ctx.fill()
      for (const other of dots) {
        const distance = Math.hypot((dot.x - other.x) * width, (dot.y - other.y) * height)
        if (distance < 110) {
          ctx.strokeStyle = `rgba(150, 130, 255, ${((1 - distance / 110) * 0.3).toFixed(3)})`
          ctx.beginPath()
          ctx.moveTo(dot.x * width, dot.y * height)
          ctx.lineTo(other.x * width, other.y * height)
          ctx.stroke()
        }
      }
    }
  }
  if (calm) {
    drawNet()
    window.addEventListener("resize", drawNet)
  } else {
    const loop = () => {
      drawNet()
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  }
}

// ---------- Arranque ----------

async function boot() {
  initTheme()
  initDialogs()
  initCanvas()
  if (new URLSearchParams(location.search).has("registro")) state.authMode = "register"
  renderLoginMode()
  if (!loadSession()) {
    showLogin("")
    return
  }
  try {
    const data = await api("/v1/auth/me")
    state.account = data.account ?? state.account
    await reloadData({ render: false })
    showApp()
  } catch (error) {
    if (state.token) {
      clearSession()
      showLogin(errorMessage(error))
    }
  }
}

void boot()
