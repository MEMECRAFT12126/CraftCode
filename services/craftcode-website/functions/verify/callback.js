const GUILD_ID = "1582045372056997930"
const VERIFIED_ROLE_ID = "1582603481397723216"
const API = "https://discord.com/api"

async function json(res) {
  return res.json().catch(() => ({}))
}

function html(body, status = 200) {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  })
}

async function exchangeCode({ code, clientId, clientSecret, redirectUri }) {
  const res = await fetch(`${API}/oauth2/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
    }),
  })
  if (!res.ok) throw new Error("token_exchange_failed")
  return json(res)
}

async function addRole(botToken, guildId, userId, roleId) {
  const res = await fetch(`${API}/guilds/${guildId}/members/${userId}`, {
    method: "PATCH",
    headers: {
      authorization: `Bot ${botToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ roles: [roleId] }),
  })
  return res.ok
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url)
  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")
  if (!code) {
    return html("<h1>Falta el código de autorización</h1><p><a href='/verify/start'>Volver</a></p>", 400)
  }

  const redirectUri = `${url.origin}/verify/callback`
  try {
    const token = await exchangeCode({
      code,
      clientId: env.DISCORD_CLIENT_ID,
      clientSecret: env.DISCORD_CLIENT_SECRET,
      redirectUri,
    })
    const accessToken = token.access_token
    const me = await (await fetch(`${API}/users/@me`, { headers: { authorization: `Bearer ${accessToken}` } })).json()
    const userId = me.id

    const member = await (
      await fetch(`${API}/guilds/${GUILD_ID}/members/${userId}`, {
        headers: { authorization: `Bot ${env.DISCORD_BOT_TOKEN}` },
      })
    ).json()

    if (member?.error) {
      return html("<h1>No estás en el servidor</h1><p>Únete al servidor primero y vuelve a intentarlo.</p>", 403)
    }

    const ok = await addRole(env.DISCORD_BOT_TOKEN, GUILD_ID, userId, VERIFIED_ROLE_ID)
    if (!ok) return html("<h1>No se pudo dar el rol</h1><p>Intenta de nuevo o contacta al administrador.</p>", 500)

    return html(`<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Verificado</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07151a;color:#edf7f4;font-family:system-ui,sans-serif}
.card{max-width:420px;padding:32px;border:1px solid rgba(79,231,211,.4);border-radius:22px;background:rgba(17,41,47,.8);text-align:center}
h1{margin:0 0 12px;color:#4fe7d3}</style></head><body><div class="card">
<h1>✅ ¡Verificado!</h1><p>Tu rol ha sido concedido. Ya puedes ver todos los canales.</p>
</div></body></html>`)
  } catch (err) {
    console.error("verify callback error", err)
    return html("<h1>Error en la verificación</h1><p>Intenta de nuevo.</p>", 500)
  }
}