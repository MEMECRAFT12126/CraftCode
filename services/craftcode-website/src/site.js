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
