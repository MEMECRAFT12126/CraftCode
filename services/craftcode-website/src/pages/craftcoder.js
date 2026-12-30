// CraftCoder Web: CraftCode maneja la web de CraftCode dentro del marco con un cursor visible.
// Acciones locales desde el chat o remotas por el puente WebSocket (127.0.0.1:8788).

const frame = document.querySelector("#cw-frame")
const viewport = document.querySelector(".cw-viewport")
const cursor = document.querySelector("#cw-cursor")
const ripple = document.querySelector("#cw-ripple")
const log = document.querySelector("#cw-log")
const form = document.querySelector("#cw-form")
const input = document.querySelector("#cw-input")
const backButton = document.querySelector("#cw-back")
const homeButton = document.querySelector("#cw-home")
const addressForm = document.querySelector("#cw-address-form")
const addressInput = document.querySelector("#cw-address")
const statusEl = document.querySelector("#cw-status")
const bridgeEl = document.querySelector("#cw-bridge")
const bridgeText = document.querySelector("#cw-bridge-text")

const PAGES = {
  inicio: "/",
  home: "/",
  casa: "/",
  caracteristicas: "/caracteristicas",
  característica: "/caracteristicas",
  funciones: "/caracteristicas",
  diagramas: "/diagramas",
  proveedores: "/proveedores",
  planes: "/planes",
  precios: "/planes",
  skills: "/skills",
  habilidades: "/skills",
  craftauth: "/craftauth",
  comunidad: "/comunidad",
  discord: "/comunidad",
  novedades: "/novedades",
  preguntas: "/preguntas",
  faq: "/preguntas",
  descargar: "/descargar",
  descarga: "/descargar",
  promocion: "/promocion",
  promoción: "/promocion",
  marca: "/marca",
  dashboard: "/dashboard",
  chat: "/dashboard",
  admin: "/admin",
  craftcoder: "/craftcoder",
}

const historyStack = []
let currentPath = "/"
let cursorX = 0
let cursorY = 0
let navResolvers = []

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function setStatus(text) {
  if (statusEl) statusEl.textContent = text
}

function addLog(kind, text) {
  if (!log) return
  const node = document.createElement("div")
  node.className = `cw-msg is-${kind}`
  node.textContent = text
  log.append(node)
  log.scrollTop = log.scrollHeight
}

function frameDoc() {
  try {
    return frame?.contentDocument ?? null
  } catch {
    return null
  }
}

function frameWindow() {
  try {
    return frame?.contentWindow ?? null
  } catch {
    return null
  }
}

function waitForLoad(timeout = 8000) {
  return new Promise((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      frame?.removeEventListener("load", finish)
      clearTimeout(timer)
      resolve(true)
    }
    const timer = setTimeout(() => {
      if (done) return
      done = true
      frame?.removeEventListener("load", finish)
      resolve(false)
    }, timeout)
    frame?.addEventListener("load", finish)
    navResolvers.push(finish)
  })
}

frame?.addEventListener("load", () => {
  const resolvers = navResolvers.splice(0)
  for (const resolve of resolvers) resolve()
  frameWindow()?.addEventListener?.("beforeunload", () => {})
})

function stagePoint(x, y) {
  return { x, y }
}

function showCursor(x, y, duration = 380) {
  if (!cursor) return
  const bounds = viewport.getBoundingClientRect()
  const tx = Math.max(8, Math.min(bounds.width - 8, x))
  const ty = Math.max(8, Math.min(bounds.height - 8, y))
  cursor.style.transitionDuration = duration > 0 ? `${duration}ms, 180ms` : "0ms, 180ms"
  cursorX = tx
  cursorY = ty
  cursor.style.transform = `translate(${tx}px, ${ty}px)`
  cursor.classList.add("is-visible")
}

function moveCursor(x, y, duration = 380) {
  showCursor(x, y, duration)
  return sleep(duration + 60)
}

function pulseClick() {
  if (!ripple) return
  ripple.classList.remove("is-active")
  void ripple.offsetWidth
  ripple.classList.add("is-active")
}

function centerPoint() {
  const bounds = viewport.getBoundingClientRect()
  return stagePoint(bounds.width / 2, bounds.height / 2)
}

function visibleRect(el) {
  if (!el) return null
  const rect = el.getBoundingClientRect()
  if (!rect || rect.width < 1 || rect.height < 1) return null
  return rect
}

function stageFromFramePoint(frameX, frameY) {
  const frameRect = frame.getBoundingClientRect()
  const viewportRect = viewport.getBoundingClientRect()
  const scaleX = frameRect.width > 0 ? frameRect.width / (frame.clientWidth || frameRect.width) : 1
  const scaleY = frameRect.height > 0 ? frameRect.height / (frame.clientHeight || frameRect.height) : 1
  return stagePoint(frameRect.left - viewportRect.left + frameX * scaleX, frameRect.top - viewportRect.top + frameY * scaleY)
}

async function navigate(path, options = {}) {
  if (!frame) return { ok: false, error: "No hay navegador." }
  const normalized = normalizePath(path)
  if (!normalized) return { ok: false, error: `Ruta no válida: ${path}` }
  if (normalized === currentPath && !options.force) {
    setStatus(normalized)
    return { ok: true, path: normalized, unchanged: true }
  }
  if (options.push !== false && currentPath) historyStack.push(currentPath)
  currentPath = normalized
  if (addressInput) addressInput.value = normalized
  setStatus("Cargando…")
  const loaded = waitForLoad()
  frame.src = normalized
  const ok = await loaded
  await sleep(160)
  setStatus(ok ? normalized : "Sin respuesta")
  return ok ? { ok: true, path: normalized } : { ok: false, error: `La página ${normalized} tardó demasiado en cargar.` }
}

// En Windows, Git Bash convierte «/planes» en «C:/.../Git/planes» al pasarlo como argumento.
function repairPath(value) {
  const normalized = value.replace(/\\/g, "/")
  if (!/^\/?[A-Za-z]:\//.test(normalized)) return value
  const parts = normalized.replace(/\/+$/, "").split("/")
  const tail = parts[parts.length - 1] ?? ""
  const lower = tail.toLowerCase()
  if (!tail || lower === "git") return "/"
  return Object.hasOwn(PAGES, lower) ? PAGES[lower] : `/${lower}`
}

function normalizePath(value) {
  let text = String(value ?? "").trim()
  if (!text) return null
  text = repairPath(text)
  const lower = text.toLowerCase().replace(/^\/+/, "")
  if (Object.hasOwn(PAGES, lower)) return PAGES[lower]
  if (/^https?:\/\//i.test(text)) {
    try {
      const url = new URL(text)
      if (url.origin !== location.origin) return null
      text = url.pathname
    } catch {
      return null
    }
  }
  if (!text.startsWith("/")) text = `/${text}`
  return text
}

function findClickable(text) {
  const doc = frameDoc()
  if (!doc) return null
  const query = text.trim().toLowerCase()
  if (!query) return null
  const candidates = Array.from(
    doc.querySelectorAll("a, button, [role='button'], input[type='submit'], input[type='button'], summary, label"),
  )
  const matches = candidates.filter((el) => {
    const label = `${el.innerText ?? el.textContent ?? ""} ${el.getAttribute("aria-label") ?? ""} ${el.value ?? ""}`
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
    return label.includes(query) && visibleRect(el) !== null
  })
  if (matches.length === 0) return null
  matches.sort((a, b) => {
    const aExact = (a.innerText ?? a.textContent ?? a.value ?? "").trim().toLowerCase() === query ? 0 : 1
    const bExact = (b.innerText ?? b.textContent ?? b.value ?? "").trim().toLowerCase() === query ? 0 : 1
    if (aExact !== bExact) return aExact - bExact
    const ar = a.getBoundingClientRect()
    const br = b.getBoundingClientRect()
    return ar.top - br.top || ar.left - br.left
  })
  return matches[0] ?? null
}

async function clickElement(el, label) {
  if (!el) return { ok: false, error: "No encontré ese elemento en la página." }
  el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
  await sleep(140)
  const rect = visibleRect(el)
  if (!rect) return { ok: false, error: "El elemento no está visible." }
  const point = stageFromFramePoint(rect.left + rect.width / 2, rect.top + Math.min(rect.height / 2, 18))
  addLog("action", `Clic en «${label}»`)
  await moveCursor(point.x, point.y, 360)
  pulseClick()
  await sleep(180)
  const doc = frameDoc()
  const win = frameWindow()
  const isLink = el.tagName === "A" && el.getAttribute("href") && !el.getAttribute("target")
  const href = isLink ? el.getAttribute("href") : null
  const beforePath = currentPath
  try {
    el.focus?.({ preventScroll: true })
  } catch {}
  el.dispatchEvent(new win.MouseEvent("mouseover", { bubbles: true }))
  el.dispatchEvent(new win.MouseEvent("mousedown", { bubbles: true }))
  el.dispatchEvent(new win.MouseEvent("mouseup", { bubbles: true }))
  if (isLink) {
    const loaded = waitForLoad(7000)
    el.click()
    await loaded
    await sleep(160)
    if (href && href.startsWith("/")) {
      currentPath = href.split("#")[0]
      if (beforePath !== currentPath) historyStack.push(beforePath)
      if (addressInput) addressInput.value = currentPath
      setStatus(currentPath)
    }
    return { ok: true, clicked: label, path: currentPath }
  }
  el.click()
  await sleep(320)
  const afterPath = normalizePathIfSame(frameWindow()?.location?.pathname)
  if (afterPath && afterPath !== currentPath) {
    historyStack.push(currentPath)
    currentPath = afterPath
    if (addressInput) addressInput.value = afterPath
    setStatus(afterPath)
  }
  return { ok: true, clicked: label, path: currentPath }
}

function normalizePathIfSame(pathname) {
  const doc = frameDoc()
  if (doc && doc.location && doc.location.origin !== location.origin) return null
  return pathname || null
}

async function clickText(text) {
  await waitForFrameReady()
  let el = findClickable(text)
  if (!el) return { ok: false, error: `No encontré «${text}» en esta página.` }
  return clickElement(el, text)
}

async function waitForFrameReady() {
  const doc = frameDoc()
  if (doc && doc.readyState === "complete" && doc.body) return true
  await waitForLoad(4000)
  await sleep(100)
  return true
}

function isVisibleElement(el, win) {
  if (!el) return false
  const style = win.getComputedStyle(el)
  if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false
  const rect = el.getBoundingClientRect()
  return rect.width >= 1 && rect.height >= 1
}

function hasWholeWord(text, needle) {
  let from = 0
  while (from <= text.length) {
    const index = text.indexOf(needle, from)
    if (index === -1) return false
    const before = index > 0 ? text[index - 1] : ""
    const after = text[index + needle.length] ?? ""
    const wordChar = (ch) => ch !== "" && /[\p{L}\p{N}]/u.test(ch)
    if (!wordChar(before) && !wordChar(after)) return true
    from = index + 1
  }
  return false
}

function textScore(text, needle) {
  const normalized = String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase()
  if (!normalized || !normalized.includes(needle)) return null
  if (normalized === needle) return 0
  if (hasWholeWord(normalized, needle)) return normalized.startsWith(needle) ? 1 : 2
  if (normalized.startsWith(needle)) return 3
  return 4
}

async function searchText(query) {
  const text = String(query ?? "").trim()
  if (!text) return { ok: false, error: "Escribe qué quieres buscar." }
  await waitForFrameReady()
  const doc = frameDoc()
  const win = frameWindow()
  if (!doc || !win) return { ok: false, error: "La página aún no está lista." }
  const needle = text.replace(/\s+/g, " ").toLowerCase()
  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!node.nodeValue || !node.nodeValue.toLowerCase().includes(needle)) return NodeFilter.FILTER_REJECT
      const parent = node.parentElement
      if (!parent) return NodeFilter.FILTER_REJECT
      if (["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE"].includes(parent.tagName)) return NodeFilter.FILTER_REJECT
      // Los menús ocultos tienen nodos de texto con tamaño 0: no cuentan ni mueven el cursor.
      if (!isVisibleElement(parent, win)) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    },
  })
  const hits = []
  let node
  while ((node = walker.nextNode()) && hits.length < 60) {
    const parent = node.parentElement
    if (!parent) continue
    const snippet = (parent.innerText || node.nodeValue || "").replace(/\s+/g, " ").trim()
    const score = textScore(snippet, needle)
    if (score === null) continue
    hits.push({ parent, score, snippet })
  }
  if (hits.length === 0) {
    addLog("agent", `No encontré «${text}» en esta página.`)
    return { ok: false, error: `No encontré «${text}» en esta página.` }
  }
  // Primero la coincidencia exacta o de palabra completa (la tarjeta «Pro»), no «Proveedores».
  hits.sort((a, b) => a.score - b.score)
  const best = hits[0]
  const target = best.parent
  const highlighted = []
  const seen = new Set()
  for (const hit of hits) {
    if (highlighted.length >= 12) break
    if (seen.has(hit.parent)) continue
    seen.add(hit.parent)
    const previous = hit.parent.style.outline
    hit.parent.style.outline = "2px solid #ffd23f"
    hit.parent.style.outlineOffset = "2px"
    highlighted.push({ parent: hit.parent, previous })
  }
  target.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
  await sleep(160)
  const rect = visibleRect(target)
  if (rect) {
    const point = stageFromFramePoint(rect.left + Math.min(rect.width / 2, 80), rect.top + Math.min(rect.height / 2, 14))
    addLog("action", `Busca «${text}» · ${hits.length} coincidencia${hits.length === 1 ? "" : "s"}`)
    await moveCursor(point.x, point.y, 380)
  }
  const snippet = best.snippet.slice(0, 260)
  addLog("agent", `Encontré «${text}» (${hits.length} coincidencia${hits.length === 1 ? "" : "s"}): ${snippet}`)
  setTimeout(() => {
    for (const item of highlighted) {
      if (item.parent?.isConnected) item.parent.style.outline = item.previous
    }
  }, 3200)
  return { ok: true, query: text, count: hits.length, snippet, path: currentPath }
}

async function readPage() {
  await waitForFrameReady()
  const doc = frameDoc()
  if (!doc) return { ok: false, error: "La página aún no está lista." }
  const title = doc.title || currentPath
  const text = (doc.body?.innerText ?? "")
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  const summary = text.slice(0, 900)
  addLog("agent", `Leo ${title} (${currentPath}):\n${summary}${text.length > summary.length ? "…" : ""}`)
  setStatus("Leído")
  return { ok: true, title, path: currentPath, text: summary, length: text.length }
}

async function typeInto(value) {
  const text = String(value ?? "")
  if (!text) return { ok: false, error: "No hay texto para escribir." }
  await waitForFrameReady()
  const doc = frameDoc()
  const win = frameWindow()
  if (!doc || !win) return { ok: false, error: "La página aún no está lista." }
  const fields = Array.from(
    doc.querySelectorAll("input[type='search'], input[type='text'], input[type='email'], input:not([type]), textarea"),
  ).filter((el) => visibleRect(el) !== null && !el.disabled && !el.readOnly)
  const field = doc.activeElement && fields.includes(doc.activeElement) ? doc.activeElement : fields[0]
  if (!field) return { ok: false, error: "No encontré un campo de texto en esta página." }
  field.scrollIntoView({ block: "center", inline: "center", behavior: "instant" })
  await sleep(140)
  const rect = visibleRect(field)
  if (rect) {
    const point = stageFromFramePoint(rect.left + Math.min(rect.width / 2, 90), rect.top + rect.height / 2)
    addLog("action", `Escribe «${text}»`)
    await moveCursor(point.x, point.y, 360)
    pulseClick()
    await sleep(160)
  }
  const proto = field instanceof win.HTMLTextAreaElement ? win.HTMLTextAreaElement.prototype : win.HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set
  if (setter) setter.call(field, text)
  else field.value = text
  field.dispatchEvent(new win.Event("input", { bubbles: true }))
  field.dispatchEvent(new win.Event("change", { bubbles: true }))
  field.focus?.({ preventScroll: true })
  return { ok: true, typed: text, field: field.getAttribute("placeholder") || field.getAttribute("aria-label") || field.name || "campo" }
}

async function scrollPage(direction) {
  await waitForFrameReady()
  const win = frameWindow()
  if (!win) return { ok: false, error: "La página aún no está lista." }
  const value = String(direction ?? "down").toLowerCase()
  const delta = value === "up" || value === "arriba" || value === "-1" ? -600 : 600
  const center = centerPoint()
  await moveCursor(center.x, center.y, 260)
  win.scrollBy({ top: delta, behavior: "smooth" })
  addLog("action", delta < 0 ? "Sube la página" : "Baja la página")
  await sleep(420)
  return { ok: true, scrolled: delta < 0 ? "up" : "down" }
}

async function goBack() {
  const previous = historyStack.pop()
  if (!previous) {
    addLog("agent", "No hay una página anterior en el historial.")
    return { ok: false, error: "No hay página anterior." }
  }
  addLog("action", "Atrás")
  return navigate(previous, { push: false })
}

async function goHome() {
  addLog("action", "Inicio")
  return navigate("/")
}

async function execute(action, value) {
  await waitForFrameReady()
  const name = String(action ?? "").toLowerCase()
  let result
  if (name === "open" || name === "navigate" || name === "goto") {
    const text = String(value ?? "").trim()
    if (!text) return { ok: false, error: "Indica la página: /planes, /skills, /descargar…" }
    const lower = text.toLowerCase()
    const path = Object.hasOwn(PAGES, lower) ? PAGES[lower] : normalizePath(lower.startsWith("http") ? text : `/${text.replace(/^\/+/, "")}`)
    a: {
      if (!path) {
        result = { ok: false, error: "Solo puedo abrir páginas de CraftCode desde aquí." }
        break a
      }
      addLog("action", `Abre ${path}`)
      result = await navigate(path)
    }
  } else if (name === "click") {
    result = await clickText(String(value ?? ""))
  } else if (name === "search" || name === "find") {
    result = await searchText(value)
  } else if (name === "read" || name === "summarize") {
    result = await readPage()
  } else if (name === "type" || name === "write") {
    result = await typeInto(value)
  } else if (name === "scroll") {
    result = await scrollPage(value)
  } else if (name === "back") {
    result = await goBack()
  } else if (name === "home") {
    result = await goHome()
  } else if (name === "wait") {
    await sleep(Math.max(0, Math.min(10, Number(value) || 0.5)) * 1000)
    result = { ok: true }
  } else {
    result = { ok: false, error: `Acción no reconocida: ${action}` }
  }
  if (result?.ok === false && result.error) {
    addLog("error", result.error)
    setStatus("Sin resultado")
  }
  return result
}

function interpret(text) {
  const raw = text.trim()
  const lower = raw.toLowerCase()
  if (!raw) return { action: "wait", value: "0.2" }
  let match = /^(?:abre|abrir|ve a|ir a|entra a|entra en|navega a|open|goto)\s+(.+)$/i.exec(raw)
  if (match) return { action: "open", value: match[1] }
  match = /^(?:busca|buscar|encuentra|find|search)\s+(.+)$/i.exec(raw)
  if (match) return { action: "search", value: match[1] }
  match = /^(?:haz clic en|haz click en|clic en|click en|pulsa|toca|click)\s+(.+)$/i.exec(raw)
  if (match) return { action: "click", value: match[1] }
  match = /^(?:escribe|type|write)\s+(.+)$/i.exec(raw)
  if (match) return { action: "type", value: match[1] }
  if (/^(lee|leer|resume|resumir|qué hay|que hay|read)\b/i.test(lower)) return { action: "read", value: "" }
  if (/^(atrás|atras|volver|back)\b/i.test(lower)) return { action: "back", value: "" }
  if (/^(inicio|home|portada)\b/i.test(lower)) return { action: "home", value: "" }
  match = /^(?:sube|subir|scroll arriba|up)\b/i.exec(lower)
  if (match) return { action: "scroll", value: "up" }
  match = /^(?:baja|bajar|scroll|scroll abajo|down)\b/i.exec(lower)
  if (match) return { action: "scroll", value: "down" }
  return { action: "search", value: raw }
}

let busy = false

async function handleOrder(text) {
  if (busy) {
    addLog("error", "Espera a que termine la acción anterior.")
    return
  }
  busy = true
  addLog("user", text)
  const order = interpret(text)
  setStatus("Trabajando…")
  try {
    const result = await execute(order.action, order.value)
    if (result?.ok !== false) setStatus("Listo")
  } catch (error) {
    addLog("error", `Falló la acción: ${error?.message ?? error}`)
    setStatus("Error")
  } finally {
    busy = false
  }
}

form?.addEventListener("submit", (event) => {
  event.preventDefault()
  const text = input?.value?.trim() ?? ""
  if (!text) return
  input.value = ""
  void handleOrder(text)
})

document.querySelectorAll("[data-cw-tip]").forEach((button) => {
  button.addEventListener("click", () => {
    const text = button.getAttribute("data-cw-tip") ?? ""
    if (input && text) input.value = text
    void handleOrder(text)
  })
})

addressForm?.addEventListener("submit", (event) => {
  event.preventDefault()
  const value = addressInput?.value?.trim() ?? ""
  if (!value) return
  const lower = value.toLowerCase().replace(/^\/+/, "")
  const action = value.startsWith("/") || Object.hasOwn(PAGES, lower) || value.startsWith("http") ? "open" : "search"
  void handleOrder(action === "open" ? `abre ${value}` : `busca ${value}`)
})

backButton?.addEventListener("click", () => void handleOrder("atrás"))
homeButton?.addEventListener("click", () => void handleOrder("inicio"))

// ---- Puente local con el agente (WebSocket) ----

let bridgeUrl = `ws://127.0.0.1:${window.CRAFTCODER_BRIDGE_PORT || 8788}`
try {
  const query = new URLSearchParams(location.search)
  if (query.get("bridge")) bridgeUrl = query.get("bridge")
} catch {}

function setBridge(connected) {
  if (bridgeEl) bridgeEl.dataset.connected = connected ? "true" : "false"
  if (bridgeText) bridgeText.textContent = connected ? "Puente conectado" : "Solo local"
}

let socket = null

function connectBridge() {
  try {
    socket = new WebSocket(bridgeUrl)
  } catch {
    setBridge(false)
    return
  }
  socket.addEventListener("open", () => setBridge(true))
  socket.addEventListener("close", () => {
    setBridge(false)
    socket = null
    setTimeout(connectBridge, 2000)
  })
  socket.addEventListener("error", () => {
    try {
      socket?.close()
    } catch {}
  })
  socket.addEventListener("message", async (event) => {
    let data
    try {
      data = JSON.parse(event.data)
    } catch {
      return
    }
    const id = data?.id
    const action = data?.action
    const value = data?.value
    let result
    try {
      if (busy) result = { ok: false, error: "CraftCoder está ocupado con otra acción." }
      else {
        busy = true
        const label = { open: "Abre", click: "Clic en", search: "Busca", read: "Lee", type: "Escribe", scroll: "Scroll", back: "Atrás", home: "Inicio" }[action] ?? action
        if (action !== "read") addLog("action", value ? `${label} «${value}»` : label)
        result = await execute(action, value)
      }
    } catch (error) {
      result = { ok: false, error: `Falló la acción: ${error?.message ?? error}` }
    } finally {
      busy = false
    }
    try {
      socket?.send(JSON.stringify({ id, result }))
    } catch {}
  })
}

window.CraftCoderWeb = {
  execute,
  interpret,
  order: handleOrder,
  navigate,
  get path() {
    return currentPath
  },
}

const initial = centerPoint()
showCursor(initial.x, initial.y, 0)
addLog("agent", "Soy CraftCoder. Puedo abrir páginas, buscar, hacer clic y leer lo que hay en la web. Prueba: «abre planes».")
setBridge(false)
connectBridge()
