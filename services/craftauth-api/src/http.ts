export const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
}

// Requests are small JSON documents. Cap the body so a huge payload cannot
// consume the Worker's memory or D1 time before validation runs.
export const MAX_JSON_BODY_CHARS = 256 * 1024

// Bearer tokens are not cookies, so wildcard origin is safe here. If the API ever starts
// using cookies, replace this with an explicit allow-list and `Access-Control-Allow-Credentials`.
export function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS",
    "access-control-allow-headers": "Authorization, Content-Type",
  }
}

export function withCors(response: Response, cors: Record<string, string>): Response {
  const headers = new Headers(response.headers)
  for (const [key, value] of Object.entries(cors)) headers.set(key, value)
  return new Response(response.body, { status: response.status, headers })
}

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS })
}

export function fail(status: number, message: string, extra: Record<string, unknown> = {}): Response {
  return json({ error: message, ...extra }, status)
}

export async function readJson<T>(request: Request): Promise<{ ok: true; value: T } | { ok: false; response: Response }> {
  try {
    const declared = Number(request.headers.get("content-length") ?? 0)
    if (Number.isFinite(declared) && declared > MAX_JSON_BODY_CHARS) {
      return { ok: false, response: fail(413, "request body is too large") }
    }
    const text = await request.text()
    if (text.length === 0) return { ok: false, response: fail(400, "request body is required") }
    if (text.length > MAX_JSON_BODY_CHARS) return { ok: false, response: fail(413, "request body is too large") }
    return { ok: true, value: JSON.parse(text) as T }
  } catch {
    return { ok: false, response: fail(400, "invalid JSON body") }
  }
}
