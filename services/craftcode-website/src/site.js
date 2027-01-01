// Shared behaviour for every page of the site: mobile menu, header state, scroll
// progress, reveal animations and footer year.

const menuButton = document.querySelector(".menu-toggle")
const navigation = document.querySelector("#main-nav")

function setMenu(open) {
  navigation?.classList.toggle("open", open)
  menuButton?.setAttribute("aria-expanded", String(open))
  menuButton?.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú")
}

menuButton?.addEventListener("click", () => setMenu(!navigation?.classList.contains("open")))

navigation?.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => setMenu(false)))

function normalizePath(value) {
  let clean = value || "/"
  while (clean.length > 1 && clean.endsWith("/")) clean = clean.slice(0, -1)
  return clean || "/"
}

function markCurrentTab() {
  if (!navigation) return
  const current = normalizePath(location.pathname)
  for (const link of navigation.querySelectorAll("a")) {
    const href = link.getAttribute("href")
    if (!href || !href.startsWith("/")) continue
    const target = normalizePath(href)
    const active = target === "/" ? current === "/" : current === target || current.startsWith(target + "/")
    if (active) link.setAttribute("aria-current", "page")
    else link.removeAttribute("aria-current")
  }
}

markCurrentTab()

window.addEventListener("resize", () => {
  if (window.innerWidth > 1180 && navigation?.classList.contains("open")) setMenu(false)
})

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && navigation?.classList.contains("open")) setMenu(false)
})

document.addEventListener("click", (event) => {
  if (!navigation?.classList.contains("open")) return
  if (event.target instanceof Node && menuButton?.contains(event.target)) return
  if (event.target instanceof Node && navigation.contains(event.target)) return
  setMenu(false)
})

document.querySelectorAll("[data-year]").forEach((node) => {
  node.textContent = String(new Date().getFullYear())
})

const header = document.querySelector(".site-header")
const progress = document.querySelector(".scroll-progress")

const onScroll = () => {
  header?.classList.toggle("is-scrolled", window.scrollY > 8)

  if (!progress) return
  const max = document.documentElement.scrollHeight - window.innerHeight
  const value = max > 0 ? Math.min(Math.max(window.scrollY / max, 0), 1) : 0
  progress.style.transform = `scaleX(${value})`
}

onScroll()
window.addEventListener("scroll", onScroll, { passive: true })
window.addEventListener("resize", onScroll, { passive: true })

const revealItems = [...document.querySelectorAll("[data-reveal]")]
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches

function revealVisible() {
  const limit = window.innerHeight * 0.94
  for (const item of revealItems) {
    if (item.classList.contains("is-visible")) continue
    if (item.getBoundingClientRect().top <= limit) item.classList.add("is-visible")
  }
}

if (reduceMotion) {
  document.documentElement.classList.add("no-reveal")
} else {
  revealItems.forEach((item, index) => {
    item.style.transitionDelay = `${Math.min(index % 3, 2) * 60}ms`
  })
  revealVisible()
  window.addEventListener("scroll", revealVisible, { passive: true })
  window.addEventListener("resize", revealVisible, { passive: true })
  window.addEventListener("load", revealVisible)
}

// Anuncio de X (@Memecraft12126): visible al entrar y cada 5 minutos. Al cerrarlo
// queda oculto hasta el siguiente ciclo; el clic abre el perfil en una pestaña nueva.
const X_PROMO_URL = "https://x.com/Memecraft12126"
const X_PROMO_INTERVAL_MS = 5 * 60 * 1000
const X_LOGO_SVG =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>'

function setupXPromo() {
  if (document.querySelector("[data-x-promo]")) return
  const banner = document.createElement("aside")
  banner.className = "x-promo"
  banner.dataset.xPromo = "true"
  banner.setAttribute("role", "complementary")
  banner.setAttribute("aria-label", "Anuncio de CraftCode en X")
  banner.hidden = true
  banner.innerHTML = `<a class="x-promo-link" href="${X_PROMO_URL}" target="_blank" rel="noopener noreferrer">
      <span class="x-promo-logo">${X_LOGO_SVG}</span>
      <span class="x-promo-copy">
        <span class="x-promo-kicker">CraftCode en X</span>
        <strong>@Memecraft12126</strong>
        <span class="x-promo-text">Novedades, avances y sorteos de CraftCode.</span>
      </span>
      <span class="x-promo-cta">Ver perfil <span aria-hidden="true">↗</span></span>
    </a>
    <button class="x-promo-close" type="button" aria-label="Cerrar anuncio">×</button>`
  document.body.appendChild(banner)

  let hideTimer
  const show = () => {
    clearTimeout(hideTimer)
    banner.hidden = false
    requestAnimationFrame(() => banner.classList.add("is-visible"))
  }
  const hide = () => {
    banner.classList.remove("is-visible")
    hideTimer = setTimeout(() => {
      if (!banner.classList.contains("is-visible")) banner.hidden = true
    }, 240)
  }

  banner.querySelector(".x-promo-close")?.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    hide()
  })

  show()
  window.setInterval(show, X_PROMO_INTERVAL_MS)
}

if (document.body) setupXPromo()
else document.addEventListener("DOMContentLoaded", setupXPromo, { once: true })
