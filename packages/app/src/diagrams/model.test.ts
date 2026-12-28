import { beforeEach, expect, test } from "bun:test"
import { createDiagramsController, extractMermaidCode, selectDiagramModels } from "./model"

beforeEach(() => {
  localStorage.clear()
})

test("extrae el código mermaid de bloques o de texto plano", () => {
  expect(extractMermaidCode("```mermaid\nflowchart LR\n  A --> B\n```")).toBe("flowchart LR\n  A --> B")
  expect(extractMermaidCode("Aquí está:\n```\ngraph TD\n  A --> B\n```\nListo.")).toBe("graph TD\n  A --> B")
  expect(extractMermaidCode("sequenceDiagram\n  A->>B: Hola")).toBe("sequenceDiagram\n  A->>B: Hola")
})

test("elige modelos gratis y prioriza Nvidia para generar diagramas", () => {
  const picked = selectDiagramModels([
    { providerID: "openai", modelID: "gpt-5", enabled: true, status: "active", cost: [{ input: 5, output: 15 }] },
    { providerID: "openrouter", modelID: "free/one", enabled: true, status: "active", cost: [{ input: 0, output: 0 }] },
    { providerID: "nvidia", modelID: "qwen/free", enabled: true, status: "active", cost: [{ input: 0, output: 0 }] },
    { providerID: "opencode", modelID: "off", enabled: false, status: "active", cost: [{ input: 0, output: 0 }] },
  ])

  expect(picked.map((model) => model.modelID)).toEqual(["qwen/free", "free/one"])
})

test("crea, renombra, actualiza, guarda, selecciona y borra diagramas", () => {
  const first = createDiagramsController()
  expect(first.diagrams()).toHaveLength(1)

  const created = first.create("Arquitectura")
  expect(created.name).toBe("Arquitectura")
  expect(first.selectedId()).toBe(created.id)

  const original = created.code
  first.updateCode(created.id, "flowchart TD\n  A --> B")
  expect(first.selected()?.code).toBe("flowchart TD\n  A --> B")

  first.rename(created.id, "Arquitectura nueva")
  expect(first.selected()?.name).toBe("Arquitectura nueva")

  const second = createDiagramsController()
  const stored = second.diagrams().find((diagram) => diagram.id === created.id)
  expect(stored?.name).toBe("Arquitectura nueva")
  expect(stored?.code).toBe("flowchart TD\n  A --> B")
  expect(stored?.code).not.toBe(original)

  const copy = second.create("Copia", stored?.code)
  expect(copy.code).toBe("flowchart TD\n  A --> B")

  second.select(created.id)
  expect(second.selected()?.id).toBe(created.id)

  second.remove(created.id)
  expect(second.diagrams().some((diagram) => diagram.id === created.id)).toBe(false)
  expect(second.selected()).toBeDefined()
})
