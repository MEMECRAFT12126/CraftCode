import { Show } from "solid-js"
import { useDialog } from "@opencode/ui/context/dialog"
import { useLanguage } from "@/runtime/i18n/language"
import { useWorkspaceLocation } from "@/workspaces/location"
import type { ModelSelection } from "@/providers/models/selection"
import { account } from "./service"
import { formatQuotaTime, isIncludedModelRef, type QuotaModelRef } from "./quota"

/**
 * Línea bajo el compositor: saldo diario cuando el modelo elegido es de los incluidos y aviso con botón para
 * conectar el proveedor propio cuando se agota. Con un proveedor propio o un plan ilimitado no hay límite.
 */
export function IncludedQuotaNotice(props: {
  readonly model: () => QuotaModelRef | undefined
  readonly selection?: () => ModelSelection | undefined
}) {
  const language = useLanguage()
  const dialog = useDialog()
  const location = useWorkspaceLocation()

  const usage = () => account.state.usage
  const included = () => account.state.status === "signedIn" && isIncludedModelRef(props.model())

  const connect = () => {
    void import("@/providers/connect/dialog").then((x) => {
      const controller = x.useProviderConnectController()
      void dialog.show(() => (
        <x.DialogConnectProvider controller={controller} directory={location().directory} selection={props.selection?.()} />
      ))
    })
  }

  const Exhausted = () => (
    <>
      <span class="font-[530] text-v2-state-fg-danger">{language.t("quota.included.exhausted")}</span>
      <button
        type="button"
        class="cursor-pointer border-0 bg-transparent p-0 font-[530] text-v2-text-text-base underline"
        onClick={connect}
      >
        {language.t("quota.included.connect")}
      </button>
    </>
  )

  return (
    <Show when={included()}>
      <div
        data-component="included-quota-notice"
        role="status"
        class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 pb-1 text-[12px] leading-[1.4] text-v2-text-text-faint [font-family:var(--v2-font-family-sans)] [font-variant-numeric:tabular-nums]"
      >
        <Show
          when={usage()}
          fallback={<span>{language.t("quota.included.limit", { time: formatQuotaTime(18000) })}</span>}
        >
          {(current) => (
            <Show
              when={!current().unlimited}
              fallback={
                <span>{language.t("quota.included.unlimited", { plan: current().plan?.name ?? "Pro" })}</span>
              }
            >
              <Show
                when={(current().remainingSeconds ?? 0) > 0}
                fallback={<Exhausted />}
              >
                <span>{language.t("quota.included.left", { time: formatQuotaTime(current().remainingSeconds ?? 0) })}</span>
                <span class="opacity-70">· {language.t("quota.included.ownProvider")}</span>
              </Show>
            </Show>
          )}
        </Show>
      </div>
    </Show>
  )
}
