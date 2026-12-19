export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = "ApiError"
  }
}

interface AuthResponse {
  token: string
  user: { id: string; email: string }
}

interface DeviceResponse {
  device: {
    id: string
    name: string | null
    hostname: string | null
    platform: string | null
    gateway_version: string | null
    created_at: number
    last_seen_at: number
  }
}

interface MeResponse {
  user: { id: string; email: string }
}

function baseUrl(apiUrl: string): string {
  return apiUrl.replace(/\/+$/, "")
}

async function send(
  apiUrl: string,
  token: string | undefined,
  method: string,
  path: string,
  body?: unknown,
): Promise<unknown> {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (token !== undefined) headers.authorization = `Bearer ${token}`
  const response = await fetch(`${baseUrl(apiUrl)}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (response.status === 204) return null
  const text = await response.text()
  let data: unknown = null
  try {
    data = text.length > 0 ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: unknown }).error)
        : text || `HTTP ${response.status}`
    throw new ApiError(response.status, message)
  }
  return data
}

export async function login(apiUrl: string, email: string, password: string): Promise<AuthResponse> {
  const data = (await send(apiUrl, undefined, "POST", "/auth/login", { email, password })) as AuthResponse
  return data
}

export async function registerDevice(
  apiUrl: string,
  token: string,
  device: { id: string; name?: string; hostname?: string; platform?: string; gatewayVersion?: string },
): Promise<DeviceResponse["device"]> {
  const data = (await send(apiUrl, token, "POST", "/devices", device)) as DeviceResponse
  return data.device
}

export async function heartbeat(apiUrl: string, token: string, deviceId: string): Promise<{ last_seen_at: number }> {
  const data = (await send(apiUrl, token, "POST", `/devices/${deviceId}/heartbeat`)) as { last_seen_at: number }
  return data
}

export async function me(apiUrl: string, token: string): Promise<MeResponse["user"]> {
  const data = (await send(apiUrl, token, "GET", "/auth/me")) as MeResponse
  return data.user
}

export interface SyncSession {
  session_id: string
  title: string | null
  directory: string | null
  time_created: number
  time_updated: number
}

export interface SyncMessage {
  session_id: string
  message_id: string
  seq: number
  role: string | null
  data: string
  time_created: number
  parts: string
}

export interface SyncPayload {
  sessions?: SyncSession[]
  messages?: SyncMessage[]
}

export async function syncDevice(
  apiUrl: string,
  token: string,
  deviceId: string,
  payload: SyncPayload,
): Promise<{ ok: true; sessions: number; messages: number }> {
  const data = (await send(apiUrl, token, "POST", `/devices/${encodeURIComponent(deviceId)}/sync`, payload)) as { ok: true; sessions: number; messages: number }
  return data
}

export async function logout(apiUrl: string, token: string): Promise<void> {
  await send(apiUrl, token, "POST", "/auth/logout")
}