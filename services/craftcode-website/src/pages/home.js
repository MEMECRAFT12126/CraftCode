import "../site.js"

const LEADERBOARD_API =
  typeof __ACCOUNT_API_URL__ === "string" ? __ACCOUNT_API_URL__ : "https://craftcode-account-api-production.bddjf00.workers.dev"

const leaderboardEl = document.querySelector("#leaderboard")

function levelLabel(level) {
  return Number(level) === 1 ? "Nivel 1" : `Nivel ${Number(level) || 0}`
}

function formatXp(value) {
  return `${(Number(value) || 0).toLocaleString("es-ES")} XP`
}

function initials(name) {
  const clean = String(name || "").trim()
  if (!clean) return "?"
  const parts = clean.split(/\s+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2)
  return `${parts[0][0]}${parts[1][0]}`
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
  const list = document.createElement("ol")
  list.className = "leaderboard-list"
  users.slice(0, 20).forEach((user, index) => {
    const item = document.createElement("li")
    item.className = index < 3 ? `leaderboard-row leaderboard-row--top leaderboard-row--${index + 1}` : "leaderboard-row"

    const rank = document.createElement("span")
    rank.className = "leaderboard-rank"
    rank.textContent = index === 0 ? "🥇" : index === 1 ? "🥈" : index === 2 ? "🥉" : `#${index + 1}`

    const avatar = document.createElement("span")
    avatar.className = "leaderboard-avatar"
    avatar.setAttribute("aria-hidden", "true")
    avatar.textContent = initials(user.name)

    const main = document.createElement("span")
    main.className = "leaderboard-main"

    const name = document.createElement("span")
    name.className = "leaderboard-name"
    name.textContent = user.name || "Miembro"

    const xp = document.createElement("span")
    xp.className = "leaderboard-xp"
    xp.textContent = formatXp(user.xp)

    main.append(name, xp)

    const level = document.createElement("span")
    level.className = "leaderboard-level"
    level.textContent = levelLabel(user.level)

    item.append(rank, avatar, main, level)
    list.append(item)
  })
  leaderboardEl.append(list)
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

void loadLeaderboard()
