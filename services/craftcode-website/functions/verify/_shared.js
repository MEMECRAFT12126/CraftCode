const encoder = new TextEncoder()

export const DEFAULT_GUILD_ID = "1582045372056997930"
export const DEFAULT_VERIFIED_ROLE_ID = "1582603481397723216"
export const STATE_COOKIE = "cc_verify_state"
export const STATE_MAX_AGE_MS = 10 * 60 * 1000

function base64Url(bytes) {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "")
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

function hmacKey(secret) {
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"])
}

function decodeSignature(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4)
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

export async function signState(secret) {
  const payload = `${Date.now()}.${crypto.randomUUID()}`
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(payload))
  return `${payload}.${base64Url(new Uint8Array(signature))}`
}

export async function verifyState(secret, token, maxAgeMs = STATE_MAX_AGE_MS) {
  if (!token || !secret) return false
  const parts = token.split(".")
  if (parts.length !== 3) return false
  const [issuedAtRaw, nonce, signature] = parts
  const issuedAt = Number(issuedAtRaw)
  const now = Date.now()
  if (!Number.isFinite(issuedAt) || !nonce || !signature) return false
  if (issuedAt > now + 60_000 || now - issuedAt > maxAgeMs) return false
  try {
    return await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      decodeSignature(signature),
      encoder.encode(`${issuedAtRaw}.${nonce}`),
    )
  } catch {
    return false
  }
}

export function stateCookie(value) {
  return `${STATE_COOKIE}=${value}; Path=/verify; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.floor(STATE_MAX_AGE_MS / 1000)}`
}

export function clearStateCookie() {
  return `${STATE_COOKIE}=; Path=/verify; HttpOnly; Secure; SameSite=Lax; Max-Age=0`
}

export function parseCookies(header) {
  const cookies = new Map()
  if (!header) return cookies
  for (const part of header.split(";")) {
    const index = part.indexOf("=")
    if (index === -1) continue
    cookies.set(part.slice(0, index).trim(), part.slice(index + 1).trim())
  }
  return cookies
}

export function page({ title, heading, message, action, secondary, status = 200, headers = {}, accent = "#4fe7d3" }) {
  const button = (item, alt) =>
    item
      ? `<a class="btn${alt ? " btn-alt" : ""}" href="${escapeHtml(item.href)}"${item.external ? ' target="_blank" rel="noopener noreferrer"' : ""}>${escapeHtml(item.label)}</a>`
      : ""
  const actionsHtml =
    action || secondary
      ? `<div class="actions">${button(action, false)}${button(secondary, true)}</div>`
      : ""
  const body = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} · CraftCode</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07151a;color:#edf7f4;font-family:system-ui,sans-serif;padding:24px;box-sizing:border-box}
.card{width:100%;max-width:440px;padding:32px;border:1px solid rgba(195,238,231,.2);border-radius:22px;background:rgba(17,41,47,.72);text-align:center}
h1{margin:0 0 12px;font-size:26px;color:${accent}}p{margin:0;color:#94aaa9;font-size:14px;line-height:1.6}
.actions{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:20px}
a.btn{display:inline-block;padding:14px 22px;border-radius:12px;background:${accent};color:#062620;text-decoration:none;font-weight:700}
a.btn-alt{background:transparent;color:${accent};border:1px solid ${accent}66}
a.link{display:inline-block;margin:16px 8px 0;color:#94aaa9;font-size:13px}</style></head><body><div class="card">
<h1>${escapeHtml(heading)}</h1><p>${escapeHtml(message)}</p>${actionsHtml}
<div><a class="link" href="/">Ir a CraftCode</a><a class="link" href="/verify/start">Volver a intentar</a></div>
</div></body></html>`
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      ...headers,
    },
  })
}
