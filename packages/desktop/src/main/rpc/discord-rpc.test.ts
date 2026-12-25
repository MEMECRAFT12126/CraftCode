import { afterEach, beforeEach, expect, test, setSystemTime } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  createDiscordPresence,
  detectProjectLanguage,
  type DiscordPresence,
  type DiscordPresenceOptions,
  type RpcClientLike,
} from "./discord-rpc"

const REAL_NOW = Date.now()

let clock = REAL_NOW

function advance(ms: number) {
  clock += ms
  setSystemTime(new Date(clock))
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5))

class FakeClient implements RpcClientLike {
  activities: SetActivity[] = []
  clearCalls = 0
  destroyCalls = 0
  connectCalls = 0
  shouldFailConnect = false
  private listeners: Record<string, Array<() => void>> = {}

  user = {
    setActivity: async (activity: SetActivity) => {
      this.activities.push(activity)
    },
    clearActivity: async () => {
      this.clearCalls += 1
    },
  }

  async connect() {
    this.connectCalls += 1

    if (this.shouldFailConnect) throw new Error("discord not running")
    this.emit("connected")
    this.emit("ready")
  }

  on(event: string, listener: () => void) {
    ;(this.listeners[event] ??= []).push(listener)

    return { unsubscribe: () => {} }
  }

  emit(event: string) {
    for (const listener of this.listeners[event] ?? []) listener()
  }

  async destroy() {
    this.destroyCalls += 1
  }
}

function create(fake: FakeClient, overrides: Partial<DiscordPresenceOptions> = {}): DiscordPresence {
  return createDiscordPresence({
    clientId: "test-client-id",
    appName: "CraftCode",
    buttonText: "Ver CraftCode",
    buttonUrl: "https://example.com/craftcode",
    root: "/proj",
    createClient: () => fake,
    ...overrides,
  })
}

function last(presence: FakeClient): SetActivity {
  const activity = presence.activities[presence.activities.length - 1]

  if (!activity) throw new Error("expected an activity")

  return activity
}

beforeEach(() => {
  clock = REAL_NOW
  setSystemTime(new Date(clock))
})

afterEach(() => {
  setSystemTime(new Date(REAL_NOW))
})

test("se desactiva sin client id sin romper la app", async () => {
  let created = 0

  const presence = createDiscordPresence({
    clientId: "",
    createClient: () => {
      created += 1

      return new FakeClient()
    },
  })

  await presence.connect()
  presence.setSession("feature/hex-integration")
  presence.setState({ type: "dictating" })
  presence.pushRecentFile("/proj/a.ts")
  await presence.disconnect()

  expect(created).toBe(0)
})

test("envía el nombre de sesión, estado inactivo y botón al conectar", async () => {
  const fake = new FakeClient()
  const presence = create(fake)
  presence.setSession("feature/hex-integration")
  await presence.connect()
  await flush()

  const activity = last(fake)
  expect(activity.details).toBe("feature/hex-integration")
  expect(activity.state).toContain("Inactivo")
  expect(activity.startTimestamp).toBeGreaterThan(0)
  expect(activity.instance).toBe(false)
  expect(activity.buttons).toHaveLength(2)
  expect(activity.buttons[0].label).toBe("Ver CraftCode")
  expect(activity.buttons[0].url).toBe("https://example.com/craftcode")
  expect(activity.buttons[1].label).toBe("Ver GitHub")
  expect(activity.buttons[1].url).toBe("https://github.com/MEMECRAFT12126/CraftCode")

  await presence.disconnect()
})

test("refleja los estados dinámicos y el archivo editado", async () => {
  const fake = new FakeClient()
  const presence = create(fake)
  presence.setSession("dictado-2026-12-19")
  await presence.connect()
  await flush()

  presence.setState({ type: "dictating" })
  await flush()
  expect(last(fake).state).toContain("Dictando…")

  advance(20_000)
  presence.setState({ type: "transcribing" })
  await flush()
  expect(last(fake).state).toContain("Transcribiendo…")

  advance(20_000)
  presence.setState({ type: "editing", file: "/proj/src/a.ts" })
  await flush()
  expect(last(fake).state).toContain("Editando src/a.ts")

  advance(20_000)
  presence.setState({ type: "idle" })
  await flush()
  expect(last(fake).state).toContain("Inactivo")

  await presence.disconnect()
})

test("guarda los últimos tres archivos, en orden y con ruta relativa", async () => {
  const fake = new FakeClient()
  const presence = create(fake)
  presence.setSession("sesion")
  await presence.connect()
  await flush()

  presence.pushRecentFile("/proj/a.rs")
  advance(20_000)
  presence.pushRecentFile("/proj/b.ts")
  advance(20_000)
  presence.pushRecentFile("/proj/c.md")
  advance(20_000)
  presence.pushRecentFile("/proj/d.ts")
  advance(20_000)
  presence.pushRecentFile("/proj/e.rs")
  await flush()

  expect(last(fake).state).toContain("Reciente: e.rs, d.ts, c.md")
  expect(last(fake).state).not.toContain("a.rs")
  expect(last(fake).state).not.toContain("b.ts")

  advance(20_000)
  presence.pushRecentFile("/proj/c.md")
  await flush()
  expect(last(fake).state).toContain("Reciente: c.md, e.rs, d.ts")

  await presence.disconnect()
})

test("throttlea los updates idénticos a ~15 segundos", async () => {
  const fake = new FakeClient()
  const presence = create(fake)
  presence.setSession("sesion")
  await presence.connect()
  await flush()
  expect(fake.activities.length).toBe(1)

  advance(20_000)
  presence.setState({ type: "transcribing" })
  await flush()
  expect(fake.activities.length).toBe(2)
  expect(last(fake).state).toContain("Transcribiendo…")

  // Mismo contenido sin esperar: no debe reenviarse.
  presence.setState({ type: "transcribing" })
  await flush()
  expect(fake.activities.length).toBe(2)

  // Transcurridos los 15 s se vuelve a enviar aunque el contenido sea igual.
  advance(16_000)
  presence.setState({ type: "transcribing" })
  await flush()
  expect(fake.activities.length).toBe(3)
  expect(last(fake).state).toContain("Transcribiendo…")

  await presence.disconnect()
})

test("trunca los textos a los límites de Discord", async () => {
  const fake = new FakeClient()
  const presence = create(fake)
  presence.setSession("x".repeat(300))
  await presence.connect()
  await flush()

  expect(last(fake).details.length).toBeLessThanOrEqual(128)
  expect(last(fake).state.length).toBeLessThanOrEqual(128)

  await presence.disconnect()
})

test("limpia la actividad al salir y deja de actualizar", async () => {
  const fake = new FakeClient()
  const presence = create(fake)
  presence.setSession("sesion")
  await presence.connect()
  await flush()
  expect(fake.activities.length).toBeGreaterThan(0)

  await presence.disconnect()
  expect(fake.clearCalls).toBe(1)
  expect(fake.destroyCalls).toBe(1)

  const before = fake.activities.length
  presence.setState({ type: "dictating" })
  presence.pushRecentFile("/proj/a.ts")
  await flush()
  expect(fake.activities.length).toBe(before)
})

test("detecta el lenguaje principal del proyecto e ignora dependencias", () => {
  const root = mkdtempSync(join(tmpdir(), "craftcode-language-"))

  try {
    mkdirSync(join(root, "src"), { recursive: true })
    mkdirSync(join(root, "node_modules", "pkg"), { recursive: true })
    writeFileSync(join(root, "package.json"), "{}")
    writeFileSync(join(root, "src", "main.ts"), "export const a = 1")
    writeFileSync(join(root, "src", "view.tsx"), "export const b = 2")
    writeFileSync(join(root, "README.md"), "docs")
    writeFileSync(join(root, "node_modules", "pkg", "index.js"), "")

    expect(detectProjectLanguage(root)).toEqual({ key: "typescript", name: "TypeScript" })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("detecta rust con Cargo.toml y python en un proyecto pequeno", () => {
  const rustRoot = mkdtempSync(join(tmpdir(), "craftcode-rust-"))
  const pythonRoot = mkdtempSync(join(tmpdir(), "craftcode-python-"))

  try {
    mkdirSync(join(rustRoot, "src"), { recursive: true })
    writeFileSync(join(rustRoot, "Cargo.toml"), "[package]")
    writeFileSync(join(rustRoot, "src", "main.rs"), "fn main() {}")
    expect(detectProjectLanguage(rustRoot)).toEqual({ key: "rust", name: "Rust" })

    mkdirSync(join(pythonRoot, "app"), { recursive: true })
    writeFileSync(join(pythonRoot, "pyproject.toml"), "[project]")
    writeFileSync(join(pythonRoot, "app", "server.py"), "print('hola')")
    expect(detectProjectLanguage(pythonRoot)).toEqual({ key: "python", name: "Python" })
  } finally {
    rmSync(rustRoot, { recursive: true, force: true })
    rmSync(pythonRoot, { recursive: true, force: true })
  }
})

test("muestra el lenguaje del proyecto en RPC y el archivo editado tiene prioridad", async () => {
  const root = mkdtempSync(join(tmpdir(), "craftcode-presence-language-"))

  try {
    mkdirSync(join(root, "src"), { recursive: true })
    writeFileSync(join(root, "src", "main.py"), "print('hola')")

    const fake = new FakeClient()
    const presence = create(fake, { root })
    presence.setSession("sesion")
    presence.setProject(root)
    await presence.connect()
    await flush()

    expect(last(fake).largeImageKey).toBe("python")
    expect(last(fake).largeImageText).toBe("Python")

    advance(20_000)
    presence.setState({ type: "editing", file: join(root, "src", "main.ts") })
    await flush()
    expect(last(fake).largeImageKey).toBe("typescript")
    expect(last(fake).largeImageText).toBe("TypeScript")

    advance(20_000)
    presence.setState({ type: "idle" })
    await flush()
    expect(last(fake).largeImageKey).toBe("python")

    presence.setProject(undefined)
    await flush()
    expect(last(fake).largeImageKey).toBe("craftcode")

    await presence.disconnect()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("reconecta automáticamente cuando Discord se cierra", async () => {
  const fake = new FakeClient()
  const presence = create(fake)
  presence.setSession("sesion")
  await presence.connect()
  await flush()
  expect(fake.connectCalls).toBe(1)

  fake.emit("disconnected")
  await flush()
  expect(fake.connectCalls).toBe(1) // aún no ha vuelto el delay de reconexión

  await new Promise((resolve) => setTimeout(resolve, 1_300))
  expect(fake.connectCalls).toBe(2)
  await flush()
  expect(fake.activities.length).toBeGreaterThan(0)

  await presence.disconnect()
})
