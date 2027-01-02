import { For, Show, createSignal, onCleanup, onMount } from "solid-js"
import "./welcome-2027.css"

const VISIBLE_MS = 4800

const STARS = [
  { top: "12%", left: "16%", delay: "0s" },
  { top: "22%", left: "78%", delay: "0.4s" },
  { top: "34%", left: "8%", delay: "0.9s" },
  { top: "18%", left: "54%", delay: "1.3s" },
  { top: "70%", left: "18%", delay: "0.6s" },
  { top: "78%", left: "82%", delay: "1.1s" },
  { top: "62%", left: "90%", delay: "0.2s" },
  { top: "84%", left: "44%", delay: "1.6s" },
  { top: "10%", left: "34%", delay: "1.8s" },
  { top: "48%", left: "94%", delay: "0.7s" },
  { top: "42%", left: "4%", delay: "1.4s" },
  { top: "88%", left: "68%", delay: "0.5s" },
]

/** Animación de bienvenida que se muestra al entrar en CraftCode: "Bienvenido al año 2027". */
export function Welcome2027() {
  const [visible, setVisible] = createSignal(true)
  const [leaving, setLeaving] = createSignal(false)
  let leaveTimer: ReturnType<typeof setTimeout> | undefined
  let hideTimer: ReturnType<typeof setTimeout> | undefined

  const dismiss = () => {
    if (leaving()) return
    setLeaving(true)
    leaveTimer = setTimeout(() => setVisible(false), 620)
  }

  onMount(() => {
    hideTimer = setTimeout(dismiss, VISIBLE_MS)
  })

  onCleanup(() => {
    if (hideTimer) clearTimeout(hideTimer)

    if (leaveTimer) clearTimeout(leaveTimer)
  })

  return (
    <Show when={visible()}>
      <div
        class={`welcome2027${leaving() ? " welcome2027-leave" : ""}`}
        role="status"
        aria-label="Bienvenido al año 2027"
        onClick={dismiss}
      >
        <div class="welcome2027-glow" aria-hidden="true" />
        <For each={STARS}>
          {(star) => (
            <span
              class="welcome2027-star"
              aria-hidden="true"
              style={{ top: star.top, left: star.left, "animation-delay": star.delay }}
            />
          )}
        </For>
        <span class="welcome2027-kicker">CraftCode · Feliz año nuevo</span>
        <span class="welcome2027-year">2027</span>
        <span class="welcome2027-title">Bienvenido al año 2027</span>
        <span class="welcome2027-sub">Nuevo año, nuevas ideas. Vamos a construir cosas grandes.</span>
        <span class="welcome2027-brand">CraftCode</span>
      </div>
    </Show>
  )
}
