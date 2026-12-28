import { initTurnstile } from "./turnstile.js"

const TOKEN_KEY = "craftcode_token"
const params = new URLSearchParams(location.search)
const API = params.get("api") ?? __ACCOUNT_API_URL__
const HANDOFF_RETURN_KEY = "craftcode_handoff_return"
const NEXT_KEY = "craftcode_next"
const nextParam = params.get("next")
if (nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")) localStorage.setItem(NEXT_KEY, nextParam)
function takeNext() {
  const next = localStorage.getItem(NEXT_KEY)
  if (!next) return null
  localStorage.removeItem(NEXT_KEY)
  return next
}
const providerRequest = params.get("provider")
const returnParam = params.get("return")
if (returnParam && returnParam.startsWith("opencode://account/auth")) {
  localStorage.setItem(HANDOFF_RETURN_KEY, returnParam)
}
let handoffReturn = returnParam || localStorage.getItem(HANDOFF_RETURN_KEY)
const handoffWeb = params.get("handoff") === "web"

const MAX_RENDERED_MESSAGES = 100
const MESSAGE_POLL_MS = 4000
const LIST_POLL_MS = 5000
const BASE_TITLE = document.title

const handoffView = document.querySelector("#handoff-view")
const handoffOpen = document.querySelector("#handoff-open")
const handoffStatus = document.querySelector("#handoff-status")
const handoffCancel = document.querySelector("#handoff-cancel")
let pendingHandoff = null

function showHandoff(target, tokenValue) {
  const url = `${target}${target.includes("?") ? "&" : "?"}token=${encodeURIComponent(tokenValue)}`
  const first = pendingHandoff !== url
  pendingHandoff = url
  loginView.hidden = true
  appView.hidden = true
  confirmPanel.hidden = true
  handoffView.hidden = false
  handoffOpen.href = url
  handoffStatus.textContent = "Tu sesión está lista. Si la app no se abre sola, pulsa Abrir CraftCode."
  // Browsers may block custom app links that are not started by a click. The button below
  // always works, so the page never sends the user to an empty screen.
  if (first) {
    try {
      location.href = url
    } catch {}
  }
  return true
}

function handoff(tokenValue, userData) {
  if (handoffReturn && handoffReturn.startsWith("opencode://account/auth")) {
    history.replaceState(null, "", location.pathname + location.search)
    return showHandoff(handoffReturn, tokenValue)
  }
  if (handoffWeb && window.opener) {
    window.opener.postMessage({ type: "craftcode:auth", token: tokenValue, user: userData }, "*")
    return true
  }
  return false
}

const loginView = document.querySelector("#login-view")
const appView = document.querySelector("#app-view")
const chatEmpty = document.querySelector("#chat-empty")
const syncBadge = document.querySelector("#sync-badge")
const usagePanel = document.querySelector("#usage-panel")
const usageRemaining = document.querySelector("#usage-remaining")
const usageBarFill = document.querySelector("#usage-bar-fill")
const usageDetail = document.querySelector("#usage-detail")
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
const devicesCount = document.querySelector("#devices-count")
const sessionsList = document.querySelector("#sessions-list")
const sessionsCount = document.querySelector("#sessions-count")
const deleteAllSessionsButton = document.querySelector("#delete-all-sessions")
const sessionsFilter = document.querySelector("#sessions-filter")
const streakPanel = document.querySelector("#streak-panel")
const streakCurrent = document.querySelector("#streak-current")
const streakStatus = document.querySelector("#streak-status")
const transcriptPanel = document.querySelector("#transcript-panel")
const transcriptTitle = document.querySelector("#transcript-title")
const transcriptMeta = document.querySelector("#transcript-meta")
const transcriptMessages = document.querySelector("#transcript-messages")
const clearSessionButton = document.querySelector("#clear-session")
const messageForm = document.querySelector("#message-form")
const messageInput = document.querySelector("#message-input")
const sendMessageButton = document.querySelector("#send-message")
const composerStatus = document.querySelector("#composer-status")
const logoutOthersButton = document.querySelector("#logout-others-button")
const backButton = document.querySelector("#back-button")
const newResponseButton = document.querySelector("#new-response")
const oauthList = document.querySelector("#oauth-list")
const oauthButtons = document.querySelector("#oauth-buttons")
const turnstileBox = document.querySelector("#turnstile-container")
let resetTurnstile = () => {}
let turnstileToken = ""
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
let activeSession = null
let transcriptSignature = ""
let transcriptTimer = null
let transcriptAssistantCount = null
let listTimer = null
let listSignature = ""
let listLoading = false
let sendingMessage = false
let noticeTimer = null
let pendingConfirmNonce = null
let usage = null
let usageTimer = null
let outgoing = []

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function emptyState(message) {
  return el("p", "empty", message)
}

function setStatus(message) {
  statusMessage.textContent = message ?? ""
}

function setComposerStatus(message) {
  composerStatus.textContent = message ?? ""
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
    const error = new Error(data?.message ?? data?.error ?? `HTTP ${response.status}`)
    error.status = response.status
    error.code = data?.code
    throw error
  }
  return data
}

const AUTH_ERROR_MESSAGES = {
  invalid_credentials: "Correo o contraseña incorrectos.",
  email_taken: "Ese correo ya tiene una cuenta. Inicia sesión.",
  rate_limited: "Demasiados intentos. Espera unos minutos y vuelve a probar.",
  password_too_short: "Usa al menos 8 caracteres con una letra y un número.",
  password_weak: "Usa al menos 8 caracteres con una letra y un número.",
  password_too_long: "Usa 128 caracteres o menos.",
  invalid_email: "Escribe un correo electrónico válido.",
  captcha_required: "Confirma que no eres un robot antes de continuar.",
}

function authErrorMessage(error) {
  if (error?.code === "maintenance") return error.message
  if (error?.code && AUTH_ERROR_MESSAGES[error.code]) return AUTH_ERROR_MESSAGES[error.code]
  if (error?.status === 429) return AUTH_ERROR_MESSAGES.rate_limited
  if (error?.status === 409) return AUTH_ERROR_MESSAGES.email_taken
  if (error?.status === 401) return AUTH_ERROR_MESSAGES.invalid_credentials
  if (error instanceof TypeError) return "No se pudo conectar con el servicio de cuentas. Revisa tu conexión."
  if (error?.status >= 500) return "El servicio de cuentas tuvo un problema. Inténtalo en un momento."
  return "No se pudo completar la acción. Inténtalo de nuevo."
}

function showLogin(message) {
  stopListPolling()
  document.body.classList.remove("in-transcript", "chat-open")
  appView.hidden = true
  handoffView.hidden = true
  loginView.hidden = false
  confirmPanel.hidden = true
  loginForm.hidden = false
  toggleRegister.hidden = false
  clearSessionButton.hidden = false
  loginError.textContent = message ?? ""
  loginError.hidden = !message
}

function showApp() {
  loginView.hidden = true
  handoffView.hidden = true
  appView.hidden = false
}

function setRegistering(value) {
  registering = value
  confirmField.hidden = !registering
  passwordConfirm.required = registering
  passwordInput.autocomplete = registering ? "new-password" : "current-password"
  loginSubmit.textContent = registering ? "Crear cuenta" : "Entrar"
  toggleRegister.textContent = registering ? "¿Ya tienes cuenta? Entra" : "¿No tienes cuenta? Créala"
  loginError.hidden = true
}

function enterApp(tokenValue, userData) {
  token = tokenValue
  user = userData
  localStorage.setItem(TOKEN_KEY, token)
  userEmail.textContent = user.email
  showApp()
  refresh()
  handoff(token, user)
}

const GOOGLE_LOGO_SVG = '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true" focusable="false"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.44c-.57 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.9 9.98.08 13.2.08 16.5s.82 6.52 2.48 9.09l7.97-6.09z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.29-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>'

const DISCORD_LOGO_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="#5865F2"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>'

function providerLogo(id) {
  if (id === "google") return GOOGLE_LOGO_SVG
  if (id === "discord") return DISCORD_LOGO_SVG
  return ""
}

async function loadOAuthProviders() {
  try {
    const data = await api("/auth/providers")
    if (data?.turnstileSiteKey && turnstileBox) {
      resetTurnstile = initTurnstile(turnstileBox, data.turnstileSiteKey, (token) => {
        turnstileToken = token
      })
    }
    const providers = data?.providers ?? []
    if (providers.length === 0) {
      oauthButtons.hidden = true
      return
    }
    oauthButtons.hidden = false
    oauthList.replaceChildren()
    for (const provider of providers) {
      const button = el("button", "button button-quiet oauth-button")
      button.type = "button"
      const logo = providerLogo(provider.id)
      if (logo) {
        const logoEl = el("span")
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
  appView.hidden = true
  loginView.hidden = false
  loginForm.hidden = true
  oauthButtons.hidden = true
  toggleRegister.hidden = true
  clearSessionButton.hidden = true
  confirmPanel.hidden = false
  confirmError.hidden = true
  pendingConfirmNonce = nonce
}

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

function formatMessageTime(timestamp) {
  const date = new Date(timestamp)
  const now = new Date()
  const sameDay = date.toDateString() === now.toDateString()
  const time = date.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })
  if (sameDay) return time
  return date.toLocaleDateString("es-ES", { day: "2-digit", month: "short" }) + ` · ${time}`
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
  return el("pre", undefined, truncate(text, 8000))
}

function partDetails(summary, body, emptyMessage = "Sin contenido") {
  const details = el("details", "part")
  details.append(el("summary", undefined, summary))
  const bodyElement = el("div", "part-body")
  bodyElement.append(el("pre", undefined, body || emptyMessage))
  details.append(bodyElement)
  return details
}

function toolDetails(data) {
  const name = typeof data?.name === "string" ? data.name : "herramienta"
  const state = data?.state ?? {}
  const status = typeof state.status === "string" ? state.status : "en curso"
  const details = el("details", "part")
  details.append(el("summary", undefined, `Herramienta: ${name} · ${status}`))
  const body = el("div", "part-body")
  const input = summarize(state.input)
  const output = summarize(state.output ?? state.content)
  if (input) {
    body.append(el("div", "meta", "Entrada"), preBlock(input))
  }
  if (output) {
    body.append(el("div", "meta", "Salida"), preBlock(output))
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

const USER_AVATAR_SVG =
  '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>'

function messageAvatar(role) {
  const avatar = el("span", "msg-avatar")
  avatar.setAttribute("aria-hidden", "true")
  if (role === "assistant") {
    const image = document.createElement("img")
    image.src = "/brand.svg"
    image.width = 20
    image.height = 20
    image.alt = ""
    avatar.append(image)
  } else {
    avatar.innerHTML = USER_AVATAR_SVG
  }
  return avatar
}

function appendMessageParts(parent, message) {
  for (const part of message.parts ?? []) {
    if (part.type === "text") continue
    if (part.type === "reasoning") parent.append(partDetails("Razonamiento", part.data?.text))
    else if (part.type === "tool") parent.append(toolDetails(part.data))
    else parent.append(partDetails(part.type || "Parte", summarize(part.data)))
  }
}

function renderMessage(message) {
  const role = message.role === "user" ? "user" : message.role === "assistant" ? "assistant" : "system"
  const wrapper = el("div", `msg ${role}`)
  if (message.pending) wrapper.classList.add("pending")

  const metaText = message.pending
    ? `Tú · Enviando a tu PC… · ${formatMessageTime(message.time_created)}`
    : `${roleLabel(message.role)} · ${formatMessageTime(message.time_created)}`
  const text = messageText(message)

  if (role === "system") {
    wrapper.append(el("div", "meta", metaText))
    if (text) wrapper.append(el("div", "bubble", text))
    appendMessageParts(wrapper, message)
    transcriptMessages.append(wrapper)
    return
  }

  wrapper.append(messageAvatar(role))
  const content = el("div", "msg-content")
  content.append(el("div", "meta", metaText))
  if (text) content.append(el("div", "bubble", text))
  appendMessageParts(content, message)
  wrapper.append(content)
  transcriptMessages.append(wrapper)
}

function nearBottom() {
  return transcriptMessages.scrollHeight - transcriptMessages.scrollTop - transcriptMessages.clientHeight < 180
}

function scrollToLatest(smooth) {
  requestAnimationFrame(() => {
    transcriptMessages.scrollTo({
      top: transcriptMessages.scrollHeight,
      behavior: smooth ? "smooth" : "auto",
    })
  })
}

function renderMessages(messages, { keepPosition = false } = {}) {
  const visible = messages.slice(-MAX_RENDERED_MESSAGES)
  const signature = JSON.stringify({ total: messages.length, visible })
  if (signature === transcriptSignature) return
  const wasNearBottom = !keepPosition || nearBottom()
  transcriptSignature = signature
  transcriptMessages.replaceChildren()

  if (visible.length === 0) {
    transcriptMessages.append(emptyState("Esta sesión no tiene mensajes sincronizados."))
    return
  }

  if (messages.length > MAX_RENDERED_MESSAGES) {
    transcriptMessages.append(
      el("p", "limit-note", `Mostrando los últimos ${MAX_RENDERED_MESSAGES} de ${messages.length} mensajes.`),
    )
  }

  for (const message of visible) renderMessage(message)
  if (wasNearBottom) scrollToLatest(false)
}

function renderDevices() {
  devicesList.replaceChildren()
  devicesCount.textContent = devices.length > 0 ? String(devices.length) : ""
  if (devices.length === 0) {
    devicesList.append(emptyState("No hay computadoras conectadas. Abre CraftCode en tu PC e inicia sesión con tu cuenta."))
    return
  }
  for (const device of devices) {
    const button = el("button", "device-chip")
    button.type = "button"
    const online = deviceOnline(device)
    if (device.id === selectedDeviceId) button.classList.add("selected")
    if (online) button.classList.add("online")
    button.setAttribute("aria-pressed", String(device.id === selectedDeviceId))

    const dot = el("span", "device-dot")
    dot.setAttribute("aria-hidden", "true")
    button.append(dot)
    button.append(el("span", "device-name", device.name || device.hostname || device.id))
    const count = sessions.filter((session) => session.device_id === device.id).length
    const status = online ? "en línea" : relativeTime(device.last_seen_at)
    button.append(el("span", "device-count", `${count === 1 ? "1 sesión" : `${count} sesiones`} · ${status}`))

    button.addEventListener("click", () => {
      selectedDeviceId = selectedDeviceId === device.id ? null : device.id
      renderDevices()
      renderSessions()
    })
    devicesList.append(button)
  }
}

function clearDeviceFilter() {
  selectedDeviceId = null
  renderDevices()
  renderSessions()
}

function renderSessions() {
  sessionsList.replaceChildren()
  const visible = selectedDeviceId ? sessions.filter((session) => session.device_id === selectedDeviceId) : sessions
  sessionsCount.textContent =
    sessions.length === 0 ? "" : visible.length === sessions.length ? `${sessions.length}` : `${visible.length} de ${sessions.length}`
  sessionsFilter.replaceChildren()
  if (selectedDeviceId) {
    sessionsFilter.hidden = false
    sessionsFilter.append(el("span", undefined, `Solo sesiones de ${deviceName(selectedDeviceId)}`))
    const clear = el("button", "text-button", "Ver todas")
    clear.type = "button"
    clear.addEventListener("click", clearDeviceFilter)
    sessionsFilter.append(clear)
  } else {
    sessionsFilter.hidden = true
  }
  if (visible.length === 0) {
    sessionsList.append(
      emptyState(
        selectedDeviceId
          ? "Esta computadora todavía no tiene sesiones sincronizadas."
          : "No hay sesiones sincronizadas. Abre una sesión en CraftCode para verla aquí.",
      ),
    )
    return
  }
  for (const session of visible) {
    const button = el("button", "session-card")
    button.type = "button"
    button.title = session.directory ?? ""
    const active =
      activeSession && activeSession.device_id === session.device_id && activeSession.session_id === session.session_id
    if (active) {
      button.classList.add("selected")
      button.setAttribute("aria-current", "true")
    }
    const icon = el("span", "session-icon")
    icon.setAttribute("aria-hidden", "true")
    icon.innerHTML =
      '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>'
    button.append(icon)
    const main = el("span", "session-main")
    main.append(el("span", "session-title", session.title || "Sin título"))
    main.append(el("span", "session-meta", `${deviceName(session.device_id)} · ${relativeTime(session.time_updated)}`))
    button.append(main)
    const arrow = el("span", "session-arrow", "›")
    arrow.setAttribute("aria-hidden", "true")
    button.append(arrow)
    button.setAttribute("aria-label", `Abrir sesión: ${session.title || "Sin título"}`)
    button.addEventListener("click", () => openTranscript(session))
    sessionsList.append(button)
  }
}

function localTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

function renderStreak(streak) {
  if (!streakPanel) return
  if (!streak) {
    streakPanel.hidden = true
    return
  }
  streakPanel.hidden = false
  streakCurrent.textContent = streak.current === 1 ? "1 día" : `${streak.current} días`
  streakStatus.textContent = streak.checkedIn ? "Hoy ya cuenta" : "Pendiente hoy"
  streakStatus.classList.toggle("pending", !streak.checkedIn)
}

async function loadStreak() {
  if (!token) return
  try {
    const data = await api("/streak/checkin", {
      method: "POST",
      body: JSON.stringify({ timezone: localTimezone() }),
    })
    renderStreak(data?.streak ?? null)
  } catch (error) {
    if (error.status === 401 || error.code === "maintenance") return
    renderStreak(null)
  }
}

function formatQuotaTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds))
  if (seconds < 60) return "< 1 min"
  const minutes = Math.ceil(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (hours <= 0) return `${rest} min`
  if (rest === 0) return `${hours} h`
  return `${hours} h ${rest} min`
}

function deviceOnline(device) {
  return typeof device?.last_seen_at === "number" && Date.now() - device.last_seen_at < 90_000
}

function renderSyncBadge(session) {
  if (!syncBadge) return
  if (!session) {
    syncBadge.hidden = true
    return
  }
  const device = devices.find((item) => item.id === session.device_id)
  const online = deviceOnline(device)
  syncBadge.hidden = false
  syncBadge.textContent = online
    ? "PC conectado"
    : device
      ? `PC visto ${relativeTime(device.last_seen_at)}`
      : "PC sin conexión"
  syncBadge.classList.toggle("offline", !online)
  syncBadge.title = online
    ? "Los mensajes se envían a tu PC y la respuesta llega en unos segundos."
    : "Abre CraftCode en tu PC con tu cuenta para que reciba los mensajes."
}

function renderUsage() {
  if (!usagePanel) return
  if (!usage) {
    usagePanel.hidden = true
    return
  }
  usagePanel.hidden = false
  const limit = Math.max(1, usage.limit_seconds)
  const remaining = usage.remaining_seconds
  const ratio = Math.min(1, Math.max(0, usage.used_seconds / limit))
  usageRemaining.textContent = remaining > 0 ? `${formatQuotaTime(remaining)} restantes` : "Agotado"
  usageBarFill.style.width = `${Math.round(ratio * 100)}%`
  usagePanel.classList.toggle("is-empty", remaining <= 0)
  usagePanel.classList.toggle("is-low", remaining > 0 && remaining <= 900)
  usageDetail.textContent =
    remaining > 0
      ? `Usados ${formatQuotaTime(usage.used_seconds)} de ${formatQuotaTime(usage.limit_seconds)}. Con tu propio proveedor no hay límite.`
      : "Ya usaste tus horas de modelos incluidos hoy. Conecta tu propio proveedor en la app o vuelve mañana."
}

async function loadUsage() {
  if (!token) return
  try {
    const data = await api("/usage")
    usage = {
      limit_seconds: Number(data?.limit_seconds) || 18000,
      used_seconds: Number(data?.used_seconds) || 0,
      remaining_seconds: Number(data?.remaining_seconds) || 0,
    }
    renderUsage()
  } catch (error) {
    if (error.status === 401) return
    usage = null
    renderUsage()
  }
}

function visibleMessages(messages) {
  if (!activeSession) return messages
  const key = `${activeSession.device_id}:${activeSession.session_id}`
  outgoing = outgoing.filter(
    (item) =>
      item.sessionKey === key &&
      !messages.some(
        (message) =>
          message.role === "user" &&
          messageText(message).trim() === item.text &&
          message.time_created >= item.sentAt - 120_000,
      ),
  )
  return [
    ...messages,
    ...outgoing
      .filter((item) => item.sessionKey === key)
      .map((item) => ({ role: "user", time_created: item.sentAt, data: { text: item.text }, parts: [], pending: true })),
  ]
}

async function refresh(silent = false) {
  if (!token || listLoading) return
  listLoading = true
  if (!silent) {
    setStatus("Cargando sesiones…")
    void loadStreak()
    void loadUsage()
  }
  try {
    const [devicesData, sessionsData] = await Promise.all([api("/devices"), api("/sessions")])
    const nextDevices = devicesData.devices ?? []
    const nextSessions = sessionsData.sessions ?? []
    const signature = JSON.stringify({ devices: nextDevices, sessions: nextSessions })
    devices = nextDevices
    sessions = nextSessions
    if (selectedDeviceId && !devices.some((device) => device.id === selectedDeviceId)) selectedDeviceId = null
    if (signature !== listSignature) {
      listSignature = signature
      renderDevices()
      renderSessions()
    }
    if (activeSession) renderSyncBadge(activeSession)
    if (!silent) setStatus("")
    startListPolling()
  } catch (error) {
    if (error.status === 401) {
      resetToLogin("La sesión expiró. Vuelve a entrar.")
      return
    }
    if (!silent) setStatus(`No se pudo cargar la información: ${error.message}`)
  } finally {
    listLoading = false
  }
}

function startListPolling() {
  if (listTimer === null) {
    listTimer = setInterval(() => {
      if (!token || document.hidden || appView.hidden) return
      void refresh(true)
    }, LIST_POLL_MS)
  }
  if (usageTimer === null) {
    usageTimer = setInterval(() => {
      if (token && !document.hidden && !appView.hidden) void loadUsage()
    }, 45000)
  }
}

function stopListPolling() {
  if (listTimer !== null) clearInterval(listTimer)
  listTimer = null
  if (usageTimer !== null) clearInterval(usageTimer)
  usageTimer = null
}

function stopTranscriptPolling() {
  if (transcriptTimer !== null) clearInterval(transcriptTimer)
  transcriptTimer = null
}

function hideNewResponseNotice() {
  if (newResponseButton) newResponseButton.hidden = true
  if (noticeTimer !== null) {
    clearTimeout(noticeTimer)
    noticeTimer = null
  }
  document.title = BASE_TITLE
}

function notifyNewResponse() {
  if (!newResponseButton) return
  newResponseButton.hidden = false
  if (noticeTimer !== null) clearTimeout(noticeTimer)
  noticeTimer = setTimeout(hideNewResponseNotice, 10000)
  if (document.hidden) {
    document.title = "• Nueva respuesta — CraftCode"
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification("CraftCode", {
          body: activeSession ? `Nueva respuesta en ${activeSession.title || "tu sesión"}` : "Nueva respuesta en tu sesión",
        })
      } catch {}
    }
  }
}

function closeTranscript() {
  stopTranscriptPolling()
  activeSession = null
  transcriptSignature = ""
  transcriptAssistantCount = null
  hideNewResponseNotice()
  document.body.classList.remove("in-transcript", "chat-open")
  transcriptPanel.hidden = true
  chatEmpty.hidden = false
  renderSessions()
  renderSyncBadge(null)
  transcriptMessages.replaceChildren()
  messageInput.value = ""
  autoGrow()
  setComposerStatus("")
  setStatus("")
}

async function loadTranscript(session, silent = false) {
  try {
    const data = await api(
      `/devices/${encodeURIComponent(session.device_id)}/sessions/${encodeURIComponent(session.session_id)}/messages`,
    )
    if (activeSession !== session) return
    const messages = visibleMessages(data.messages ?? [])
    const assistantCount = messages.filter((message) => message.role === "assistant").length
    const hasNewAssistant = silent && transcriptAssistantCount !== null && assistantCount > transcriptAssistantCount
    transcriptAssistantCount = assistantCount
    renderMessages(messages, { keepPosition: silent })
    if (hasNewAssistant) {
      notifyNewResponse()
      void loadUsage()
    }
    if (!silent) setStatus("")
  } catch (error) {
    if (silent) return
    setStatus(`No se pudo cargar la transcripción: ${error.message}`)
  }
}

async function openTranscript(session) {
  stopTranscriptPolling()
  activeSession = session
  transcriptSignature = ""
  transcriptAssistantCount = null
  hideNewResponseNotice()
  document.body.classList.add("in-transcript")
  appView.classList.add("chat-open")
  chatEmpty.hidden = true
  transcriptPanel.hidden = false
  renderSessions()
  renderSyncBadge(session)
  transcriptTitle.textContent = session.title || "Sin título"
  const device = devices.find((item) => item.id === session.device_id)
  transcriptMeta.textContent = `${device?.name ?? session.device_id} · ${session.directory ?? "carpeta desconocida"} · ${new Date(session.time_updated).toLocaleString("es-ES")}`
  transcriptMessages.replaceChildren()
  messageInput.value = ""
  autoGrow()
  setComposerStatus("")
  setStatus("Cargando transcripción…")
  transcriptMessages.scrollTop = 0
  await loadTranscript(session)
  scrollToLatest(true)
  transcriptTimer = setInterval(() => {
    if (activeSession && !document.hidden) void loadTranscript(activeSession, true)
  }, MESSAGE_POLL_MS)
}

function autoGrow() {
  messageInput.style.height = "auto"
  messageInput.style.height = `${Math.min(messageInput.scrollHeight, 180)}px`
}

function resetToLogin(message) {
  stopListPolling()
  token = null
  user = null
  devices = []
  sessions = []
  selectedDeviceId = null
  listSignature = ""
  closeTranscript()
  usage = null
  outgoing = []
  renderUsage()
  if (streakPanel) streakPanel.hidden = true
  setRegistering(false)
  loginSubmit.textContent = "Entrar"
  toggleRegister.textContent = "¿No tienes cuenta? Créala"
  localStorage.removeItem(TOKEN_KEY)
  showLogin(message)
}

toggleRegister.addEventListener("click", () => setRegistering(!registering))

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault()
  loginError.hidden = true
  loginSubmit.disabled = true
  try {
    const email = emailInput.value.trim()
    const password = passwordInput.value
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320) {
      loginError.textContent = AUTH_ERROR_MESSAGES.invalid_email
      loginError.hidden = false
      return
    }
    if (!password) {
      loginError.textContent = "Escribe tu contraseña."
      loginError.hidden = false
      return
    }
    if (registering) {
      if (password.length < 8 || password.length > 128) {
        loginError.textContent =
          password.length > 128 ? AUTH_ERROR_MESSAGES.password_too_long : AUTH_ERROR_MESSAGES.password_weak
        loginError.hidden = false
        return
      }
      if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
        loginError.textContent = AUTH_ERROR_MESSAGES.password_weak
        loginError.hidden = false
        return
      }
      if (passwordConfirm.value !== password) {
        loginError.textContent = "Las contraseñas no coinciden."
        loginError.hidden = false
        return
      }
    }
    const data = await api(registering ? "/auth/register" : "/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password, turnstileToken }),
    })
    token = data.token
    user = data.user
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem("craftcode_last_email", email)
    passwordInput.value = ""
    passwordConfirm.value = ""
    setRegistering(false)
    showApp()
    userEmail.textContent = user.email
    const next = takeNext()
    if (next) {
      location.replace(next)
      return
    }
    await refresh()
    handoff(token, user)
  } catch (error) {
    loginError.textContent = authErrorMessage(error)
    loginError.hidden = false
    resetTurnstile()
  } finally {
    loginSubmit.disabled = false
  }
})

logoutOthersButton?.addEventListener("click", async () => {
  if (!token) return
  logoutOthersButton.disabled = true
  try {
    const data = await api("/auth/logout-all", { method: "POST", body: "{}" })
    setStatus(`Sesiones cerradas: ${data?.revoked ?? 0}. Esta sesión sigue activa.`)
  } catch (error) {
    if (error.status === 401) {
      resetToLogin("La sesión expiró. Vuelve a entrar.")
      return
    }
    setStatus(authErrorMessage(error))
  } finally {
    logoutOthersButton.disabled = false
  }
})

logoutButton.addEventListener("click", async () => {
  try {
    if (token) await api("/auth/logout", { method: "POST" })
  } catch {
    // La sesión local se cierra igual aunque la petición falle.
  }
  resetToLogin()
})

deleteAllSessionsButton?.addEventListener("click", async () => {
  if (!token) return
  if (
    !window.confirm(
      "¿Eliminar todas las sesiones y mensajes sincronizados de tu cuenta? Esta acción no se puede deshacer.",
    )
  )
    return
  deleteAllSessionsButton.disabled = true
  setStatus("Eliminando sesiones…")
  try {
    const data = await api("/sessions", { method: "DELETE" })
    sessions = []
    selectedDeviceId = null
    listSignature = JSON.stringify({ devices, sessions })
    closeTranscript()
    renderDevices()
    renderSessions()
    setStatus(`Sesiones eliminadas: ${data?.deleted ?? 0}.`)
  } catch (error) {
    if (error.status === 401) {
      resetToLogin("La sesión expiró. Vuelve a entrar.")
      return
    }
    setStatus(`No se pudieron eliminar las sesiones: ${error.message}`)
  } finally {
    deleteAllSessionsButton.disabled = false
  }
})

clearSessionButton.addEventListener("click", () => {
  resetToLogin("Sesión limpiada. Inicia sesión de nuevo.")
})

for (const toggle of document.querySelectorAll("[data-toggle-password]")) {
  toggle.addEventListener("click", () => {
    const input = document.querySelector(toggle.dataset.togglePassword)
    if (!input) return
    const reveal = input.type === "password"
    input.type = reveal ? "text" : "password"
    toggle.textContent = reveal ? "Ocultar" : "Mostrar"
    toggle.setAttribute("aria-pressed", String(reveal))
    toggle.setAttribute("aria-label", reveal ? "Ocultar contraseña" : "Mostrar contraseña")
  })
}

messageInput.addEventListener("input", autoGrow)

messageForm.addEventListener("submit", async (event) => {
  event.preventDefault()
  if (!activeSession || sendingMessage) return
  const text = messageInput.value.trim()
  if (!text) return
  sendingMessage = true
  sendMessageButton.disabled = true
  setComposerStatus("Enviando…")
  try {
    await api(
      `/devices/${encodeURIComponent(activeSession.device_id)}/sessions/${encodeURIComponent(activeSession.session_id)}/messages`,
      { method: "POST", body: JSON.stringify({ text }) },
    )
    outgoing.push({
      sessionKey: `${activeSession.device_id}:${activeSession.session_id}`,
      text,
      sentAt: Date.now(),
    })
    messageInput.value = ""
    autoGrow()
    setComposerStatus("Enviado a tu PC. La respuesta aparecerá aquí en unos segundos.")
    transcriptSignature = ""
    void loadTranscript(activeSession, true)
    scrollToLatest(true)
    setTimeout(() => {
      if (activeSession) void loadTranscript(activeSession, true)
    }, 1500)
  } catch (error) {
    if (error.status === 401) {
      resetToLogin("La sesión expiró. Vuelve a entrar.")
      return
    }
    setComposerStatus("")
    setStatus(`No se pudo enviar el mensaje: ${error.message}`)
  } finally {
    sendingMessage = false
    sendMessageButton.disabled = false
  }
})

refreshButton.addEventListener("click", () => refresh())
backButton.addEventListener("click", () => closeTranscript())
newResponseButton?.addEventListener("click", () => {
  scrollToLatest(true)
  hideNewResponseNotice()
})

document.addEventListener("visibilitychange", () => {
  if (document.hidden) return
  document.title = BASE_TITLE
  if (!token || appView.hidden) return
  if (activeSession && !transcriptPanel.hidden) void loadTranscript(activeSession, true)
  else void refresh(true)
})

handoffOpen.addEventListener("click", () => {
  if (!pendingHandoff) return
  handoffOpen.href = pendingHandoff
  localStorage.removeItem(HANDOFF_RETURN_KEY)
  handoffReturn = null
  history.replaceState(null, "", location.pathname + location.search)
})

handoffCancel.addEventListener("click", () => {
  localStorage.removeItem(HANDOFF_RETURN_KEY)
  handoffReturn = null
  pendingHandoff = null
  token = null
  user = null
  localStorage.removeItem(TOKEN_KEY)
  resetToLogin()
  void loadOAuthProviders()
})

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return
  if (!transcriptPanel.hidden) closeTranscript()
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
  showLogin()
  void loadOAuthProviders()
})

const hashParams = new URLSearchParams(location.hash.replace(/^#/, ""))
const authToken = hashParams.get("auth")
const confirmNonce = hashParams.get("auth_confirm")
const authError = hashParams.get("auth_error")

if (authToken) {
  token = authToken
  localStorage.setItem(TOKEN_KEY, token)
  history.replaceState(null, "", location.pathname + location.search)
  const next = takeNext()
  if (next) location.replace(next)
  else handoff(authToken, null)
}

if (!emailInput.value) emailInput.value = localStorage.getItem("craftcode_last_email") ?? ""

if (authError && !authToken && !confirmNonce) {
  history.replaceState(null, "", location.pathname + location.search)
  showLogin("Tu sesión con el proveedor expiró o no es válida. Vuelve a intentarlo.")
  await loadOAuthProviders()
} else if (confirmNonce && !authToken) {
  showConfirm(confirmNonce)
} else if (!token) {
  if ((providerRequest === "google" || providerRequest === "discord") && (!handoffWeb || localStorage.getItem(NEXT_KEY))) {
    location.replace(`${API}/auth/${providerRequest}/start`)
  } else {
    showLogin()
    await loadOAuthProviders()
  }
} else {
  try {
    const data = await api("/auth/me")
    user = data.user
    showApp()
    userEmail.textContent = user.email
    const next = takeNext()
    if (next) {
      location.replace(next)
    } else if (handoff(token, user)) {
      setStatus("Sesión enviada a la app de CraftCode. Ya puedes cerrar esta pestaña.")
    } else {
      await refresh()
      if (providerRequest === "google" || providerRequest === "discord") {
        location.replace(`${API}/auth/${providerRequest}/start`)
      }
    }
  } catch {
    token = null
    localStorage.removeItem(TOKEN_KEY)
    showLogin("La sesión expiró. Vuelve a entrar.")
  }
  await loadOAuthProviders()
}
