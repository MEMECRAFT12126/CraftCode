import { Logo } from "@opencode/ui/logo"
import "./brand.css"

export function NewSessionBrand() {
  return (
    <div data-component="new-session-brand" class="pointer-events-none relative mx-auto w-full max-w-[720px]">
      <div aria-hidden="true" class="new-session-brand-aura" />
      <div data-slot="wordmark-box" class="relative mx-auto aspect-[300/42] w-4/5">
        <Logo class="new-session-brand-logo block size-full" />
      </div>
    </div>
  )
}
