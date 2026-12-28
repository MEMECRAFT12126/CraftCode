// Optional Cloudflare Turnstile captcha. The widget only loads when the account API has a site key configured.
// Returns a reset function; the caller stores the token from onToken and sends it as turnstileToken.

const SCRIPT_URL = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"

let scriptPromise = null

function loadScript() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script")
    script.src = SCRIPT_URL
    script.async = true
    script.defer = true
    script.addEventListener("load", () => resolve(window.turnstile))
    script.addEventListener("error", () => {
      scriptPromise = null
      reject(new Error("No se pudo cargar el captcha."))
    })
    document.head.append(script)
  })
  return scriptPromise
}

export function initTurnstile(box, siteKey, onToken) {
  if (!box || !siteKey) return () => {}
  box.hidden = false
  let widgetId = null
  let disposed = false

  loadScript()
    .then((turnstile) => {
      if (disposed || !turnstile || widgetId !== null) return
      widgetId = turnstile.render(box, {
        sitekey: siteKey,
        theme: "dark",
        callback: (token) => onToken(token),
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken(""),
      })
    })
    .catch(() => {
      // If the script cannot load, the server still enforces its rate limits.
    })

  return () => {
    disposed = true
    onToken("")
    if (window.turnstile && widgetId !== null) {
      try {
        window.turnstile.reset(widgetId)
      } catch {
        // The widget may already be gone after navigation.
      }
    }
  }
}
