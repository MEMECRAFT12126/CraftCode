import { createMemo, createSignal, Show, type JSX } from "solid-js"
import type { UpdaterState } from "@opencode/plugin/gui/updater"

export type UpdatePromptLabels = {
  readonly title: string
  readonly version: string
  readonly ready: string
  readonly downloading: string
  readonly downloadRequired: string
  readonly installing: string
  readonly install: string
  readonly download: string
  readonly later: string
}

type PromptInfo = {
  readonly key: string
  readonly version: string
  readonly message: string
  readonly action: "install" | null
  readonly button: string
}

const cardStyle: JSX.CSSProperties = {
  width: "min(440px, 100%)",
  display: "grid",
  gap: "10px",
  padding: "26px",
  border: "1px solid rgba(255, 255, 255, 0.12)",
  "border-radius": "18px",
  background: "linear-gradient(160deg, #16212e, #0b1119)",
  color: "#f3f8fc",
  "box-shadow": "0 28px 80px rgba(0, 0, 0, 0.55)",
}

const overlayStyle: JSX.CSSProperties = {
  position: "fixed",
  inset: "0",
  "z-index": "2147483000",
  display: "flex",
  "align-items": "center",
  "justify-content": "center",
  padding: "20px",
  background: "rgba(3, 7, 12, 0.62)",
  "backdrop-filter": "blur(6px)",
}

const primaryStyle: JSX.CSSProperties = {
  padding: "10px 16px",
  border: "0",
  "border-radius": "11px",
  background: "linear-gradient(120deg, #ff9d5c, #ffd07a)",
  color: "#241006",
  "font-weight": "700",
  cursor: "pointer",
}

const secondaryStyle: JSX.CSSProperties = {
  padding: "10px 16px",
  border: "1px solid rgba(255, 255, 255, 0.2)",
  "border-radius": "11px",
  background: "rgba(255, 255, 255, 0.04)",
  color: "#f3f8fc",
  cursor: "pointer",
}

/**
 * Centered notice shown in every window while an update is downloading, ready to install or installing.
 * The user can hide it with "Later" until the next version arrives.
 */
export function UpdatePrompt(props: {
  readonly state: () => UpdaterState | undefined
  readonly labels: UpdatePromptLabels
  readonly onInstall: () => void
  readonly onDownload?: () => void
}) {
  const [dismissed, setDismissed] = createSignal<string | null>(null)

  const info = createMemo<PromptInfo | null>(() => {
    const state = props.state()

    if (!state) return null

    if (state.status === "downloading") {
      return { key: "downloading", version: state.version, message: props.labels.downloading, action: null, button: "" }
    }

    if (state.status === "ready") {
      return { key: `ready:${state.version}`, version: state.version, message: props.labels.ready, action: "install", button: props.labels.install }
    }

    if (state.status === "download-required") {
      return {
        key: `download:${state.version}`,
        version: state.version,
        message: props.labels.downloadRequired,
        action: "install",
        button: props.labels.download,
      }
    }

    if (state.status === "installing") {
      return { key: "installing", version: state.version, message: props.labels.installing, action: null, button: "" }
    }

    return null
  })

  const visible = createMemo(() => {
    const current = info()

    if (!current) return null

    if (dismissed() === current.key) return null

    return current
  })

  return (
    <Show when={visible()}>
      {(current) => (
        <div role="dialog" aria-modal="true" aria-label={props.labels.title} style={overlayStyle}>
          <div style={cardStyle}>
            <strong style={{ "font-size": "18px" }}>{props.labels.title}</strong>
            <span style={{ color: "#ffd07a", "font-weight": "700" }}>
              {props.labels.version} {current().version}
            </span>
            <p style={{ margin: "0", color: "#a5b5c3", "font-size": "14px", "line-height": "1.55" }}>{current().message}</p>
            <div style={{ display: "flex", "flex-wrap": "wrap", gap: "10px", "justify-content": "flex-end", "margin-top": "8px" }}>
              <Show when={current().action}>
                <button type="button" style={primaryStyle} onClick={() => props.onInstall()}>
                  {current().button}
                </button>
              </Show>
              <Show when={current().key === "downloading" && props.onDownload}>
                <button type="button" style={primaryStyle} onClick={() => props.onDownload?.()}>
                  {props.labels.download}
                </button>
              </Show>
              <button type="button" style={secondaryStyle} onClick={() => setDismissed(current().key)}>
                {props.labels.later}
              </button>
            </div>
          </div>
        </div>
      )}
    </Show>
  )
}
