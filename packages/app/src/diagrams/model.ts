import { Predicate } from "effect"
import { createSignal } from "solid-js"

export type Diagram = {
  id: string
  name: string
  code: string
  createdAt: number
  updatedAt: number
}

const STORAGE_KEY = "craftcode.diagrams"

const STARTER_CODE = ["flowchart LR", "  Idea[Idea] --> Agent[CraftCode AI]", "  Agent --> Code[Code]", "  Agent --> Diagram[Diagrams]", "  Code --> Ship[Ship]"].join("\n")

function isDiagram(item: unknown): item is Diagram {
  if (!Predicate.isObject(item)) return false

  if (!Predicate.hasProperty(item, "id") || !Predicate.isString(item.id)) return false

  if (!Predicate.hasProperty(item, "name") || !Predicate.isString(item.name)) return false

  if (!Predicate.hasProperty(item, "code") || !Predicate.isString(item.code)) return false

  if (!Predicate.hasProperty(item, "createdAt") || !Predicate.isNumber(item.createdAt)) return false

  if (!Predicate.hasProperty(item, "updatedAt") || !Predicate.isNumber(item.updatedAt)) return false

  return true
}

function load(): Diagram[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)

    if (!raw) return []

    const value: unknown = JSON.parse(raw)

    if (!Array.isArray(value)) return []

    return value.filter(isDiagram)
  } catch {
    return []
  }
}

function save(list: Diagram[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // ignore storage errors
  }
}

function newId() {
  return "diag_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
}

export function buildDiagramPrompt(request: string) {
  return [
    "Genera un diagrama Mermaid válido para esta petición: " + request.trim(),
    "Elige el tipo adecuado (flowchart, sequenceDiagram, stateDiagram-v2, classDiagram, erDiagram, gantt).",
    "Usa etiquetas claras y cortas. Responde solo con el código Mermaid, sin explicaciones ni bloque de código.",
  ].join("\n")
}

export const DIAGRAM_TEMPLATES = [
  {
    name: "Login OAuth",
    code: [
      "sequenceDiagram",
      "  actor U as Usuario",
      "  participant App as CraftCode",
      "  participant Auth as Proveedor OAuth",
      "  U->>App: Pulsa Iniciar sesión",
      "  App->>Auth: Redirige con state",
      "  Auth-->>App: Código de autorización",
      "  App->>Auth: Canjea el código por token",
      "  Auth-->>App: Token de acceso",
      "  App-->>U: Sesión iniciada",
    ].join("\n"),
  },
  {
    name: "API REST",
    code: [
      "flowchart LR",
      "  Client[Cliente] --> API[API REST]",
      "  API --> Auth[Autenticación]",
      "  API --> Service[Servicio de tareas]",
      "  Service --> DB[(Base de datos)]",
      "  API --> Response[Respuesta JSON]",
    ].join("\n"),
  },
  {
    name: "Base de datos",
    code: [
      "erDiagram",
      "  USER ||--o{ PROJECT : owns",
      "  PROJECT ||--o{ SESSION : contains",
      "  SESSION ||--o{ MESSAGE : stores",
      "  USER { string id string name string email }",
      "  PROJECT { string id string name string ownerId }",
    ].join("\n"),
  },
  {
    name: "Entrega CI/CD",
    code: [
      "flowchart TD",
      "  Push[Push a main] --> Build[Compilar y probar]",
      "  Build -->|ok| Package[Empaquetar app]",
      "  Build -->|falla| Notify[Avisar al equipo]",
      "  Package --> Release[Publicar release]",
      "  Release --> Deploy[Desplegar web]",
    ].join("\n"),
  },
]

export type DiagramModelCandidate = {
  providerID: string
  modelID: string
  enabled?: boolean
  status?: string
  cost?: readonly { input?: number; output?: number }[]
}

const DIAGRAM_PROVIDER_PRIORITY = ["nvidia", "xkiro", "opencode", "freemodel", "openrouter"]

const DIAGRAM_MODEL_LIMIT = 4

/** Picks a few free chat models as fallback when the server has no default model configured. */
export function selectDiagramModels<T extends DiagramModelCandidate>(models: readonly T[]): T[] {
  const free = models.filter((model) => {
    if (model.enabled === false) return false

    if (model.status && model.status !== "active") return false

    if (!model.cost || model.cost.length === 0) return true

    return model.cost.every((cost) => !cost.input && !cost.output)
  })

  const rank = (providerID: string) => {
    const index = DIAGRAM_PROVIDER_PRIORITY.indexOf(providerID)

    return index === -1 ? DIAGRAM_PROVIDER_PRIORITY.length : index
  }

  return [...free].sort((a, b) => rank(a.providerID) - rank(b.providerID)).slice(0, DIAGRAM_MODEL_LIMIT)
}

export function extractMermaidCode(text: string) {
  const fenced = /```(?:mermaid)?[ \t]*\r?\n([\s\S]*?)```/i.exec(text)

  if (fenced?.[1]?.trim()) return fenced[1].trim()

  return text
    .trim()
    .replace(/^```(?:mermaid)?[ \t]*/i, "")
    .replace(/```$/i, "")
    .trim()
}

export function createDiagramsController() {
  const [diagrams, setDiagrams] = createSignal<Diagram[]>(load())

  const [selectedId, setSelectedId] = createSignal<string | undefined>(diagrams()[0]?.id)

  const persist = (next: Diagram[]) => {
    setDiagrams(next)

    save(next)
  }

  const selected = () => diagrams().find((d) => d.id === selectedId())

  const create = (name?: string, code?: string) => {
    const now = Date.now()

    const diagram: Diagram = {
      id: newId(),
      name: name?.trim() || "Untitled diagram",
      code: code ?? STARTER_CODE,
      createdAt: now,
      updatedAt: now,
    }

    persist([diagram, ...diagrams()])

    setSelectedId(diagram.id)

    return diagram
  }

  const rename = (id: string, name: string) => {
    const trimmed = name.trim() || "Untitled diagram"

    persist(diagrams().map((d) => (d.id === id ? { ...d, name: trimmed, updatedAt: Date.now() } : d)))
  }

  const updateCode = (id: string, code: string) => {
    persist(diagrams().map((d) => (d.id === id ? { ...d, code, updatedAt: Date.now() } : d)))
  }

  const remove = (id: string) => {
    const next = diagrams().filter((d) => d.id !== id)

    persist(next)

    if (selectedId() === id) setSelectedId(next[0]?.id)
  }

  const select = (id: string) => setSelectedId(id)

  // ensure at least one diagram exists for new users
  if (diagrams().length === 0) {
    create("My first diagram")
  }

  return {
    diagrams,
    selectedId,
    selected,
    create,
    rename,
    updateCode,
    remove,
    select,
  }
}
