import "../site.js"

const API =
  typeof __ACCOUNT_API_URL__ === "string" ? __ACCOUNT_API_URL__ : "https://craftcode-account-api-production.bddjf00.workers.dev"

const list = document.querySelector("#promotions-list")
const form = document.querySelector("#promotion-form")
const errorBox = document.querySelector("#promotion-error")
const successBox = document.querySelector("#promotion-success")
const submitButton = document.querySelector("#promotion-submit")

const PLAN_LABELS = { basico: "Web", pro: "App", premium: "Web + App" }
const PLACEMENT_LABELS = { web: "Web", app: "App", both: "Web y app" }

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function safeUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null
  } catch {
    return null
  }
}

function renderPromotions(promotions) {
  if (!list) return
  list.replaceChildren()
  if (!Array.isArray(promotions) || promotions.length === 0) {
    list.append(el("p", "promo-empty", "Todavía no hay promociones activas. La primera puede ser la tuya."))
    return
  }
  for (const promotion of promotions.slice(0, 12)) {
    const href = safeUrl(promotion.url)
    const card = el("article", "promo-card")
    const head = el("div", "promo-card-head")
    head.append(el("span", "promo-card-badge", PLACEMENT_LABELS[promotion.placement] ?? "Web"))
    head.append(el("span", "promo-card-plan", PLAN_LABELS[promotion.plan] ?? "Promoción"))
    card.append(head)
    card.append(el("h3", "promo-card-title", promotion.title || "Promoción"))
    if (promotion.advertiser) card.append(el("p", "promo-card-brand", promotion.advertiser))
    card.append(el("p", "promo-card-desc", promotion.description || ""))
    if (href) {
      const link = el("a", "promo-card-link", "Visitar sitio →")
      link.href = href
      link.target = "_blank"
      link.rel = "noopener noreferrer sponsored"
      card.append(link)
    }
    list.append(card)
  }
}

async function loadPromotions() {
  if (!list) return
  try {
    const response = await fetch(`${API}/promotions?placement=web`, { cache: "no-store" })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    renderPromotions(data?.promotions ?? [])
  } catch {
    renderPromotions([])
  }
}

document.querySelectorAll("[data-plan]").forEach((link) => {
  link.addEventListener("click", () => {
    const plan = form?.elements?.plan
    if (plan && link.dataset.plan) plan.value = link.dataset.plan
  })
})

function showMessage(box, message, visible) {
  if (!box) return
  box.textContent = message ?? ""
  box.hidden = !visible
}

form?.addEventListener("submit", async (event) => {
  event.preventDefault()
  showMessage(errorBox, "", false)
  showMessage(successBox, "", false)
  const data = new FormData(form)
  const payload = {
    advertiser: String(data.get("advertiser") ?? "").trim(),
    email: String(data.get("email") ?? "").trim(),
    title: String(data.get("title") ?? "").trim(),
    description: String(data.get("description") ?? "").trim(),
    url: String(data.get("url") ?? "").trim(),
    placement: String(data.get("placement") ?? "both"),
    plan: String(data.get("plan") ?? "premium"),
  }
  if (!payload.advertiser || !payload.title || !payload.description || !payload.email || !safeUrl(payload.url)) {
    showMessage(errorBox, "Completa todos los campos obligatorios y usa un enlace que empiece por http:// o https://.", true)
    return
  }
  if (submitButton) {
    submitButton.disabled = true
    submitButton.textContent = "Enviando…"
  }
  try {
    const response = await fetch(`${API}/promotions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    })
    const result = await response.json().catch(() => null)
    if (!response.ok) {
      const messages = {
        invalid_email: "El correo no parece válido.",
        invalid_url: "El enlace debe empezar por http:// o https://.",
        invalid_placement: "Elige dónde quieres aparecer.",
        invalid_plan: "Elige un plan.",
        rate_limited: "Has enviado demasiadas solicitudes seguidas. Espera unos minutos.",
      }
      throw new Error(messages[result?.code] ?? result?.error ?? `No se pudo enviar (HTTP ${response.status}).`)
    }
    form.reset()
    showMessage(successBox, "¡Solicitud enviada! Queda pendiente de revisión. Te avisaremos al correo indicado.", true)
  } catch (error) {
    showMessage(errorBox, error instanceof Error ? error.message : "No se pudo enviar la solicitud.", true)
  } finally {
    if (submitButton) {
      submitButton.disabled = false
      submitButton.textContent = "Enviar promoción"
    }
  }
})

void loadPromotions()
