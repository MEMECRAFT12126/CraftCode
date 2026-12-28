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
let resetTurnstile = () => {}
let turnstileToken = ""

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
    if (error.status === 401) {
      token = null
      sessionStorage.removeItem(TOKEN_KEY)
      showLogin("La sesión expiró. Vuelve a entrar.")
      return false
    }
    if (error.status === 403) {
      token = null
      sessionStorage.removeItem(TOKEN_KEY)
      showLogin("Esta cuenta no tiene permisos de administrador.")
      return false
    }
    setStatus(`No se pudo cargar el estado: ${error.message}`)
    return false
  }
}

async function enterPanel(email) {
  userLabel.textContent = email ? `Sesión iniciada como ${email}.` : ""
  showPanel()
  await loadStatus()
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault()
  loginError.hidden = true
  loginError.textContent = ""
  const email = emailInput.value.trim()
  const password = passwordInput.value
  if (!email || !password) {
    loginError.textContent = "Escribe tu correo y tu contraseña."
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
          ? "Correo o contraseña incorrectos."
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
    if (error.status === 401 || error.status === 403) {
      token = null
      sessionStorage.removeItem(TOKEN_KEY)
      showLogin(error.status === 403 ? "Esta cuenta no tiene permisos de administrador." : "La sesión expiró. Vuelve a entrar.")
      return
    }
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
    announceStatus.textContent = `Mensaje enviado a todos los usuarios: «${announcement?.message ?? message}» (${when}).`
    announceLast.textContent = announcement
      ? `Último mensaje enviado: «${announcement.message}» (${new Date(announcement.created_at).toLocaleString("es-ES")}).`
      : announceLast.textContent
  } catch (error) {
    if (error.status === 401 || error.status === 403) {
      token = null
      sessionStorage.removeItem(TOKEN_KEY)
      showLogin(error.status === 403 ? "Esta cuenta no tiene permisos de administrador." : "La sesión expiró. Vuelve a entrar.")
      return
    }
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
    if (error.status === 401 || error.status === 403) {
      token = null
      sessionStorage.removeItem(TOKEN_KEY)
      showLogin(error.status === 403 ? "Esta cuenta no tiene permisos de administrador." : "La sesión expiró. Vuelve a entrar.")
      return
    }
    updateStatus.textContent = `No se pudo enviar la actualización: ${error.message}`
  } finally {
    updateButton.disabled = false
  }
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
    const ok = await loadStatus()
    if (ok) {
      try {
        const me = await api("/auth/me")
        userLabel.textContent = `Sesión iniciada como ${me.user.email}.`
      } catch {
        // The status request already proved the session; the email label is optional.
      }
    }
  })()
} else {
  showLogin()
}
