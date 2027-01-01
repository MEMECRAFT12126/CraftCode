// CraftAuth SDKs: web propia de SDKs de CraftAuth. Usa la misma sesión de CraftAuth
// (localStorage "craftauth_session") para mostrar las credenciales del proyecto.

import "../site.js"

const API = (
  typeof __CRAFTAUTH_API_URL__ === "string" ? __CRAFTAUTH_API_URL__ : "https://craftauth-api-production.bddjf00.workers.dev"
).replace(/\/+$/, "")

const STORAGE_KEY = "craftauth_session"
const PROJECT_KEY = "craftauth_sdk_project"

const ERROR_MESSAGES = {
  invalid_email: "El correo no parece válido.",
  password_required: "La contraseña es obligatoria.",
  password_too_short: "La contraseña debe tener al menos 8 caracteres.",
  password_too_long: "La contraseña es demasiado larga.",
  password_weak: "La contraseña debe incluir al menos una letra y un número.",
  email_taken: "Ese correo ya está registrado.",
  invalid_credentials: "Correo o contraseña incorrectos.",
  rate_limited: "Demasiados intentos seguidos. Espera unos minutos.",
  unauthorized: "Tu sesión ha caducado. Vuelve a entrar.",
}

const state = {
  token: null,
  account: null,
  projects: [],
  activeProjectId: null,
  authMode: "login",
}

function $(selector) {
  return document.querySelector(selector)
}

const nav = $("#co-nav")
const menuToggle = $(".co-menu-toggle")
const apiUrlEl = $("#co-api-url")
const apiCopy = $("#co-api-copy")
const publicKeyEl = $("#co-public-key")
const publicCopy = $("#co-public-copy")
const projectTitle = $("#co-cred-project")
const projectCounts = $("#co-cred-counts")
const sessionBadge = $("#co-session-badge")
const authBox = $("#co-auth-box")
const authForm = $("#co-auth-form")
const authError = $("#co-auth-error")
const authSubmit = $("#co-auth-submit")
const sessionBox = $("#co-session-box")
const accountEmail = $("#co-account-email")
const logoutButton = $("#co-logout")
const projectsList = $("#co-projects-list")
const projectsHint = $("#co-side-projects-hint")
const noProjects = $("#co-no-projects")

// ---------- Menú propio de CraftAuth SDKs ----------

function setMenu(open) {
  nav?.classList.toggle("open", open)
  menuToggle?.setAttribute("aria-expanded", String(open))
  menuToggle?.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú")
}

menuToggle?.addEventListener("click", () => setMenu(!nav?.classList.contains("open")))
nav?.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => setMenu(false)))

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && nav?.classList.contains("open")) setMenu(false)
})

document.addEventListener("click", (event) => {
  if (!nav?.classList.contains("open")) return
  if (event.target instanceof Node && menuToggle?.contains(event.target)) return
  if (event.target instanceof Node && nav.contains(event.target)) return
  setMenu(false)
})

const navLinks = [...document.querySelectorAll("#co-nav a[href^='#']")]
const sections = navLinks.map((link) => document.querySelector(link.getAttribute("href"))).filter(Boolean)
if ("IntersectionObserver" in window && sections.length > 0) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        navLinks.forEach((link) => link.classList.toggle("is-current", link.getAttribute("href") === `#${entry.target.id}`))
      }
    },
    { rootMargin: "-28% 0px -62% 0px" },
  )
  sections.forEach((section) => observer.observe(section))
}

// ---------- Sesión compartida con CraftAuth ----------

function clearSession() {
  state.token = null
  state.account = null
  state.projects = []
  state.activeProjectId = null
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(PROJECT_KEY)
  } catch {
    // almacenamiento no disponible
  }
}

function saveSession(data) {
  if (!data || typeof data.token !== "string") throw new Error("CraftAuth no devolvió una sesión válida.")
  state.token = data.token
  state.account = data.account ?? null
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ token: data.token, account: data.account ?? null, expires_at: data.expires_at }),
    )
  } catch {
    // almacenamiento no disponible
  }
}

function loadStoredSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return false
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed.token !== "string") {
      localStorage.removeItem(STORAGE_KEY)
      return false
    }
    if (typeof parsed.expires_at !== "number" || parsed.expires_at <= Date.now()) {
      localStorage.removeItem(STORAGE_KEY)
      return false
    }
    state.token = parsed.token
    state.account = parsed.account ?? null
    try {
      state.activeProjectId = localStorage.getItem(PROJECT_KEY)
    } catch {
      state.activeProjectId = null
    }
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
      renderAuth()
      renderProjects()
    }
    const error = new Error(ERROR_MESSAGES[data?.code] ?? data?.error ?? `Error HTTP ${response.status}`)
    error.status = response.status
    error.code = data?.code
    throw error
  }
  return data
}

// ---------- Credenciales y proyectos ----------

function setAuthError(message) {
  if (!authError) return
  authError.textContent = message ?? ""
  authError.hidden = !message
}

function renderAuthMode() {
  document.querySelectorAll("[data-co-auth-mode]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.coAuthMode === state.authMode)
  })
  if (authSubmit) authSubmit.textContent = state.authMode === "login" ? "Entrar" : "Crear cuenta"
  const password = authForm?.elements?.password
  if (password) password.autocomplete = state.authMode === "login" ? "current-password" : "new-password"
}

function renderAuth() {
  const signedIn = Boolean(state.token)
  if (authBox) authBox.hidden = signedIn
  if (sessionBox) sessionBox.hidden = !signedIn
  if (sessionBadge) {
    sessionBadge.textContent = signedIn ? "Conectado" : "Sin sesión"
    sessionBadge.classList.toggle("is-on", signedIn)
  }
  if (accountEmail) {
    const email = String(state.account?.email ?? "").trim()
    const local = email.includes("@") ? email.split("@")[0] : email
    const label = local.replace(/[._-]+/g, " ").trim()
    accountEmail.textContent = label ? label.charAt(0).toUpperCase() + label.slice(1) : "Cuenta CraftAuth"
  }
  if (!signedIn) {
    if (projectTitle) projectTitle.textContent = "Sin sesión iniciada"
    if (projectCounts) projectCounts.textContent = "Entra para cargar las claves de tu proyecto."
    if (publicKeyEl) publicKeyEl.textContent = "Inicia sesión para verla"
    if (publicCopy) publicCopy.disabled = true
    if (noProjects) noProjects.hidden = true
  }
}

function activeProject() {
  return state.projects.find((project) => project.id === state.activeProjectId) ?? null
}

function renderProjects() {
  if (!projectsList) return
  projectsList.replaceChildren()
  if (!state.token) {
    if (projectsHint) {
      projectsHint.textContent = "Inicia sesión para ver tus proyectos."
      projectsHint.hidden = false
    }
    return
  }
  if (state.projects.length === 0) {
    if (projectsHint) {
      projectsHint.textContent = "Sin proyectos todavía."
      projectsHint.hidden = false
    }
    if (projectTitle) projectTitle.textContent = "Sin proyectos"
    if (projectCounts) projectCounts.textContent = "Crea un proyecto en CraftAuth para obtener tus claves."
    if (publicKeyEl) publicKeyEl.textContent = "—"
    if (publicCopy) publicCopy.disabled = true
    if (noProjects) noProjects.hidden = false
    return
  }
  if (projectsHint) projectsHint.hidden = true
  if (noProjects) noProjects.hidden = true
  for (const project of state.projects) {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "co-project-btn"
    button.classList.toggle("is-active", project.id === state.activeProjectId)
    const name = document.createElement("span")
    name.textContent = project.name
    const meta = document.createElement("small")
    meta.textContent = `${project.counts?.licenses ?? 0} lic · ${project.counts?.users ?? 0} usr`
    button.append(name, meta)
    button.addEventListener("click", () => selectProject(project.id))
    projectsList.append(button)
  }
}

function renderProject() {
  const project = activeProject()
  if (!project) return
  if (projectTitle) projectTitle.textContent = project.name
  if (projectCounts) {
    const counts = project.counts ?? {}
    projectCounts.textContent = `${counts.active_licenses ?? 0} licencias activas de ${counts.licenses ?? 0} · ${counts.users ?? 0} usuarios`
  }
  if (publicKeyEl) publicKeyEl.textContent = project.public_key ?? "—"
  if (publicCopy) publicCopy.disabled = !project.public_key
}

function selectProject(projectId) {
  state.activeProjectId = projectId
  try {
    localStorage.setItem(PROJECT_KEY, projectId)
  } catch {
    // almacenamiento no disponible
  }
  renderProjects()
  renderProject()
}

async function loadProjects() {
  const data = await api("/v1/projects")
  state.projects = data?.projects ?? []
  const saved = state.activeProjectId
  if (saved && state.projects.some((project) => project.id === saved)) {
    state.activeProjectId = saved
  } else {
    state.activeProjectId = state.projects[0]?.id ?? null
  }
  renderProjects()
  renderProject()
}

// ---------- Acceso con CraftAuth ----------

document.querySelectorAll("[data-co-auth-mode]").forEach((button) => {
  button.addEventListener("click", () => {
    state.authMode = button.dataset.coAuthMode === "register" ? "register" : "login"
    setAuthError("")
    renderAuthMode()
  })
})

authForm?.addEventListener("submit", async (event) => {
  event.preventDefault()
  setAuthError("")
  const email = String(authForm.elements.email?.value ?? "").trim()
  const password = String(authForm.elements.password?.value ?? "")
  if (!email || !password) {
    setAuthError("Escribe tu correo y tu contraseña.")
    return
  }
  if (authSubmit) authSubmit.disabled = true
  if (authSubmit) authSubmit.textContent = state.authMode === "login" ? "Entrando…" : "Creando…"
  try {
    const data = await api(state.authMode === "login" ? "/v1/auth/login" : "/v1/auth/register", {
      method: "POST",
      body: { email, password },
      auth: false,
    })
    saveSession(data)
    authForm.reset()
    renderAuth()
    if (projectTitle) projectTitle.textContent = "Cargando proyecto…"
    if (projectCounts) projectCounts.textContent = "Leyendo tus credenciales de CraftAuth…"
    await loadProjects()
  } catch (error) {
    setAuthError(error instanceof Error && error.message ? error.message : "No se pudo completar la acción.")
  } finally {
    if (authSubmit) authSubmit.disabled = false
    renderAuthMode()
  }
})

logoutButton?.addEventListener("click", async () => {
  logoutButton.disabled = true
  try {
    if (state.token) await api("/v1/auth/logout", { method: "POST" })
  } catch {
    // cerramos la sesión local aunque la API no responda
  }
  clearSession()
  renderAuth()
  renderProjects()
  logoutButton.disabled = false
})

// ---------- Copiar credenciales ----------

async function copyText(value, button) {
  if (!value || !button) return
  let copied = false
  try {
    await navigator.clipboard.writeText(value)
    copied = true
  } catch {
    copied = false
  }
  const original = button.dataset.label ?? button.textContent
  button.dataset.label = original
  button.textContent = copied ? "Copiado" : "Copia manualmente"
  setTimeout(() => {
    button.textContent = original
  }, 1500)
}

apiCopy?.addEventListener("click", () => {
  void copyText(API, apiCopy)
})

publicCopy?.addEventListener("click", () => {
  void copyText(activeProject()?.public_key ?? "", publicCopy)
})

// ---------- Arranque ----------

async function init() {
  if (apiUrlEl) apiUrlEl.textContent = API
  renderAuthMode()
  if (!loadStoredSession()) {
    renderAuth()
    renderProjects()
    return
  }
  renderAuth()
  renderProjects()
  if (projectTitle) projectTitle.textContent = "Cargando proyecto…"
  if (projectCounts) projectCounts.textContent = "Leyendo tus credenciales de CraftAuth…"
  try {
    await loadProjects()
  } catch (error) {
    if (!state.token) return
    if (projectTitle) projectTitle.textContent = "No se pudieron cargar las credenciales"
    if (projectCounts) projectCounts.textContent = error instanceof Error && error.message ? error.message : "Inténtalo de nuevo."
  }
}

void init()
