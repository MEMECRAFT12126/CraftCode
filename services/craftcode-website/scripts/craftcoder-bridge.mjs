// Puente local para que CraftCode maneje CraftCoder Web (la pagina /craftcoder) con su cursor visible.
// Escucha solo en 127.0.0.1. Arranque: bun services/craftcode-website/scripts/craftcoder-bridge.mjs
//
// POST /action  { "action": "open|search|click|read|type|scroll|back|home", "value": "..." }
// GET  /health  { ok, connected }
//
// La pagina se conecta por WebSocket a ws://127.0.0.1:8788 y ejecuta cada accion en la web real.

const PORT = Number(process.env.CRAFTCODER_BRIDGE_PORT || 8788)
const TIMEOUT_MS = 25_000

let socket = null
let sequence = 0
const pending = new Map()

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "access-control-allow-methods": "GET, POST, OPTIONS",
    },
  })
}

const server = Bun.serve({
  port: PORT,
  hostname: "127.0.0.1",
  async fetch(request, srv) {
    const url = new URL(request.url)
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "access-control-allow-origin": "*" } })
    if (url.pathname === "/health") return json({ ok: true, connected: socket !== null })
    if (url.pathname === "/action" && request.method === "POST") {
      if (!socket) {
        return json(
          {
            ok: false,
            error: "CraftCoder Web no esta conectado. Abre http://127.0.0.1:4173/craftcoder en el navegador.",
          },
          503,
        )
      }
      let body
      try {
        body = await request.json()
      } catch {
        return json({ ok: false, error: "JSON no valido." }, 400)
      }
      const action = typeof body?.action === "string" ? body.action : ""
      const value = typeof body?.value === "string" ? body.value : ""
      if (!action) return json({ ok: false, error: "Falta action." }, 400)
      const id = ++sequence
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          pending.delete(id)
          resolve({ ok: false, error: "CraftCoder Web no respondio a tiempo." })
        }, TIMEOUT_MS)
        pending.set(id, (data) => {
          clearTimeout(timer)
          resolve(data)
        })
        try {
          socket.send(JSON.stringify({ id, action, value }))
        } catch (error) {
          clearTimeout(timer)
          pending.delete(id)
          resolve({ ok: false, error: `No se pudo enviar la accion: ${error?.message ?? error}` })
        }
      })
      return json(result)
    }
    if (request.headers.get("upgrade") === "websocket") {
      if (srv.upgrade(request)) return undefined
      return json({ ok: false, error: "No se pudo abrir el WebSocket." }, 400)
    }
    return json({ ok: true, service: "craftcoder-bridge", connected: socket !== null })
  },
  websocket: {
    open(ws) {
      if (socket && socket !== ws) {
        try {
          socket.close()
        } catch {}
      }
      socket = ws
      console.log("[craftcoder-bridge] CraftCoder Web conectado")
    },
    close(ws) {
      if (socket === ws) {
        socket = null
        console.log("[craftcoder-bridge] CraftCoder Web desconectado")
      }
    },
    message(ws, raw) {
      let data
      try {
        data = JSON.parse(String(raw))
      } catch {
        return
      }
      const done = pending.get(data?.id)
      if (!done) return
      pending.delete(data.id)
      done(data?.result ?? { ok: false, error: "Respuesta vacia." })
    },
  },
})

console.log(`[craftcoder-bridge] Escuchando en http://127.0.0.1:${server.port}`)
