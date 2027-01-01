import type { SessionMessageInfo } from "@opencode/client/promise"
import { createResource, For, Show } from "solid-js"
import { useData } from "../context"
import "./notice-media.css"

type NoticeMediaItem = { readonly kind: "image" | "video"; readonly path: string }

/** The files a finished generate_image or generate_video call saved, read from its completion notice. */
export function noticeMediaItems(message: SessionMessageInfo | undefined): NoticeMediaItem[] {
  if (message?.type !== "synthetic" || message.metadata?.state !== "completed") return []

  const source = message.metadata?.source

  if (source !== "generate_image" && source !== "generate_video") return []

  if (source === "generate_image") {

    const match = /Saved image:\s*(.+?)\s*\(/.exec(message.text)

    return match?.[1] ? [{ kind: "image", path: match[1].trim() }] : []
  }

  const match = /Saved (?:video|\d+ videos):\s*(.+?)(?:\.\s|\.$|\n|$)/.exec(message.text)

  if (!match?.[1]) return []

  return match[1]
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => ({ kind: "video" as const, path: value }))
}

/** Shows generated images and videos right in the chat instead of only naming the saved file. */
export function NoticeMedia(props: { message: SessionMessageInfo | undefined }) {
  const data = useData()
  const items = () => noticeMediaItems(props.message)

  return (
    <Show when={items().length > 0 && data.readLocalMedia}>
      <div data-component="notice-media">
        <For each={items()}>
          {(item) => {
            const [url] = createResource(
              () => item.path,
              (value) => data.readLocalMedia?.(value).catch(() => undefined),
            )

            return (
              <Show when={url.state === "ready" ? url() : undefined}>
                {(src) => (
                  <Show
                    when={item.kind === "image"}
                    fallback={
                      <video data-slot="notice-media-video" src={src()} controls muted playsinline preload="metadata" />
                    }
                  >
                    <img data-slot="notice-media-image" src={src()} alt={item.path} />
                  </Show>
                )}
              </Show>
            )
          }}
        </For>
      </div>
    </Show>
  )
}
