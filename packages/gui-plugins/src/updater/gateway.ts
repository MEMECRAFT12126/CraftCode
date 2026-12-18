import { execFile } from "node:child_process"
import { isIP } from "node:net"
import { Option, Schema } from "effect"

const GatewayInfo = Schema.Struct({ version: Schema.String, urls: Schema.Array(Schema.String) })

const MAX_ATTEMPTS = 3

const RETRY_DELAY_MS = 1_000

const COMMAND_TIMEOUT_MS = 60_000

type LogData = {
  readonly attempt?: number
  readonly maxAttempts?: number
  readonly attempts?: number
}

export async function recoverGatewayAfterUpdate(input: {
  readonly command: readonly string[]
  readonly version: string
  readonly signal: AbortSignal
  readonly log: (level: "info" | "error", message: string, data: LogData) => void
}) {
  if (!input.command[0]) {
    input.log("error", "gateway recovery skipped: desktop CLI is unavailable", {})

    return
  }

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (input.signal.aborted) return

    input.log("info", "checking the gateway after desktop update", { attempt, maxAttempts: MAX_ATTEMPTS })

    try {
      // `service start` is an ensure: it reuses a healthy gateway and only replaces an incompatible or stopped one.
      // Pairing credentials are signed by the persisted service password, so a gateway restart does not revoke them.
      await execute(input.command, ["service", "start"], input.signal)

      const remote = (await execute(input.command, ["service", "get", "remote"], input.signal)).stdout.trim() === "true"

      const response = await execute(input.command, ["api", "get", "/api/info"], input.signal)

      const info = Schema.decodeUnknownOption(Schema.fromJsonString(GatewayInfo))(response.stdout)

      if (
        Option.isNone(info) ||
        info.value.version !== input.version ||
        !info.value.urls.some(isListeningURL) ||
        (remote && !info.value.urls.some(isRemoteURL))
      ) {
        throw new Error("Gateway API or remote pairing address is not ready")
      }

      input.log("info", "gateway is ready after desktop update", { attempt })

      return
    } catch {
      if (input.signal.aborted) return

      input.log("error", "gateway recovery attempt failed after desktop update", { attempt, maxAttempts: MAX_ATTEMPTS })
    }

    if (attempt < MAX_ATTEMPTS) await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS))
  }

  input.log("error", "gateway did not recover after three attempts", { attempts: MAX_ATTEMPTS })
}

function execute(command: readonly string[], args: readonly string[], signal: AbortSignal) {
  const executable = command[0]

  if (!executable) return Promise.reject(new Error("Desktop CLI command is empty"))

  return new Promise<{ readonly stdout: string; readonly stderr: string }>((resolve, reject) => {
    execFile(
      executable,
      [...command.slice(1), ...args],
      { signal, timeout: COMMAND_TIMEOUT_MS, windowsHide: true },
      (error, stdout, stderr) => {
        if (error) return reject(new Error(stderr.trim() || error.message, { cause: error }))

        resolve({ stdout, stderr })
      },
    )
  })
}

function isListeningURL(value: string) {
  if (!URL.canParse(value)) return false

  const url = new URL(value)

  return (url.protocol === "http:" || url.protocol === "https:") && url.port !== ""
}

function isRemoteURL(value: string) {
  if (!URL.canParse(value)) return false

  const url = new URL(value)
  const hostname = url.hostname.replace(/^\[|\]$/g, "")

  return url.protocol === "https:" && hostname !== "localhost" && !hostname.endsWith(".local") && isIP(hostname) === 0
}
