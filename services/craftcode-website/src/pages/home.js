import "../site.js"

const LEADERBOARD_API =
  typeof __ACCOUNT_API_URL__ === "string" ? __ACCOUNT_API_URL__ : "https://craftcode-account-api-production.bddjf00.workers.dev"

const leaderboardEl = document.querySelector("#leaderboard")
const stepsEl = document.querySelector(".lp-steps")
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

document.documentElement.classList.add("lp-js")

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

// Timeline: activa conectores y pasos al entrar en pantalla
function initSteps() {
  if (!stepsEl) return
  if (reduceMotion || !("IntersectionObserver" in window)) {
    stepsEl.classList.add("is-active")
    return
  }
  try {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue
          stepsEl.classList.add("is-active")
          observer.disconnect()
        }
      },
      { threshold: 0.2, rootMargin: "0px 0px -6% 0px" },
    )
    observer.observe(stepsEl)
  } catch {
    stepsEl.classList.add("is-active")
  }
}

// Inclinación suave del mockup con puntero fino (solo si no hay movimiento reducido)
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
      mock.style.setProperty("--ry", `${(-3.5 - x * 6).toFixed(2)}deg`)
      mock.style.setProperty("--rx", `${(1.4 - y * 4).toFixed(2)}deg`)
    })
  })
  visual.addEventListener("pointerleave", () => {
    cancelAnimationFrame(frame)
    mock.style.removeProperty("--ry")
    mock.style.removeProperty("--rx")
  })
}

// Enlaces directos de descarga usando el manifiesto público de /descargar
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

initSteps()
initMockTilt()
void initDownloadButtons()
void loadLeaderboard()
