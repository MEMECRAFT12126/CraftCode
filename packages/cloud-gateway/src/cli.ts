import { platform, homedir, hostname } from "node:os"
import { createInterface } from "node:readline"
import { join } from "node:path"
import { defaultApiUrl, GatewayConfig, loadConfig, saveConfig, clearConfig } from "./config"
import { ApiError, login, registerDevice as registerDeviceApi, heartbeat, me as meApi, logout } from "./api"
import { runSync } from "./sync"

const PKG_VERSION = "0.0.0"
const HEARTBEAT_INTERVAL_MS = 5 * 60 * 1000
const WATCH_INTERVAL_MS = 60 * 1000
const SYNC_DEFAULT_DAYS = 7

async function ask(query: string, hidden = false): Promise<string> {
  return new Promise<string>((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout })
    if (hidden) process.stdout.write("\x1b[8m")
    rl.question(query, (answer) => {
      if (hidden) process.stdout.write("\x1b[28m\n")
      process.stdout.write("\n")
      rl.close()
      resolve(answer.trim())
    })
  })
}

function mask(token?: string): string {
  if (!token) return "(none)"
  return token.slice(0, 6) + "…" + token.slice(-4)
}

function usage(): void {
  process.stdout.write(
    `Uso: craftcode-cloud-gateway <comando>

Comandos:
  login <email> <contraseña>   Inicia sesión y guarda el token (contraseña oculta si no se pasa).
  register [--name <nombre>]   Registra este PC en su cuenta (necesita login previo).
  heartbeat                    Envía un latido al API para marcar el PC online.
  sync [--days <n>]          Sube sesiones y transcripciones recientes a la nube.
  watch [--interval <ms>] [--days <n>]  Sincroniza y envía latidos periódicos hasta detenerlo (Ctrl+C).
  status                       Muestra la configuración y el usuario autenticado.
  logout                       Cierra sesión y borra la configuración local.
  help                         Muestra esta ayuda.

Variables de entorno:
  ACCOUNT_API_URL   URL del API de cuentas (por defecto http://localhost:8787)
`,
  )
}

function assertConfig(config: GatewayConfig | null): GatewayConfig {
  if (!config) {
    process.stderr.write("No hay configuración. Ejecuta primero `craftcode-cloud-gateway login`.\n")
    process.exit(1)
  }
  return config
}

async function requireLoggedIn(config: GatewayConfig): Promise<void> {
  if (!config.token) {
    process.stderr.write("No hay sesión iniciada. Ejecuta `craftcode-cloud-gateway login`.\n")
    process.exit(1)
  }
  try {
    await meApi(defaultApiUrl(config.apiUrl), config.token)
  } catch {
    process.stderr.write("La sesión expiró o es inválida. Ejecuta `craftcode-cloud-gateway login`.\n")
    process.exit(1)
  }
}

async function commandLogin(email?: string, password?: string): Promise<void> {
  const apiUrl = defaultApiUrl()
  if (!email) email = await ask("Correo electrónico: ")
  if (!password) password = await ask("Contraseña: ", true)
  const { token, user } = await login(apiUrl, email, password)
  const config: GatewayConfig = { apiUrl, email: user.email, token }
  await saveConfig(config)
  process.stdout.write(`Sesión iniciada como ${user.email}. Token guardado en la configuración local.\n`)
}

async function commandRegister(name?: string): Promise<void> {
  const cfg = assertConfig(await loadConfig())
  await requireLoggedIn(cfg)

  const deviceId = cfg.deviceId ?? crypto.randomUUID()
  const deviceName = name ?? cfg.deviceName ?? (platform() === "win32" ? homedir().split("\\").pop() : homedir().split("/").pop())
  const hostnameValue = hostname()
  const device = await registerDeviceApi(defaultApiUrl(cfg.apiUrl), cfg.token!, {
    id: deviceId,
    name: deviceName ?? undefined,
    hostname: hostnameValue || undefined,
    platform: platform(),
    gatewayVersion: PKG_VERSION,
  })

  const updated: GatewayConfig = { ...cfg, deviceId: device.id, deviceName: device.name ?? undefined }
  await saveConfig(updated)
  process.stdout.write(`PC registrado: ${device.id} (${device.name ?? "sin nombre"}).\n`)
}

async function commandHeartbeat(cfg: GatewayConfig): Promise<void> {
  await requireLoggedIn(cfg)
  const result = await heartbeat(defaultApiUrl(cfg.apiUrl), cfg.token!, cfg.deviceId ?? "")
  if (result.last_seen_at) {
    process.stdout.write(`Latido enviado a ${new Date(result.last_seen_at).toISOString()}.\n`)
  } else {
    process.stdout.write("Latido enviado.\n")
  }
}

async function commandSync(cfg: GatewayConfig, days: number): Promise<void> {
  await requireLoggedIn(cfg)
  const result = await runSync(cfg, { days })
  if (result.sessions === 0 && result.messages === 0) {
    process.stdout.write("Sin cambios desde la última sincronización.\n")
    return
  }
  process.stdout.write(`Sincronizados: ${result.sessions} sesiones, ${result.messages} mensajes, ${result.parts} partes.\n`)
}

async function commandWatch(cfg: GatewayConfig, intervalMs: number, days: number): Promise<void> {
  await requireLoggedIn(cfg)
  let stopped = false
  let lastHeartbeat = 0
  process.on("SIGINT", () => {
    stopped = true
    process.stdout.write("\nDeteniendo la sincronización periódica.\n")
  })
  while (!stopped) {
    const started = Date.now()
    try {
      const result = await runSync(cfg, { days })
      if (result.sessions > 0 || result.messages > 0) {
        process.stdout.write(`Sincronizado ${new Date().toISOString()}: ${result.sessions} sesiones, ${result.messages} mensajes, ${result.parts} partes.\n`)
      }
    } catch (error) {
      process.stderr.write(`Sincronización falló: ${error instanceof Error ? error.message : String(error)}\n`)
    }
    if (Date.now() - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
      try {
        await heartbeat(defaultApiUrl(cfg.apiUrl), cfg.token!, cfg.deviceId ?? "")
        lastHeartbeat = Date.now()
      } catch (error) {
        process.stderr.write(`Latido falló: ${error instanceof Error ? error.message : String(error)}\n`)
      }
    }
    if (stopped) break
    const elapsed = Date.now() - started
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, intervalMs - elapsed)))
  }
}

async function commandStatus(config: GatewayConfig | null): Promise<void> {
  if (!config) {
    process.stderr.write("No hay configuración. Ejecuta `craftcode-cloud-gateway login`.\n")
    process.exit(1)
  }
  process.stdout.write(`API: ${defaultApiUrl(config.apiUrl)}\n`)
  process.stdout.write(`Usuario: ${config.email ?? "(desconocido)"}\n`)
  process.stdout.write(`Token: ${mask(config.token)}\n`)
  process.stdout.write(`PC: ${config.deviceId ?? "(no registrado)"} ${config.deviceName ? `(${config.deviceName})` : ""}\n`)
  process.stdout.write(`Sincronización: ${config.lastSyncAt ? new Date(config.lastSyncAt).toISOString() : "nunca"}\n`)
  if (config.lastSyncSessions !== undefined || config.lastSyncMessages !== undefined) {
    process.stdout.write(`  Último envío: ${config.lastSyncSessions ?? 0} sesiones, ${config.lastSyncMessages ?? 0} mensajes\n`)
  }
  if (config.syncCursor !== undefined) {
    process.stdout.write(`  Cursor de mensajes: ${new Date(config.syncCursor).toISOString()}\n`)
  }

  if (config.token) {
    try {
      const user = await meApi(defaultApiUrl(config.apiUrl), config.token)
      process.stdout.write(`Sesión válida: ${user.email}\n`)
    } catch {
      process.stdout.write("Sesión inválida o expirada.\n")
    }
  }
}

async function commandLogout(): Promise<void> {
  const config = await loadConfig()
  if (config?.token) {
    try {
      await logout(defaultApiUrl(config.apiUrl), config.token)
    } catch {
      // Ignora errores al cerrar: igual se borra la sesión local.
    }
  }
  await clearConfig()
  process.stdout.write("Sesión cerrada y configuración local borrada.\n")
}

async function main(argv: string[]): Promise<number> {
  const command = argv[0]
  const rest = argv.slice(1)

  switch (command) {
    case undefined:
    case "help":
    case "-h":
    case "--help":
      usage()
      return 0
    case "login": {
      let email: string | undefined
      let password: string | undefined
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === "--email") email = rest[++i]
        else if (rest[i] === "--password") password = rest[++i]
        else if (email === undefined) email = rest[i]
        else if (password === undefined) password = rest[i]
      }
      await commandLogin(email, password)
      return 0
    }
    case "register": {
      let name: string | undefined
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === "--name") name = rest[++i]
      }
      await commandRegister(name)
      return 0
    }
    case "heartbeat": {
      const cfg = assertConfig(await loadConfig())
      await commandHeartbeat(cfg)
      return 0
    }
    case "sync": {
      let days = SYNC_DEFAULT_DAYS
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === "--days") days = Number(rest[++i]) ?? SYNC_DEFAULT_DAYS
      }
      if (!Number.isFinite(days) || days <= 0) days = SYNC_DEFAULT_DAYS
      const cfg = assertConfig(await loadConfig())
      await commandSync(cfg, days)
      return 0
    }
    case "watch": {
      let intervalMs = WATCH_INTERVAL_MS
      let days = SYNC_DEFAULT_DAYS
      for (let i = 0; i < rest.length; i++) {
        if (rest[i] === "--interval") intervalMs = Number(rest[++i]) ?? WATCH_INTERVAL_MS
        else if (rest[i] === "--days") days = Number(rest[++i]) ?? SYNC_DEFAULT_DAYS
      }
      if (!Number.isFinite(intervalMs) || intervalMs <= 0) intervalMs = WATCH_INTERVAL_MS
      if (!Number.isFinite(days) || days <= 0) days = SYNC_DEFAULT_DAYS
      const cfg = assertConfig(await loadConfig())
      await commandWatch(cfg, intervalMs, days)
      return 0
    }
    case "status": {
      const config = await loadConfig()
      await commandStatus(config)
      return 0
    }
    case "logout":
      await commandLogout()
      return 0
    default:
      process.stderr.write(`Comando desconocido: ${command}\n`)
      usage()
      return 1
  }
}

void main(process.argv.slice(2)).catch((error) => {
  if (error instanceof ApiError) {
    process.stderr.write(`Error API (${error.status}): ${error.message}\n`)
  } else {
    process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`)
  }
  process.exit(1)
})