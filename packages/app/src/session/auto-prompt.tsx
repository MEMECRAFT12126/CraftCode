import { createMemo, createSignal, Show, onCleanup } from "solid-js"
import { Popover } from "@kobalte/core/popover"
import { createOverlayFocus } from "@opencode/ui/context/overlay-focus"
import { Icon } from "@opencode/ui/icon"
import { Textarea } from "@opencode/ui/textarea"
import { TextInput } from "@opencode/ui/text-input"
import { SessionMessage } from "@opencode/schema/session-message"
import { useLanguage } from "@/runtime/i18n/language"
import { useSettings } from "@/settings/model"
import { showToast } from "@/shell/notifications/toast"
import { useComposerState } from "@/composer/persistence"
import { useData } from "@/runtime/server/current"
import {
  DISABLED_AUTOPROMPT,
  transitionAutoPrompt,
  type AutoPromptEffect,
  type AutoPromptEvent,
} from "@/composer/autoprompt-machine"
import type { SessionModel } from "./model"

const DONE = /\[AUTOPROMPT_DONE\]/i

const MAX_ITERATIONS = 25

function completedWithMarker(session: SessionModel) {
  const messages = session.history.messages()
  const latest = messages.findLast((message) => message.type === "assistant" && message.time.completed)

  if (latest?.type !== "assistant") return false

  return latest.content.some((part) => part.type === "text" && "text" in part && DONE.test(part.text))
}

export function AutoPrompt(props: {
  session?: SessionModel
  /** Whether the session currently waits on a permission, form or other user response. */
  blocked?: () => boolean
  compact?: boolean
}) {
  const language = useLanguage()
  const settings = useSettings()
  const data = useData()
  const composer = useComposerState().capture()
  const overlayFocus = createOverlayFocus()
  const [open, setOpen] = createSignal(false)
  let trigger: HTMLButtonElement | undefined

  const current = () => composer.store[0]().autoprompt ?? DISABLED_AUTOPROMPT
  const sessionID = () => props.session?.identity.sessionID()
  const enabled = () => current().enabled
  const remaining = createMemo(() => (enabled() ? current().remaining : 0))
  const limit = () => Math.min(MAX_ITERATIONS, Math.max(1, settings.general.autoPromptMaxIterations()))
  const missingPrompt = () => enabled() && current().prompt.trim().length === 0

  const notify = (effect: Extract<AutoPromptEffect, { type: "notify" }>) => {
    if (effect.kind === "completed")
      return showToast({ variant: "success", icon: "circle-check", title: language.t("session.autoPrompt.completed") })

    if (effect.kind === "limit")
      return showToast({ title: language.t("session.autoPrompt.limitReached", { count: String(limit()) }) })
    showToast({ variant: "error", title: language.t("session.autoPrompt.failed") })
  }

  const send = (effect: Extract<AutoPromptEffect, { type: "send" }>) => {
    const id = sessionID()

    if (!id) return

    const instruction = `\n\n${language.t("session.autoPrompt.instruction")}`

    void data.session
      .prompt({
        sessionID: id,
        // The same completed turn produces the same message in every window, making continuation idempotent.
        id: SessionMessage.ID.make(`msg_autoprompt_${id}_${effect.eventID}`),
        delivery: "steer",
        text: effect.prompt + instruction,
      })
      .catch(() => dispatch({ type: "send.failed", eventID: effect.eventID }))
  }

  const dispatch = (event: AutoPromptEvent) => {
    const result = transitionAutoPrompt(current(), event)
    composer.store[1]("autoprompt", result.state)
    result.effects.forEach((effect) => {
      if (effect.type === "send") return send(effect)
      notify(effect)
    })
  }

  onCleanup(
    data.on("session.execution.succeeded", (event) => {
      const id = sessionID()

      if (!id || event.data.sessionID !== id || !props.session) return

      const queued = data.session.pending
        .list(id)
        .some((item) => item.type === "user" && item.delivery === "queue")

      const allowed = data.session.status(id) !== "running" && !queued && !props.blocked?.() && current().prompt.trim().length > 0

      dispatch({
        type: "turn.succeeded",
        eventID: event.id,
        allowed,
        done: completedWithMarker(props.session),
      })
    }),
  )
  onCleanup(
    data.on("session.execution.failed", (event) => {
      if (event.data.sessionID === sessionID()) dispatch({ type: "turn.failed" })
    }),
  )
  onCleanup(
    data.on("session.execution.interrupted", (event) => {
      if (event.data.sessionID === sessionID()) dispatch({ type: "turn.interrupted", reason: event.data.reason })
    }),
  )

  const start = () => {
    if (!current().prompt.trim()) {
      setOpen(true)

      return
    }

    dispatch({ type: "arm", max: limit() })
  }

  const status = () => {
    if (!enabled()) return undefined

    if (missingPrompt()) return language.t("session.autoPrompt.promptLabel")

    return language.t("session.autoPrompt.remaining", { count: String(remaining()) })
  }

  return (
    <div class={props.compact ? "flex justify-end" : "flex min-w-0 shrink"}>
      <Popover
        open={open()}
        onOpenChange={(next) => {
          overlayFocus.openChanged(next)
          setOpen(next)
        }}
        placement="top-end"
        gutter={8}
      >
        <Popover.Trigger
          ref={trigger}
          as="button"
          type="button"
          data-composer-pill
          classList={{ "text-v2-icon-icon-base": enabled() }}
          aria-pressed={enabled()}
          aria-label={language.t("session.autoPrompt.label")}
        >
          <span data-composer-pill-icon class="flex size-4 shrink-0 items-center justify-center">
            <Icon name="repeat" class="size-4 shrink-0" />
          </span>
          <span dir="auto" class="max-w-36 truncate">{language.t("session.autoPrompt.label")}</span>
          <Show when={status()}>{(value) => <span class="tabular-nums text-v2-text-text-faint">{value()}</span>}</Show>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            data-slot="auto-prompt-panel"
            data-composer-pill-panel
            class="flex w-[min(92vw,24rem)] flex-col gap-3 p-3"
            onCloseAutoFocus={(event) => overlayFocus.restore(event, trigger)}
          >
            <div class="flex items-start justify-between gap-3">
              <div class="min-w-0">
                <div class="text-[13px] font-[530] leading-5 text-v2-text-text-base">{language.t("session.autoPrompt.label")}</div>
                <p class="mt-0.5 text-[12px] leading-4 text-v2-text-text-muted">{language.t("session.autoPrompt.description")}</p>
              </div>
              <button
                type="button"
                class="shrink-0 rounded-[4px] px-2 py-1 text-[12px] font-[530] text-v2-text-text-base hover:bg-v2-overlay-simple-overlay-hover"
                onClick={() => (enabled() ? dispatch({ type: "stop" }) : start())}
              >
                {enabled() ? language.t("session.autoPrompt.stop") : language.t("session.autoPrompt.run")}
              </button>
            </div>
            <label class="flex flex-col gap-1.5 text-[12px] font-[530] leading-4 text-v2-text-text-base">
              {language.t("session.autoPrompt.promptLabel")}
              <Textarea
                rows={4}
                value={current().prompt}
                placeholder={language.t("session.autoPrompt.promptPlaceholder")}
                aria-invalid={missingPrompt() ? true : undefined}
                onInput={(event) => dispatch({ type: "prompt", text: event.currentTarget.value })}
              />
            </label>
            <label class="grid grid-cols-[1fr_5rem] items-center gap-3 text-[12px] font-[530] leading-4 text-v2-text-text-base">
              <span>{language.t("session.autoPrompt.limit")}</span>
              <TextInput
                type="number"
                min={1}
                max={MAX_ITERATIONS}
                value={String(limit())}
                numeric
                onInput={(event) => settings.general.setAutoPromptMaxIterations(Number(event.currentTarget.value))}
              />
            </label>
            <Show when={enabled()}>
              <div aria-live="polite" class="border-t border-v2-border-border-muted pt-2 text-[12px] leading-5 text-v2-text-text-muted">
                {status()}
              </div>
            </Show>
          </Popover.Content>
        </Popover.Portal>
      </Popover>
    </div>
  )
}
