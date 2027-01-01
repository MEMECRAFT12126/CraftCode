import { createSignal, onCleanup, onMount, Show, type Component } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { usePlatform } from "@/runtime/platform/platform"
import "./x-banner.css"

const X_PROFILE_URL = "https://x.com/Memecraft12126"

const X_HANDLE = "@Memecraft12126"

const PROMO_INTERVAL_MS = 5 * 60 * 1000

// Anuncio de X: aparece al abrir la app y cada 5 minutos. Al cerrarlo queda oculto
// hasta el siguiente ciclo; el clic abre el perfil en el navegador del sistema.
export const XPromoBanner: Component = () => {
  const language = useLanguage()
  const platform = usePlatform()
  const [visible, setVisible] = createSignal(true)
  let timer: ReturnType<typeof setInterval> | undefined

  onMount(() => {
    timer = setInterval(() => setVisible(true), PROMO_INTERVAL_MS)
  })

  onCleanup(() => clearInterval(timer))

  const openProfile = (event: MouseEvent) => {
    event.preventDefault()
    platform.openExternal(X_PROFILE_URL)
  }

  return (
    <Show when={visible()}>
      <aside class="x-promo-banner" role="region" aria-label={language.t("promo.x.kicker")}>
        <a
          class="x-promo-banner-link"
          href={X_PROFILE_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={openProfile}
        >
          <span class="x-promo-banner-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor">
              <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
            </svg>
          </span>
          <span class="x-promo-banner-copy">
            <span class="x-promo-banner-kicker">{language.t("promo.x.kicker")}</span>
            <span class="x-promo-banner-handle">{X_HANDLE}</span>
            <span class="x-promo-banner-text">{language.t("promo.x.description")}</span>
          </span>
          <span class="x-promo-banner-cta">
            {language.t("promo.x.cta")}
            <span aria-hidden="true">↗</span>
          </span>
        </a>
        <button
          type="button"
          class="x-promo-banner-close"
          aria-label={language.t("promo.x.close")}
          title={language.t("promo.x.close")}
          onClick={() => setVisible(false)}
        >
          ×
        </button>
      </aside>
    </Show>
  )
}
