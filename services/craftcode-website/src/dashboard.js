import "./site.js"
import { initTurnstile } from "./turnstile.js"

const TOKEN_KEY = "craftcode_token"
const params = new URLSearchParams(location.search)
// The API base is fixed at build time. Never read it from the URL: a crafted link
// must not be able to send the stored session token to another server.
const API = __ACCOUNT_API_URL__
const HANDOFF_RETURN_KEY = "craftcode_handoff_return"
const APP_RETURN_URL = "opencode://account/auth"
function appReturnUrl(value) {
  if (typeof value !== "string") return null
  try {
    const url = new URL(value)
    return url.protocol === "opencode:" &&
      url.host === "account" &&
      url.pathname === "/auth" &&
      url.search === "" &&
      url.hash === ""
      ? APP_RETURN_URL
      : null
  } catch {
    return null
  }
}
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
const returnParam = appReturnUrl(params.get("return"))
if (returnParam) localStorage.setItem(HANDOFF_RETURN_KEY, returnParam)
let handoffReturn = returnParam || appReturnUrl(localStorage.getItem(HANDOFF_RETURN_KEY))
const handoffWeb = params.get("handoff") === "web"
// Origins of the CraftCode web app that may receive the session token through
// the popup handoff. Any other opener (an attacker page) gets nothing.
const HANDOFF_APP_ORIGINS = [
  location.origin,
  ...(typeof __CRAFTCODE_APP_ORIGINS__ === "string" ? __CRAFTCODE_APP_ORIGINS__.split(",") : []),
]
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0)
function handoffOriginAllowed(origin) {
  if (HANDOFF_APP_ORIGINS.includes(origin)) return true
  try {
    const url = new URL(origin)
    return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  } catch {
    return false
  }
}

const MESSAGE_POLL_MS = 4000
const LIST_POLL_MS = 5000
const BASE_TITLE = document.title

const handoffView = document.querySelector("#handoff-view")
const handoffOpen = document.querySelector("#handoff-open")
const handoffStatus = document.querySelector("#handoff-status")
const handoffCancel = document.querySelector("#handoff-cancel")
let pendingHandoff = null
let handoffToken = null
let handoffUser = null
let handoffWebListening = false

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

function onHandoffMessage(event) {
  if (!handoffToken || event.source !== window.opener) return
  if (event.data?.type !== "craftcode:auth-ready") return
  if (!handoffOriginAllowed(event.origin)) return
  const opener = window.opener
  if (!opener) return
  const tokenValue = handoffToken
  const userData = handoffUser
  handoffToken = null
  handoffUser = null
  if (handoffWebListening) {
    window.removeEventListener("message", onHandoffMessage)
    handoffWebListening = false
  }
  opener.postMessage({ type: "craftcode:auth", token: tokenValue, user: userData }, event.origin)
}

function handoff(tokenValue, userData) {
  if (handoffReturn) {
    history.replaceState(null, "", location.pathname + location.search)
    return showHandoff(handoffReturn, tokenValue)
  }
  if (handoffWeb && window.opener) {
    handoffToken = tokenValue
    handoffUser = userData
    if (!handoffWebListening) {
      handoffWebListening = true
      window.addEventListener("message", onHandoffMessage)
    }
    // Only tell the opener that this popup is ready. The opener must answer with
    // craftcode:auth-ready from a trusted origin before it gets the token.
    try {
      window.opener.postMessage({ type: "craftcode:auth-popup" }, "*")
    } catch {}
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
const transcriptWorking = document.querySelector("#transcript-working")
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
let workingDetail = ""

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
  const label = document.querySelector("#email-label")
  if (label) label.textContent = registering ? "Correo electrónico" : "Correo o usuario"
  emailInput.placeholder = registering ? "tu@correo.com" : "tu@correo.com o tu usuario"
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
        const query = new URLSearchParams()
        if (handoffReturn) query.set("return", handoffReturn)
        if (handoffWeb) query.set("handoff", "web")
        const suffix = query.toString() ? `?${query.toString()}` : ""
        location.href = `${API}/auth/${provider.id}/start${suffix}`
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

function isWorkingRole(role) {
  return role === "user" || role === "assistant" || role === "compaction" || role === "synthetic"
}

// Tras enviar un prompt, el mensaje tarda unos segundos en sincronizarse. Mantenemos
// la sesion bloqueada como "trabajando" hasta que el servidor lo confirme.
const PENDING_WORK_MS = 45000
const WORKING_WINDOW_MS = 10 * 60 * 1000
let pendingWork = null

function sessionKey(session) {
  return `${session.device_id}:${session.session_id}`
}

function sessionIsWorking(session) {
  if (!session) return false
  if (session.working) return true
  return Boolean(pendingWork && pendingWork.key === sessionKey(session) && pendingWork.until > Date.now())
}

const TOOL_LABELS = {
  bash: "Terminal",
  shell: "Terminal",
  read: "Leer archivo",
  edit: "Editar archivo",
  write: "Escribir archivo",
  glob: "Buscar archivos",
  grep: "Buscar texto",
  list: "Listar carpeta",
  ls: "Listar carpeta",
  webfetch: "Leer página",
  websearch: "Buscar en web",
  search: "Buscar en web",
  task: "Subagente",
  todowrite: "Plan de tareas",
  todoread: "Leer plan",
  apply_patch: "Aplicar cambios",
  patch: "Aplicar cambios",
  question: "Preguntar",
  skill: "Skill",
}

function toolLabel(name) {
  if (!name) return "Herramienta"
  const raw = String(name)
  const key = raw.toLowerCase()
  if (TOOL_LABELS[key]) return TOOL_LABELS[key]
  const clean = raw.replace(/^mcp__?/i, "").replace(/[_-]+/g, " ").trim()
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : "Herramienta"
}

function statusLabel(status) {
  if (status === "completed") return "completado"
  if (status === "error") return "error"
  if (status === "pending" || status === "running") return "en curso"
  if (status === "stale") return "sin terminar"
  return status ? String(status) : "en curso"
}

function formatDuration(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return ""
  if (ms < 1000) return "< 1 s"
  if (ms < 60000) return `${(ms / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} s`
  const minutes = Math.floor(ms / 60000)
  const seconds = Math.round((ms % 60000) / 1000)
  return seconds > 0 ? `${minutes} min ${seconds} s` : `${minutes} min`
}

function formatTokens(value) {
  const total = Number(value) || 0
  if (total >= 1000000) return `${(total / 1000000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M`
  if (total >= 1000) return `${(total / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} k`
  return String(total)
}

function providerName(id) {
  if (!id) return ""
  return String(id) === "opencode" ? "CraftCode" : String(id)
}

const VARIANT_LABELS = { minimal: "mínimo", low: "bajo", medium: "medio", high: "alto", max: "máximo", xhigh: "muy alto" }

function modelLabel(model) {
  if (!model) return ""
  if (typeof model !== "object") return providerName(model)
  const id = typeof model.id === "string" ? model.id : ""
  const provider = providerName(model.providerID)
  const rawVariant = model.variant ? String(model.variant) : ""
  const variant = rawVariant ? ` · ${VARIANT_LABELS[rawVariant.toLowerCase()] ?? rawVariant}` : ""
  if (!id) return provider
  return provider && provider !== id && provider !== "CraftCode" ? `${provider} / ${id}${variant}` : `${id}${variant}`
}

function cleanLine(value, max = 110) {
  const text = String(value ?? "").replace(/\s+/g, " ").trim()
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text
}

function partDuration(part) {
  const time = part?.data?.time
  if (!time || typeof time !== "object") return 0
  const start = Number(time.created ?? time.start ?? 0)
  const end = Number(time.completed ?? time.end ?? 0)
  return start > 0 && end >= start ? end - start : 0
}

function toolSnippet(data) {
  const state = data?.state ?? {}
  const input = state.input && typeof state.input === "object" ? state.input : {}
  const candidate =
    state.title ??
    input.command ??
    input.path ??
    input.filePath ??
    input.file_path ??
    input.pattern ??
    input.url ??
    input.query ??
    input.description ??
    input.prompt ??
    input.name ??
    ""
  return cleanLine(typeof candidate === "string" ? candidate : summarize(candidate), 90)
}

function liveActivityText(messages) {
  const runMessages = []
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== "assistant") break
    runMessages.unshift(messages[i])
  }
  const parts = runMessages
    .flatMap((message) => messageParts(message))
    .filter((part) => part.type === "tool" || part.type === "reasoning")
  if (parts.length === 0) return ""
  const part = parts[parts.length - 1]
  let text = "Razonando"
  if (part.type === "tool") {
    const snippet = cleanLine(toolSnippet(part.data), 48)
    text = `${toolLabel(part.data?.name)}${snippet ? ` · ${snippet}` : ""}`
  }
  return `${text} · paso ${parts.length}`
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
  const rawName = typeof data?.name === "string" ? data.name : "herramienta"
  const label = toolLabel(rawName)
  const state = data?.state ?? {}
  const status = typeof state.status === "string" ? state.status : "en curso"
  const duration = partDuration(data)
  const details = el("details", "part tool-part")
  const summary = el("summary")
  const nameEl = el("span", "part-name", label)
  if (label.toLowerCase() !== rawName.toLowerCase()) nameEl.title = rawName
  summary.append(nameEl)
  const snippetText = toolSnippet(data)
  if (snippetText) summary.append(el("span", "part-snippet", snippetText))
  const metaBits = [statusLabel(status)]
  if (duration > 0) metaBits.push(formatDuration(duration))
  summary.append(el("span", `part-state is-${status}`, metaBits.join(" · ")))
  details.append(summary)
  const body = el("div", "part-body")
  const input = summarize(state.input)
  const output = summarize(state.output ?? state.content)
  const error = summarize(state.error)
  if (input) {
    body.append(el("div", "meta", "Entrada"), preBlock(input))
  }
  if (error) {
    body.append(el("div", "meta", "Error"), preBlock(error))
  }
  if (output) {
    body.append(el("div", "meta", "Salida"), preBlock(output))
  }
  if (!input && !output && !error) body.append(preBlock("Sin detalles"))
  details.append(body)
  return details
}

function reasoningDetails(data) {
  const text = typeof data?.text === "string" ? data.text : ""
  const duration = partDuration(data)
  const details = el("details", "part reasoning-part")
  const summary = el("summary")
  summary.append(el("span", "part-name", "Razonamiento"))
  const preview = cleanLine(text, 120)
  if (preview) summary.append(el("span", "part-snippet", preview))
  if (duration > 0) summary.append(el("span", "part-state", formatDuration(duration)))
  details.append(summary)
  const body = el("div", "part-body")
  body.append(el("pre", undefined, text || "Sin contenido"))
  details.append(body)
  return details
}

function messageParts(message) {
  const synced = Array.isArray(message.parts) ? message.parts : []
  if (synced.length > 0) {
    return synced.map((part) => {
      if (!part || typeof part !== "object") return { type: "part", data: part }
      if (part.data !== undefined) return part
      return { type: part.type || "part", data: part }
    })
  }
  const inline = Array.isArray(message.data?.content) ? message.data.content : []
  return inline.map((part) => {
    if (!part || typeof part !== "object") return { type: "part", data: part }
    return { type: part.type || "part", data: part }
  })
}

function messageText(message) {
  const direct = typeof message.data?.text === "string" ? message.data.text : ""
  if (direct.length > 0) return direct
  const partTexts = messageParts(message)
    .filter((part) => part.type === "text" && typeof part.data?.text === "string")
    .map((part) => part.data.text)
  if (partTexts.length > 0) return partTexts.join(String.fromCharCode(10, 10))
  if (typeof message.data?.summary === "string") return message.data.summary
  return ""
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

function partElement(part) {
  if (part.type === "reasoning") return reasoningDetails(part.data)
  if (part.type === "tool") return toolDetails(part.data)
  return partDetails(part.type || "Parte", summarize(part.data))
}

function appendMessageParts(parent, message) {
  for (const part of messageParts(message)) {
    if (part.type === "text") continue
    parent.append(partElement(part))
  }
}

function activitySummary(parts) {
  const info = {
    steps: parts.length,
    tools: 0,
    reasoning: 0,
    duration: 0,
    toolCounts: new Map(),
    running: null,
    lastTool: null,
    lastReasoning: "",
    runningReasoning: false,
  }
  for (const part of parts) {
    info.duration += partDuration(part)
    if (part.type === "tool") {
      info.tools++
      const rawName = typeof part.data?.name === "string" ? part.data.name : "herramienta"
      info.toolCounts.set(rawName, (info.toolCounts.get(rawName) || 0) + 1)
      info.lastTool = part.data
      const status = part.data?.state?.status
      const started = Number(part.time_created ?? part.data?.time?.created) || 0
      const fresh = started === 0 || Date.now() - started <= WORKING_WINDOW_MS
      if ((status === "running" || status === "pending") && fresh) info.running = part.data
    } else if (part.type === "reasoning") {
      info.reasoning++
      if (typeof part.data?.text === "string" && part.data.text.trim()) info.lastReasoning = part.data.text
      const rt = part.data?.time && typeof part.data.time === "object" ? part.data.time : {}
      const rStarted = Number(rt.created ?? part.time_created) || 0
      const rDone = Number(rt.completed ?? rt.end) || 0
      const rFresh = rStarted === 0 || Date.now() - rStarted <= WORKING_WINDOW_MS
      if (rDone === 0 && rFresh) info.runningReasoning = true
    }
  }
  return info
}

function activityGroup(parts) {
  const info = activitySummary(parts)
  const details = el("details", "part activity")
  const summary = el("summary")
  const wrap = el("span", "activity-body")

  const head = el("span", "activity-head")
  const active = Boolean(info.running || info.runningReasoning)
  head.append(el("span", "activity-title", active ? "Trabajando ahora" : "Actividad"))
  const stats = [`${info.steps} ${info.steps === 1 ? "paso" : "pasos"}`]
  if (info.tools > 0) stats.push(`${info.tools} ${info.tools === 1 ? "herramienta" : "herramientas"}`)
  if (info.reasoning > 0) stats.push(`${info.reasoning} ${info.reasoning === 1 ? "razonamiento" : "razonamientos"}`)
  if (info.duration > 0) stats.push(formatDuration(info.duration))
  head.append(el("span", "activity-count", stats.join(" · ")))
  wrap.append(head)

  if (info.toolCounts.size > 0) {
    const toolsLine = el("span", "activity-tools")
    for (const [rawName, count] of info.toolCounts) {
      toolsLine.append(el("span", "activity-tool", `${toolLabel(rawName)}${count > 1 ? ` ×${count}` : ""}`))
    }
    wrap.append(toolsLine)
  }

  const current = info.running || info.lastTool
  if (!info.running && info.runningReasoning) {
    const line = el("span", "activity-now")
    line.append(el("span", "activity-now-label", "Ahora"))
    line.append(el("span", "activity-now-text", "Razonando…"))
    wrap.append(line)
  }
  if (current) {
    const line = el("span", "activity-now")
    line.append(el("span", "activity-now-label", info.running ? "Ahora" : "Última acción"))
    const snippet = toolSnippet(current)
    const rawStatus = typeof current.state?.status === "string" ? current.state.status : "en curso"
    const status = (rawStatus === "running" || rawStatus === "pending") && !info.running ? "stale" : rawStatus
    const text = `${toolLabel(current.name)}${snippet ? ` · ${snippet}` : ""} · ${statusLabel(status)}`
    line.append(el("span", "activity-now-text", text))
    line.title = text
    wrap.append(line)
  }

  if (info.lastReasoning) {
    const line = el("span", "activity-thought")
    line.append(el("span", "activity-now-label", "Razonamiento"))
    const thought = cleanLine(info.lastReasoning, 160)
    line.append(el("span", "activity-now-text", thought))
    line.title = thought
    wrap.append(line)
  }

  summary.append(wrap)
  details.append(summary)
  const body = el("div", "part-body activity-steps")
  details.append(body)
  let filled = false
  details.addEventListener("toggle", () => {
    if (!details.open || filled) return
    filled = true
    for (const part of parts) body.append(partElement(part))
  })
  return details
}

function renderAssistantRun(run) {
  const texts = []
  const parts = []
  let duration = 0
  let inputTokens = 0
  let outputTokens = 0
  let cost = 0
  let model = null
  let agent = ""
  for (const message of run) {
    const text = messageText(message)
    if (text) texts.push(text)
    for (const part of messageParts(message)) {
      if (part.type === "text") continue
      parts.push(part)
    }
    const data = message.data && typeof message.data === "object" ? message.data : {}
    const time = data.time && typeof data.time === "object" ? data.time : {}
    const started = Number(time.created)
    const finished = Number(time.completed)
    if (started > 0 && finished >= started) duration += finished - started
    const tokens = data.tokens && typeof data.tokens === "object" ? data.tokens : null
    if (tokens) {
      inputTokens += Number(tokens.input) || 0
      outputTokens += Number(tokens.output) || 0
    }
    cost += Number(data.cost) || 0
    if (!model && data.model) model = data.model
    if (!agent && typeof data.agent === "string") agent = data.agent
  }
  if (texts.length === 0 && parts.length === 0) return
  const wrapper = el("div", "msg assistant")
  wrapper.append(messageAvatar("assistant"))
  const content = el("div", "msg-content")
  const first = formatMessageTime(run[0].time_created)
  const last = formatMessageTime(run[run.length - 1].time_created)
  const metaBits = [roleLabel("assistant")]
  const modelText = modelLabel(model)
  if (modelText) metaBits.push(modelText)
  if (agent) metaBits.push(`agente ${agent}`)
  if (duration > 0) metaBits.push(formatDuration(duration))
  if (inputTokens > 0 || outputTokens > 0) {
    metaBits.push(`${formatTokens(inputTokens)} entrada / ${formatTokens(outputTokens)} salida`)
  }
  if (cost > 0) metaBits.push(`$${cost.toFixed(cost < 0.01 ? 4 : 2)}`)
  metaBits.push(first === last ? last : `${first} – ${last}`)
  content.append(el("div", "meta", metaBits.join(" · ")))
  if (parts.length > 0) content.append(activityGroup(parts))
  for (const text of texts) content.append(el("div", "bubble", text))
  wrapper.append(content)
  transcriptMessages.append(wrapper)
}

function systemDetails(message, text) {
  const details = el("details", "system-details")
  const summary = el("summary", "system-summary")
  const description = typeof message.data?.description === "string" ? message.data.description.trim() : ""
  const lines = text.split(String.fromCharCode(10)).map((line) => line.trim()).filter(Boolean)
  summary.append(el("span", "system-preview", description || lines[0] || text))
  const toggle = el("span", "system-toggle", "Ver completo")
  summary.append(toggle)
  details.append(summary)
  const body = el("div", "system-body")
  body.append(el("pre", undefined, text))
  details.append(body)
  details.addEventListener("toggle", () => {
    toggle.textContent = details.open ? "Ocultar" : "Ver completo"
  })
  return details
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
    if (text) {
      const multiline = text.includes(String.fromCharCode(10))
      wrapper.append(text.length <= 140 && !multiline ? el("div", "bubble", text) : systemDetails(message, text))
    }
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

function messageFingerprint(message) {
  const data = message.data && typeof message.data === "object" ? message.data : {}
  const text = typeof data.text === "string" ? data.text : ""
  const summary = typeof data.summary === "string" ? data.summary : ""
  const parts = messageParts(message).map((part) => {
    const partData = part.data && typeof part.data === "object" ? part.data : {}
    const partText = typeof partData.text === "string" ? partData.text : ""
    const partName = typeof partData.name === "string" ? partData.name : ""
    const status = typeof partData.state?.status === "string" ? partData.state.status : ""
    let inputLength = ""
    try { inputLength = partData.state?.input === undefined ? "" : String(JSON.stringify(partData.state.input).length) } catch { inputLength = "x" }
    let outputLength = ""
    const output = partData.state?.output ?? partData.state?.content
    if (typeof output === "string") outputLength = String(output.length)
    else if (output !== undefined) {
      try { outputLength = String(JSON.stringify(output).length) } catch { outputLength = "x" }
    }
    return `${part.type || ""}:${partName}:${partText.length}:${status}:${inputLength}:${outputLength}`
  })
  return [
    message.message_id || "",
    message.seq ?? "",
    message.role || "",
    message.time_created ?? "",
    message.pending ? "p" : "",
    text.length,
    summary.length,
    parts.join(","),
  ].join(":")
}

function renderMessages(messages, { keepPosition = false } = {}) {
  const signature = `${messages.length}|${messages.map(messageFingerprint).join("|")}`
  if (signature === transcriptSignature) return
  const wasNearBottom = !keepPosition || nearBottom()
  transcriptSignature = signature
  transcriptMessages.replaceChildren()

  if (messages.length === 0) {
    transcriptMessages.append(emptyState("Esta sesión no tiene mensajes sincronizados."))
    return
  }

  let run = []
  const flushRun = () => {
    if (run.length === 0) return
    renderAssistantRun(run)
    run = []
  }
  for (const message of messages) {
    if (message.role === "assistant") {
      run.push(message)
      continue
    }
    flushRun()
    renderMessage(message)
  }
  flushRun()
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
  const workingCount = visible.filter((session) => sessionIsWorking(session)).length
  const countText =
    sessions.length === 0 ? "" : visible.length === sessions.length ? `${sessions.length}` : `${visible.length} de ${sessions.length}`
  sessionsCount.textContent = countText ? `${countText}${workingCount > 0 ? ` · ${workingCount} trabajando` : ""}` : ""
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
    const titleRow = el("span", "session-title-row")
    titleRow.append(el("span", "session-title", session.title || "Sin título"))
    const working = sessionIsWorking(session)
    const stateBadge = el("span", `session-state ${working ? "working" : "idle"}`, working ? "Trabajando" : "En espera")
    stateBadge.title = working
      ? "CraftCode está trabajando en esta sesión."
      : "CraftCode no está trabajando en esta sesión."
    titleRow.append(stateBadge)
    main.append(titleRow)
    main.append(el("span", "session-meta", `${deviceName(session.device_id)} · ${relativeTime(session.time_updated)}`))
    button.append(main)
    const arrow = el("span", "session-arrow", "›")
    arrow.setAttribute("aria-hidden", "true")
    button.append(arrow)
    button.setAttribute(
      "aria-label",
      `Abrir sesión: ${session.title || "Sin título"} · ${sessionIsWorking(session) ? "trabajando" : "en espera"}`,
    )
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

function applyWorkingState() {
  const working = sessionIsWorking(activeSession)
  if (transcriptWorking) transcriptWorking.hidden = !activeSession || !working
  if (messageInput) {
    messageInput.disabled = working || sendingMessage
    messageInput.placeholder = working ? "CraftCode está trabajando en esta sesión…" : "Escribe un mensaje para CraftCode…"
  }
  if (sendMessageButton) sendMessageButton.disabled = working || sendingMessage
  if (!working && composerStatus?.textContent.startsWith("CraftCode está trabajando")) setComposerStatus("")
  if (working && !sendingMessage) {
    const detail = workingDetail ? ` · ${workingDetail}` : ""
    setComposerStatus(`CraftCode está trabajando${detail}. Espera a que termine para enviar otro mensaje.`)
  }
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
    if (pendingWork && pendingWork.until <= Date.now()) pendingWork = null
    const signature = JSON.stringify({ devices: nextDevices, sessions: nextSessions, pending: pendingWork?.key ?? null })
    devices = nextDevices
    sessions = nextSessions
    if (selectedDeviceId && !devices.some((device) => device.id === selectedDeviceId)) selectedDeviceId = null
    if (activeSession) {
      const current = sessions.find(
        (session) => session.device_id === activeSession.device_id && session.session_id === activeSession.session_id,
      )
      if (current) {
        activeSession.working = Boolean(current.working)
        if (current.working && pendingWork?.key === sessionKey(activeSession)) pendingWork = null
      }
    }
    if (signature !== listSignature) {
      listSignature = signature
      renderDevices()
      renderSessions()
    }
    if (activeSession) {
      applyWorkingState()
      renderSyncBadge(activeSession)
    }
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
  workingDetail = ""
  hideNewResponseNotice()
  document.body.classList.remove("in-transcript", "chat-open")
  transcriptPanel.hidden = true
  chatEmpty.hidden = false
  renderSessions()
  renderSyncBadge(null)
  transcriptMessages.replaceChildren()
  messageInput.value = ""
  autoGrow()
  applyWorkingState()
  setComposerStatus("")
  setStatus("")
}

async function loadTranscript(session, silent = false) {
  try {
    const data = await api(
      `/devices/${encodeURIComponent(session.device_id)}/sessions/${encodeURIComponent(session.session_id)}/messages`,
    )
    if (activeSession !== session) return
    const rawMessages = data.messages ?? []
    const messages = visibleMessages(rawMessages)
    const assistantCount = messages.filter((message) => message.role === "assistant").length
    const hasNewAssistant = silent && transcriptAssistantCount !== null && assistantCount > transcriptAssistantCount
    transcriptAssistantCount = assistantCount
    if (activeSession) {
      const lastMessage = rawMessages.length > 0 ? rawMessages[rawMessages.length - 1] : null
      const lastRole = lastMessage?.role ?? null
      const lastTime = Number(lastMessage?.time_created) || 0
      const recent = lastTime === 0 || Date.now() - lastTime <= WORKING_WINDOW_MS
      const serverWorking = isWorkingRole(lastRole) && recent
      if (serverWorking && pendingWork?.key === sessionKey(activeSession)) pendingWork = null
      workingDetail = serverWorking ? liveActivityText(messages) : ""
      activeSession.working = serverWorking
      const sessionEntry = sessions.find(
        (item) => item.device_id === activeSession.device_id && item.session_id === activeSession.session_id,
      )
      if (sessionEntry && Boolean(sessionEntry.working) !== serverWorking) {
        sessionEntry.working = serverWorking
        const scrollTop = sessionsList.scrollTop
        renderSessions()
        sessionsList.scrollTop = scrollTop
      }
      applyWorkingState()
    }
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
  workingDetail = ""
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
  applyWorkingState()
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
    const loginIdentifierOk =
      email.length >= 2 && email.length <= 320 && !/\s/.test(email) && (!email.includes("@") || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    if (registering ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 320 : !loginIdentifierOk) {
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
  if (!activeSession || sendingMessage || sessionIsWorking(activeSession)) return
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
    pendingWork = { key: sessionKey(activeSession), until: Date.now() + PENDING_WORK_MS }
    outgoing.push({
      sessionKey: `${activeSession.device_id}:${activeSession.session_id}`,
      text,
      sentAt: Date.now(),
    })
    renderSessions()
    applyWorkingState()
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
    applyWorkingState()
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
