import "../site.js"

const LEADERBOARD_API =
  typeof __ACCOUNT_API_URL__ === "string" ? __ACCOUNT_API_URL__ : "https://craftcode-account-api-production.bddjf00.workers.dev"

const leaderboardEl = document.querySelector("#leaderboard")
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

document.documentElement.classList.add("lp-js")

/* ---------- Ranking de la comunidad ---------- */

function levelLabel(level) {
  return Number(level) === 1 ? "Nivel 1" : `Nivel ${Number(level) || 0}`
}

function formatXp(value) {
  return `${(Number(value) || 0).toLocaleString("es-ES")} XP`
}

function formatMessages(value) {
  const total = Number(value) || 0
  return `${total.toLocaleString("es-ES")} ${total === 1 ? "mensaje" : "mensajes"}`
}

function initials(name) {
  const clean = String(name || "").replace(/^[^0-9a-záéíóúüñ]+/i, "").trim()
  if (!clean) return "?"
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

function renderLeaderboard(users) {
  if (!leaderboardEl) return
  leaderboardEl.replaceChildren()
  if (!Array.isArray(users) || users.length === 0) {
    const empty = document.createElement("p")
    empty.className = "leaderboard-empty"
    empty.textContent = "Todavía no hay actividad en el ranking. Entra al Discord y escribe para aparecer."
    leaderboardEl.append(empty)
    return
  }

  const maxXp = Math.max(...users.map((user) => Number(user.xp) || 0), 1)
  const list = document.createElement("ol")
  list.className = "leaderboard-list"

  users.slice(0, 20).forEach((user, index) => {
    const item = document.createElement("li")
    item.className = index < 3 ? `leaderboard-row leaderboard-row--top leaderboard-row--${index + 1}` : "leaderboard-row"
    item.style.setProperty("--row-i", String(index))

    const rank = document.createElement("span")
    rank.className = "leaderboard-rank"
    rank.textContent = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : `#${index + 1}`
    rank.setAttribute("aria-label", `Puesto ${index + 1}`)

    const avatar = document.createElement("span")
    avatar.className = "leaderboard-avatar"
    avatar.setAttribute("aria-hidden", "true")
    avatar.style.setProperty("--av-h", String((index * 47 + 18) % 360))
    avatar.textContent = initials(user.name)

    const main = document.createElement("div")
    main.className = "leaderboard-main"

    const top = document.createElement("div")
    top.className = "leaderboard-top"

    const name = document.createElement("span")
    name.className = "leaderboard-name"
    name.textContent = user.name || "Miembro"

    const level = document.createElement("span")
    level.className = "leaderboard-level"
    level.textContent = levelLabel(user.level)
    top.append(name, level)

    const bar = document.createElement("div")
    bar.className = "leaderboard-bar"
    bar.setAttribute("aria-hidden", "true")
    const barFill = document.createElement("span")
    const pct = Math.max(6, Math.round(((Number(user.xp) || 0) / maxXp) * 100))
    barFill.style.setProperty("--bar-w", `${pct}%`)
    bar.append(barFill)

    const meta = document.createElement("div")
    meta.className = "leaderboard-meta"
    const xp = document.createElement("span")
    xp.className = "leaderboard-xp"
    xp.textContent = formatXp(user.xp)
    meta.append(xp)
    if (user.messages !== undefined) {
      const messages = document.createElement("span")
      messages.className = "leaderboard-msg"
      messages.textContent = formatMessages(user.messages)
      meta.append(messages)
    }

    main.append(top, bar, meta)
    item.append(rank, avatar, main)
    list.append(item)
  })

  leaderboardEl.append(list)
  requestAnimationFrame(() => requestAnimationFrame(() => list.classList.add("is-ready")))
}

async function loadLeaderboard() {
  if (!leaderboardEl) return
  try {
    const response = await fetch(`${LEADERBOARD_API}/leaderboard`, { cache: "no-store" })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    renderLeaderboard(data?.users ?? [])
  } catch {
    renderLeaderboard([])
  }
}

/* ---------- Pestañas de la demo del héroe ---------- */

function initWorkspace() {
  const root = document.querySelector("[data-workspace]")
  if (!root) return
  const tabs = [...root.querySelectorAll("[data-workspace-tab]")]
  const panels = [...root.querySelectorAll("[data-workspace-panel]")]
  const chips = [...document.querySelectorAll("[data-workspace-jump]")]
  if (tabs.length === 0 || panels.length === 0) return

  function activate(name, options = {}) {
    const target = tabs.find((tab) => tab.dataset.workspaceTab === name)
    if (!target) return
    tabs.forEach((tab) => {
      const active = tab === target
      tab.classList.toggle("is-active", active)
      tab.setAttribute("aria-selected", String(active))
      tab.tabIndex = active ? 0 : -1
    })
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.workspacePanel !== name
    })
    chips.forEach((chip) => chip.classList.toggle("is-active", chip.dataset.workspaceJump === name))
    if (options.focus) target.focus()
    if (options.scroll && window.matchMedia("(max-width: 1080px)").matches) {
      const visual = root.closest(".lp-hero-visual") ?? root
      visual.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" })
    }
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => activate(tab.dataset.workspaceTab))
    tab.addEventListener("keydown", (event) => {
      const keys = ["ArrowRight", "ArrowLeft", "Home", "End"]
      if (!keys.includes(event.key)) return
      event.preventDefault()
      let next = index
      if (event.key === "ArrowRight") next = (index + 1) % tabs.length
      if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length
      if (event.key === "Home") next = 0
      if (event.key === "End") next = tabs.length - 1
      activate(tabs[next].dataset.workspaceTab, { focus: true })
    })
  })

  chips.forEach((chip) => {
    chip.addEventListener("click", () => activate(chip.dataset.workspaceJump, { scroll: true }))
  })

  const initial = tabs.find((tab) => tab.getAttribute("aria-selected") === "true") ?? tabs[0]
  activate(initial.dataset.workspaceTab)
}

/* ---------- Pasos en pestañas ---------- */

function initSteps() {
  const root = document.querySelector("[data-steps]")
  if (!root) return
  const tabs = [...root.querySelectorAll("[data-step-tab]")]
  const panels = [...root.querySelectorAll("[data-step-panel]")]
  const fill = root.querySelector(".lp-steps-fill")
  const prev = root.querySelector("[data-step-prev]")
  const next = root.querySelector("[data-step-next]")
  const current = root.querySelector("[data-step-current]")
  if (tabs.length === 0 || panels.length === 0) return

  let active = Math.max(
    0,
    tabs.findIndex((tab) => tab.getAttribute("aria-selected") === "true"),
  )

  function show(index, options = {}) {
    active = Math.min(Math.max(index, 0), tabs.length - 1)
    tabs.forEach((tab, i) => {
      const on = i === active
      tab.classList.toggle("is-active", on)
      tab.setAttribute("aria-selected", String(on))
      tab.tabIndex = on ? 0 : -1
    })
    panels.forEach((panel, i) => {
      panel.hidden = i !== active
    })
    if (fill) {
      const progress = tabs.length > 1 ? (active / (tabs.length - 1)) * 100 : 0
      fill.style.setProperty("--step-progress", `${progress}%`)
    }
    if (current) current.textContent = String(active + 1).padStart(2, "0")
    if (prev) prev.disabled = active === 0
    if (next) next.disabled = active === tabs.length - 1
    if (options.focus) tabs[active].focus()
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => show(index))
    tab.addEventListener("keydown", (event) => {
      const keys = ["ArrowRight", "ArrowLeft", "Home", "End"]
      if (!keys.includes(event.key)) return
      event.preventDefault()
      let target = index
      if (event.key === "ArrowRight") target = (index + 1) % tabs.length
      if (event.key === "ArrowLeft") target = (index - 1 + tabs.length) % tabs.length
      if (event.key === "Home") target = 0
      if (event.key === "End") target = tabs.length - 1
      show(target, { focus: true })
    })
  })

  prev?.addEventListener("click", () => show(active - 1))
  next?.addEventListener("click", () => show(active + 1))
  show(active)
}

/* ---------- Filtro del mapa del producto ---------- */

function initHubFilter() {
  const buttons = [...document.querySelectorAll("[data-hub-filter]")]
  const grid = document.querySelector("[data-hub-grid]")
  if (buttons.length === 0 || !grid) return
  const cards = [...grid.querySelectorAll("[data-hub-category]")]
  const empty = document.querySelector("[data-hub-empty]")

  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const filter = button.dataset.hubFilter
      buttons.forEach((item) => {
        const on = item === button
        item.classList.toggle("is-active", on)
        item.setAttribute("aria-pressed", String(on))
      })
      let shown = 0
      cards.forEach((card) => {
        const visible = filter === "all" || card.dataset.hubCategory === filter
        card.hidden = !visible
        if (visible) {
          card.classList.add("is-visible")
          shown += 1
        }
      })
      grid.classList.remove("is-filtering")
      void grid.offsetWidth
      grid.classList.add("is-filtering")
      if (empty) empty.hidden = shown > 0
    })
  })
}

/* ---------- Luz que sigue al puntero ---------- */

function initSpotlight() {
  const items = [...document.querySelectorAll("[data-spotlight]")]
  if (items.length === 0) return
  for (const item of items) {
    item.addEventListener("pointermove", (event) => {
      const rect = item.getBoundingClientRect()
      const x = ((event.clientX - rect.left) / rect.width) * 100
      const y = ((event.clientY - rect.top) / rect.height) * 100
      item.style.setProperty("--mx", `${x.toFixed(1)}%`)
      item.style.setProperty("--my", `${y.toFixed(1)}%`)
    })
    item.addEventListener("pointerleave", () => {
      item.style.removeProperty("--mx")
      item.style.removeProperty("--my")
    })
  }
}

/* ---------- Inclinación suave de la demo ---------- */

function initMockTilt() {
  const visual = document.querySelector(".lp-hero-visual")
  const mock = visual?.querySelector(".lp-mock")
  const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches
  if (!visual || !mock || !finePointer || reduceMotion) return
  let frame = 0
  visual.addEventListener("pointermove", (event) => {
    const rect = visual.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width - 0.5
    const y = (event.clientY - rect.top) / rect.height - 0.5
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      mock.style.setProperty("--ry", `${(-2.5 - x * 5).toFixed(2)}deg`)
      mock.style.setProperty("--rx", `${(0.8 - y * 3.5).toFixed(2)}deg`)
    })
  })
  visual.addEventListener("pointerleave", () => {
    cancelAnimationFrame(frame)
    mock.style.removeProperty("--ry")
    mock.style.removeProperty("--rx")
  })
}

/* ---------- Botón volver arriba ---------- */

function initToTop() {
  const button = document.querySelector("[data-to-top]")
  if (!button) return
  const update = () => button.classList.toggle("is-visible", window.scrollY > 720)
  update()
  window.addEventListener("scroll", update, { passive: true })
  button.addEventListener("click", (event) => {
    if (!reduceMotion) {
      event.preventDefault()
      window.scrollTo({ top: 0, behavior: "smooth" })
    }
  })
}

/* ---------- Descarga directa desde el manifiesto público ---------- */

async function initDownloadButtons() {
  const installer = document.querySelector("#lp-installer")
  const portable = document.querySelector("#lp-portable")
  if (!installer && !portable) return
  try {
    const response = await fetch("/downloads/available.json", { cache: "no-store" })
    if (!response.ok) return
    const data = await response.json()
    if (installer && data.available && data.url) {
      installer.href = data.url
      installer.setAttribute("download", "")
    }
    if (portable) {
      if (data.portableAvailable && data.portableUrl) {
        portable.href = data.portableUrl
        portable.setAttribute("download", "")
      } else if (data.portableAvailable === false) {
        portable.hidden = true
      }
    }
  } catch {
    // Los botones conservan el enlace de respaldo a /descargar
  }
}

initWorkspace()
initSteps()
initHubFilter()
initSpotlight()
initMockTilt()
initToTop()
void initDownloadButtons()
void loadLeaderboard()
