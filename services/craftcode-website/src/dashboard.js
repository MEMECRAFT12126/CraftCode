const TOKEN_KEY = "craftcode_token"
const params = new URLSearchParams(location.search)
const API = params.get("api") ?? __ACCOUNT_API_URL__

const loginView = document.querySelector("#login-view")
const appView = document.querySelector("#app-view")
const loginForm = document.querySelector("#login-form")
const emailInput = document.querySelector("#email")
const passwordInput = document.querySelector("#password")
const loginError = document.querySelector("#login-error")
const loginSubmit = document.querySelector("#login-submit")
const toggleRegister = document.querySelector("#toggle-register")
const confirmField = document.querySelector("#confirm-field")
const passwordConfirm = document.querySelector("#password-confirm")
const userEmail = document.querySelector("#user-email")
const logoutButton = document.querySelector("#logout-button")
const refreshButton = document.querySelector("#refresh-button")
const statusMessage = document.querySelector("#status-message")
const devicesList = document.querySelector("#devices-list")
const sessionsList = document.querySelector("#sessions-list")
const sessionsFilter = document.querySelector("#sessions-filter")
const transcriptPanel = document.querySelector("#transcript-panel")
const transcriptTitle = document.querySelector("#transcript-title")
const transcriptMeta = document.querySelector("#transcript-meta")
const transcriptMessages = document.querySelector("#transcript-messages")
const clearSessionButton = document.querySelector("#clear-session")
const backButton = document.querySelector("#back-button")
const oauthList = document.querySelector("#oauth-list")
const oauthButtons = document.querySelector("#oauth-buttons")
const confirmPanel = document.querySelector("#confirm-panel")
const confirmButton = document.querySelector("#confirm-button")
const confirmError = document.querySelector("#confirm-error")
const confirmCancel = document.querySelector("#confirm-cancel")

let token = localStorage.getItem(TOKEN_KEY)
let user = null
let devices = []
let sessions = []
let selectedDeviceId = null
let registering = false

function emptyState(message) {
  const empty = document.createElement("p")
  empty.className = "empty"
  empty.textContent = message
  return empty
}

function setStatus(message) {
  statusMessage.textContent = message ?? ""
}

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
    const error = new Error(data?.error ?? `HTTP ${response.status}`)
    error.status = response.status
    throw error
  }
  return data
}

function showLogin(message) {
  appView.hidden = true
  loginView.hidden = false
  loginError.textContent = message ?? ""
  loginError.hidden = !message
}

function showApp() {
  loginView.hidden = true
  appView.hidden = false
}

function enterApp(tokenValue, userData) {
  token = tokenValue
  user = userData
  localStorage.setItem(TOKEN_KEY, token)
  userEmail.textContent = user.email
  showApp()
  refresh()
}

const GOOGLE_LOGO_SVG = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.44c-.57 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.9 9.98.08 13.2.08 16.5s.82 6.52 2.48 9.09l7.97-6.09z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.29-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'

function providerLogo(id) {
  if (id === "google") return GOOGLE_LOGO_SVG
  return ""
}

async function loadOAuthProviders() {
  try {
    const data = await api("/auth/providers")
    const providers = data?.providers ?? []
    if (providers.length === 0) {
      oauthButtons.hidden = true
      return
    }
    oauthButtons.hidden = false
    oauthList.replaceChildren()
    for (const provider of providers) {
      const button = document.createElement("button")
      button.type = "button"
      button.className = "button button-quiet oauth-provider-button"
      button.style.display = "flex"
      button.style.alignItems = "center"
      button.style.justifyContent = "center"
      button.style.gap = "8px"
      button.style.width = "100%"
      const logo = providerLogo(provider.id)
      if (logo) {
        const logoEl = document.createElement("span")
        logoEl.setAttribute("aria-hidden", "true")
        logoEl.innerHTML = logo
        button.append(logoEl)
      }
      button.append(document.createTextNode(`Iniciar con ${provider.name}`))
      button.addEventListener("click", () => {
        location.href = `${API}/auth/${provider.id}/start`
      })
      oauthList.append(button)
    }
  } catch {
    oauthButtons.hidden = true
  }
}

function showConfirm(nonce) {
  loginView.hidden = false
  appView.hidden = true
  confirmPanel.hidden = false
  confirmError.hidden = true
  pendingConfirmNonce = nonce
}

let pendingConfirmNonce = null

function relativeTime(timestamp) {
  const diff = Date.now() - timestamp
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return "ahora"
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  const days = Math.floor(hours / 24)
  if (days < 30) return `hace ${days} d`
  return new Date(timestamp).toLocaleDateString("es-ES")
}

function deviceName(deviceId) {
  return devices.find((device) => device.id === deviceId)?.name ?? deviceId
}

function roleLabel(role) {
  switch (role) {
    case "user":
      return "Tú"
    case "assistant":
      return "CraftCode"
    case "system":
    case "synthetic":
      return "Sistema"
    case "compaction":
      return "Compacción"
    case "idle":
      return "Inactivo"
    default:
      return role ? role[0].toUpperCase() + role.slice(1) : "Mensaje"
  }
}

function summarize(value) {
  if (typeof value === "string") return value
  if (value === undefined || value === null) return ""
  if (Array.isArray(value)) {
    return value
      .map((item) => (item && typeof item === "object" && typeof item.text === "string" ? item.text : JSON.stringify(item)))
      .join("\n")
  }
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max)}\n\n… (truncado)` : text
}

function preBlock(text) {
  const pre = document.createElement("pre")
  pre.textContent = truncate(text, 8000)
  return pre
}

function partDetails(summary, body, emptyMessage = "Sin contenido") {
  const details = document.createElement("details")
  details.className = "part"
  const summaryElement = document.createElement("summary")
  summaryElement.textContent = summary
  details.append(summaryElement)
  const bodyElement = document.createElement("div")
  bodyElement.className = "part-body"
  const pre = document.createElement("pre")
  pre.textContent = body || emptyMessage
  bodyElement.append(pre)
  details.append(bodyElement)
  return details
}

function toolDetails(data) {
  const name = typeof data.name === "string" ? data.name : "herramienta"
  const state = data.state ?? {}
  const status = typeof state.status === "string" ? state.status : "en curso"
  const details = document.createElement("details")
  details.className = "part"
  const summaryElement = document.createElement("summary")
  summaryElement.textContent = `Herramienta: ${name} · ${status}`
  details.append(summaryElement)
  const body = document.createElement("div")
  body.className = "part-body"
  const input = summarize(state.input)
  const output = summarize(state.output ?? state.content)
  if (input) {
    const label = document.createElement("div")
    label.className = "meta"
    label.textContent = "Entrada"
    body.append(label, preBlock(input))
  }
  if (output) {
    const label = document.createElement("div")
    label.className = "meta"
    label.textContent = "Salida"
    body.append(label, preBlock(output))
  }
  if (!input && !output) body.append(preBlock("Sin detalles"))
  details.append(body)
  return details
}

function messageText(message) {
  const direct = typeof message.data?.text === "string" ? message.data.text : ""
  const partTexts = (message.parts ?? [])
    .filter((part) => part.type === "text" && typeof part.data?.text === "string")
    .map((part) => part.data.text)
  if (direct.length > 0) return direct
  return partTexts.join("\n\n")
}

function renderMessage(message) {
  const wrapper = document.createElement("div")
  wrapper.className = "msg"
  if (message.role === "user") wrapper.classList.add("user")
  else if (message.role === "assistant") wrapper.classList.add("assistant")
  else wrapper.classList.add("system")

  const meta = document.createElement("div")
  meta.className = "meta"
  meta.textContent = `${roleLabel(message.role)} · ${new Date(message.time_created).toLocaleString("es-ES")}`
  wrapper.append(meta)

  const text = messageText(message)
  if (text) {
    const bubble = document.createElement("div")
    bubble.className = "bubble"
    bubble.textContent = text
    wrapper.append(bubble)
  }

  for (const part of message.parts ?? []) {
    if (part.type === "text") continue
    if (part.type === "reasoning") wrapper.append(partDetails("Razonamiento", part.data?.text))
    else if (part.type === "tool") wrapper.append(toolDetails(part.data))
    else wrapper.append(partDetails(part.type || "Parte", summarize(part.data)))
  }

  transcriptMessages.append(wrapper)
}

function renderMessages(messages) {
  transcriptMessages.replaceChildren()
  if (messages.length === 0) {
    transcriptMessages.append(emptyState("Esta sesión no tiene mensajes sincronizados."))
    return
  }
  for (const message of messages) renderMessage(message)
}

function renderDevices() {
  devicesList.replaceChildren()
  if (devices.length === 0) {
    devicesList.append(emptyState("Aún no hay computadoras registradas. Ejecuta `craftcode-cloud-gateway register` en tu PC."))
    return
  }
  for (const device of devices) {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "row"
    if (device.id === selectedDeviceId) button.classList.add("selected")

    const title = document.createElement("span")
    title.className = "row-title"
    title.textContent = device.name || device.hostname || device.id

    const meta = document.createElement("span")
    meta.className = "row-meta"
    const platform = device.platform ?? "sin plataforma"
    const seen = device.last_seen_at ? `visto ${relativeTime(device.last_seen_at)}` : "sin latido"
    meta.textContent = `${platform} · ${device.hostname ?? "sin host"} · ${seen}`

    const count = document.createElement("span")
    count.className = "row-count"
    count.textContent = `${sessions.filter((session) => session.device_id === device.id).length} sesiones`

    button.append(title, meta, count)
    button.addEventListener("click", () => {
      selectedDeviceId = selectedDeviceId === device.id ? null : device.id
      renderDevices()
      renderSessions()
    })
    devicesList.append(button)
  }
}

function renderSessions() {
  sessionsList.replaceChildren()
  const visible = selectedDeviceId ? sessions.filter((session) => session.device_id === selectedDeviceId) : sessions
  if (selectedDeviceId) {
    sessionsFilter.hidden = false
    sessionsFilter.textContent = `Filtrando por ${deviceName(selectedDeviceId)}`
  } else {
    sessionsFilter.hidden = true
    sessionsFilter.textContent = ""
  }
  if (visible.length === 0) {
    sessionsList.append(emptyState(selectedDeviceId ? "Esta computadora aún no tiene sesiones sincronizadas." : "Aún no hay sesiones sincronizadas. Ejecuta `craftcode-cloud-gateway sync` en tu PC."))
    return
  }
  for (const session of visible) {
    const button = document.createElement("button")
    button.type = "button"
    button.className = "row"

    const title = document.createElement("span")
    title.className = "row-title"
    title.textContent = session.title || "Sin título"

    const meta = document.createElement("span")
    meta.className = "row-meta"
    meta.textContent = `${deviceName(session.device_id)} · ${session.directory ?? "carpeta desconocida"} · ${relativeTime(session.time_updated)}`

    const count = document.createElement("span")
    count.className = "row-count"
    count.textContent = "Ver transcripción"

    button.append(title, meta, count)
    button.addEventListener("click", () => openTranscript(session))
    sessionsList.append(button)
  }
}

async function refresh() {
  setStatus("Cargando sesiones…")
  try {
    const [devicesData, sessionsData] = await Promise.all([api("/devices"), api("/sessions")])
    devices = devicesData.devices
    sessions = sessionsData.sessions
    if (selectedDeviceId && !devices.some((device) => device.id === selectedDeviceId)) selectedDeviceId = null
    renderDevices()
    renderSessions()
    setStatus("")
  } catch (error) {
    if (error.status === 401) {
      token = null
      localStorage.removeItem(TOKEN_KEY)
      showLogin("La sesión expiró. Vuelve a entrar.")
      return
    }
    setStatus(`No se pudo cargar la información: ${error.message}`)
  }
}

async function openTranscript(session) {
  transcriptPanel.hidden = false
  transcriptTitle.textContent = session.title || "Sin título"
  const device = devices.find((item) => item.id === session.device_id)
  transcriptMeta.textContent = `${device?.name ?? session.device_id} · ${session.directory ?? "carpeta desconocida"} · ${new Date(session.time_updated).toLocaleString("es-ES")}`
  transcriptMessages.replaceChildren()
  setStatus("Cargando transcripción…")
  try {
    const data = await api(`/devices/${encodeURIComponent(session.device_id)}/sessions/${encodeURIComponent(session.session_id)}/messages`)
    renderMessages(data.messages ?? [])
    setStatus("")
    transcriptPanel.scrollIntoView({ behavior: "smooth", block: "start" })
  } catch (error) {
    setStatus(`No se pudo cargar la transcripción: ${error.message}`)
  }
}

toggleRegister.addEventListener("click", () => {
  registering = !registering
  confirmField.hidden = !registering
  passwordConfirm.required = registering
  loginSubmit.textContent = registering ? "Crear cuenta" : "Entrar"
  toggleRegister.textContent = registering ? "¿Ya tienes cuenta? Entra" : "¿No tienes cuenta? Créala"
  loginError.hidden = true
})

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault()
  loginError.hidden = true
  loginSubmit.disabled = true
  try {
    const email = emailInput.value.trim()
    const password = passwordInput.value
    if (registering && passwordConfirm.value !== password) {
      loginError.textContent = "Las contraseñas no coinciden."
      loginError.hidden = false
      return
    }
    const data = await api(registering ? "/auth/register" : "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    })
    token = data.token
    user = data.user
    localStorage.setItem(TOKEN_KEY, token)
    passwordInput.value = ""
    passwordConfirm.value = ""
    showApp()
    userEmail.textContent = user.email
    await refresh()
  } catch (error) {
    loginError.textContent = error.message
    loginError.hidden = false
  } finally {
    loginSubmit.disabled = false
  }
})

logoutButton.addEventListener("click", async () => {
  try {
    if (token) await api("/auth/logout", { method: "POST" })
  } catch {
    // La sesión local se cierra igual aunque la petición falle.
  }
  token = null
  user = null
  devices = []
  sessions = []
  selectedDeviceId = null
  transcriptPanel.hidden = true
  transcriptMessages.replaceChildren()
  registering = false
  confirmField.hidden = true
  passwordConfirm.required = false
  loginSubmit.textContent = "Entrar"
  toggleRegister.textContent = "¿No tienes cuenta? Créala"
  localStorage.removeItem(TOKEN_KEY)
  showLogin()
})

clearSessionButton.addEventListener("click", () => {
  token = null
  user = null
  devices = []
  sessions = []
  selectedDeviceId = null
  transcriptPanel.hidden = true
  transcriptMessages.replaceChildren()
  registering = false
  confirmField.hidden = true
  passwordConfirm.required = false
  loginSubmit.textContent = "Entrar"
  toggleRegister.textContent = "¿No tienes cuenta? Créala"
  localStorage.removeItem(TOKEN_KEY)
  showLogin("Sesión limpiada. Inicia sesión de nuevo.")
})

refreshButton.addEventListener("click", () => refresh())
backButton.addEventListener("click", () => {
  transcriptPanel.hidden = true
  transcriptMessages.replaceChildren()
  setStatus("")
})

confirmButton.addEventListener("click", async () => {
  if (!pendingConfirmNonce) return
  confirmError.hidden = true
  confirmButton.disabled = true
  try {
    const data = await api("/auth/confirm", {
      method: "POST",
      body: JSON.stringify({ nonce: pendingConfirmNonce }),
    })
    enterApp(data.token, data.user)
  } catch (error) {
    confirmError.textContent = error.message
    confirmError.hidden = false
  } finally {
    confirmButton.disabled = false
  }
})

confirmCancel.addEventListener("click", () => {
  pendingConfirmNonce = null
  confirmPanel.hidden = true
  showLogin()
  loadOAuthProviders()
})

const hashParams = new URLSearchParams(location.hash.replace(/^#/, ""))
const authToken = hashParams.get("auth")
const confirmNonce = hashParams.get("auth_confirm")
const authError = hashParams.get("auth_error")
if (authToken) {
  token = authToken
  localStorage.setItem(TOKEN_KEY, token)
  history.replaceState(null, "", location.pathname + location.search)
}

if (authError && !authToken && !confirmNonce) {
  showLogin("Tu sesión con Google expiró o no es válida. Vuelve a intentarlo.")
  history.replaceState(null, "", location.pathname + location.search)
} else if (confirmNonce && !authToken) {
  showConfirm(confirmNonce)
} else if (!token) {
  showLogin()
  await loadOAuthProviders()
} else {
  try {
    const data = await api("/auth/me")
    user = data.user
    showApp()
    userEmail.textContent = user.email
    await refresh()
  } catch {
    token = null
    localStorage.removeItem(TOKEN_KEY)
    showLogin("La sesión expiró. Vuelve a entrar.")
  }
  await loadOAuthProviders()
}