import { Button } from "@opencode/ui/button"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { TextInput } from "@opencode/ui/text-input"
import { Tooltip } from "@opencode/ui/tooltip"
import { Markdown } from "@opencode/session-ui/markdown"
import { ServerProvider } from "@/runtime/server/current"
import { useServerSDK } from "@/runtime/server/client"
import { useServers } from "@/runtime/server/registry"
import { createMemo, createSignal, For, Show } from "solid-js"
import { buildDiagramPrompt, createDiagramsController, DIAGRAM_TEMPLATES, extractMermaidCode, selectDiagramModels } from "./model"
import "./diagrams.css"

type GenerateDiagram = (request: string) => Promise<{ text: string }>

export function DiagramsScreen() {
  const controller = createDiagramsController()
  const servers = useServers()
  const server = createMemo(() => servers.list.find(servers.current) ?? servers.visible[0] ?? servers.list[0])

  return (
    <Show when={server()} keyed fallback={<DiagramsView controller={controller} />}>
      {(conn) => (
        <ServerProvider conn={conn}>
          <DiagramsWithServer controller={controller} />
        </ServerProvider>
      )}
    </Show>
  )
}

function DiagramsWithServer(props: { controller: ReturnType<typeof createDiagramsController> }) {
  const sdk = useServerSDK()

  const generate: GenerateDiagram = async (request) => {
    const prompt = buildDiagramPrompt(request)

    try {
      return await sdk.api.experimental.generate.text({ prompt })
    } catch (cause) {
      if (!/no (supported )?model/i.test(cause instanceof Error ? cause.message : String(cause))) throw cause

      const models = selectDiagramModels((await sdk.api.model.list()).data ?? [])
      let lastError = cause

      for (const model of models) {
        try {
          return await sdk.api.experimental.generate.text({
            prompt,
            model: { providerID: model.providerID, id: model.modelID },
          })
        } catch (error) {
          lastError = error
        }
      }

      throw lastError
    }
  }

  return <DiagramsView controller={props.controller} generate={generate} />
}

function DiagramsView(props: {
  controller: ReturnType<typeof createDiagramsController>
  generate?: GenerateDiagram
}) {
  const controller = props.controller
  const selected = controller.selected
  const [prompt, setPrompt] = createSignal("")
  const [generating, setGenerating] = createSignal(false)
  const [error, setError] = createSignal<string>()

  const generate = async () => {
    const request = prompt().trim()
    const diagram = selected()

    if (!request || !diagram || !props.generate || generating()) return

    setGenerating(true)
    setError(undefined)

    try {
      const result = await props.generate(request)
      const code = extractMermaidCode(result.text)

      if (!code) throw new Error("La IA no devolvió un diagrama.")
      controller.updateCode(diagram.id, code)
      setPrompt("")
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div
      data-slot="diagrams-panel"
      class="diagrams-screen mx-[var(--shell-inline-inset,8px)] mb-[var(--shell-bottom-inset,8px)] mt-[var(--shell-top-inset,8px)] flex min-h-0 flex-1 self-stretch overflow-hidden rounded-[20px] border border-v2-border-border-muted bg-v2-background-bg-base shadow-[var(--v2-elevation-raised)]"
    >
      <aside class="diagrams-sidebar flex min-h-0 w-[260px] shrink-0 flex-col border-r border-v2-border-border-base">
        <div class="flex h-12 shrink-0 items-center justify-between px-3">
          <h1 class="truncate text-[13px] leading-4 font-[530] tracking-[-0.04px] text-v2-text-text-base">
            Diagrams
          </h1>
          <Tooltip placement="bottom" value="New diagram">
            <IconButton
              variant="ghost-muted"
              size="large"
              class="titlebar-icon [&_[data-slot=icon-svg]]:text-v2-icon-icon-muted"
              icon={<Icon name="plus" />}
              onClick={() => controller.create()}
              aria-label="New diagram"
            />
          </Tooltip>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          <Show
            when={controller.diagrams().length > 0}
            fallback={
              <div class="px-2 py-6 text-center text-[13px] leading-5 text-v2-text-text-faint">
                No diagrams yet
              </div>
            }
          >
            <div class="flex flex-col gap-1">
              <For each={controller.diagrams()}>
                {(diagram) => (
                  <button
                    type="button"
                    aria-pressed={controller.selectedId() === diagram.id}
                    data-state={controller.selectedId() === diagram.id ? "active" : undefined}
                    onClick={() => controller.select(diagram.id)}
                    class="group flex w-full shrink-0 items-start gap-2 rounded-[6px] px-2 py-1.5 text-start text-v2-text-text-muted transition-colors hover:bg-v2-background-bg-layer-01 hover:text-v2-text-text-base focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-v2-border-border-focus data-[state=active]:bg-v2-background-bg-layer-03 data-[state=active]:text-v2-text-text-base"
                  >
                    <Icon name="outline-maximize" class="mt-0.5 shrink-0 text-v2-icon-icon-muted" />
                    <span class="min-w-0 flex-1 truncate text-[13px] leading-4 font-[440] tracking-[-0.04px]">
                      {diagram.name}
                    </span>
                    <IconButton
                      variant="ghost-muted"
                      size="small"
                      icon={<Icon name="close" />}
                      aria-label="Delete"
                      onClick={(event) => {
                        event.stopPropagation()
                        controller.remove(diagram.id)
                      }}
                    />
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
      </aside>

      <div class="diagrams-content flex min-h-0 flex-1 flex-col">
        <Show when={selected()}>
          {(diagram) => (
            <>
              <div class="flex h-12 shrink-0 items-center gap-2 border-b border-v2-border-border-base px-3">
                <TextInput
                  type="text"
                  value={diagram().name}
                  onInput={(event) => controller.rename(diagram().id, event.currentTarget.value)}
                  class="max-w-[320px]"
                  aria-label="Diagram name"
                />
                <div class="ml-auto flex items-center gap-2">
                  <Button
                    variant="neutral"
                    size="small"
                    onClick={() => controller.create(diagram().name + " copy", diagram().code)}
                  >
                    <Icon name="plus" size="small" />
                    Duplicate
                  </Button>
                </div>
              </div>

              <div class="flex shrink-0 items-center gap-2 border-b border-v2-border-border-base px-3 py-2">
                <input
                  type="text"
                  value={prompt()}
                  onInput={(event) => setPrompt(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Enter") return
                    event.preventDefault()
                    void generate()
                  }}
                  placeholder="Describe el diagrama y pide a la IA que lo cree…"
                  aria-label="AI diagram prompt"
                  class="min-w-0 flex-1 rounded-[8px] border border-v2-border-border-base bg-v2-background-bg-layer-01 px-2.5 py-1.5 text-[13px] leading-5 text-v2-text-text-base outline-none placeholder:text-v2-text-text-faint focus:border-v2-border-border-focus"
                />
                <Button
                  variant="neutral"
                  size="small"
                  disabled={generating() || !prompt().trim() || !props.generate}
                  onClick={() => void generate()}
                >
                  <Icon name="comment" size="small" />
                  {generating() ? "Generando…" : "Generar con IA"}
                </Button>
              </div>

              <div class="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-v2-border-border-base px-3 py-2">
                <span class="mr-1 text-[11px] font-[600] uppercase tracking-[0.08em] text-v2-text-text-faint">
                  Plantillas
                </span>
                <For each={DIAGRAM_TEMPLATES}>
                  {(template) => (
                    <button
                      type="button"
                      onClick={() => controller.create(template.name, template.code)}
                      class="rounded-full border border-v2-border-border-base bg-v2-background-bg-layer-01 px-2.5 py-1 text-[11.5px] leading-4 text-v2-text-text-muted transition-colors hover:border-v2-border-border-focus hover:text-v2-text-text-base"
                    >
                      {template.name}
                    </button>
                  )}
                </For>
              </div>

              <Show when={error()}>
                <div
                  role="alert"
                  class="shrink-0 border-b border-v2-border-border-base px-3 py-2 text-[12px] text-v2-text-text-danger"
                >
                  {error()}
                </div>
              </Show>

              <div class="diagrams-split flex min-h-0 flex-1">
                <div class="diagrams-editor flex min-h-0 flex-1 flex-col border-r border-v2-border-border-base">
                  <div class="flex h-8 shrink-0 items-center justify-between px-3 text-[11px] font-[600] uppercase tracking-[0.08em] text-v2-text-text-faint">
                    <span>Mermaid</span>
                  </div>
                  <textarea
                    class="diagrams-textarea min-h-0 flex-1 resize-none bg-transparent p-3 font-mono text-[13px] leading-5 text-v2-text-text-base outline-none"
                    value={diagram().code}
                    onInput={(event) => controller.updateCode(diagram().id, event.currentTarget.value)}
                    spellcheck={false}
                    aria-label="Mermaid code"
                  />
                </div>
                <div class="diagrams-preview flex min-h-0 flex-1 flex-col bg-v2-background-bg-layer-01">
                  <div class="flex h-8 shrink-0 items-center px-3 text-[11px] font-[600] uppercase tracking-[0.08em] text-v2-text-text-faint">
                    <span>Vista previa</span>
                  </div>
                  <div class="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
                    <Markdown text={"```mermaid\n" + diagram().code + "\n```"} />
                  </div>
                </div>
              </div>
            </>
          )}
        </Show>
      </div>
    </div>
  )
}
