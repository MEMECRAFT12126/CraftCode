import { onCleanup, onMount } from "solid-js"
import { account } from "./service"

export function StreakCheckIn() {
  onMount(() => {
    const check = () => void account.checkIn()

    check()

    const onFocus = () => check()

    const onVisibility = () => {
      if (!document.hidden) check()
    }

    window.addEventListener("focus", onFocus)
    document.addEventListener("visibilitychange", onVisibility)
    const timer = setInterval(check, 6 * 60 * 60 * 1000)

    onCleanup(() => {
      window.removeEventListener("focus", onFocus)
      document.removeEventListener("visibilitychange", onVisibility)
      clearInterval(timer)
    })
  })

  return null
}