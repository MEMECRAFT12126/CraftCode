import {
  DEFAULT_GUILD_ID,
  DEFAULT_VERIFIED_ROLE_ID,
  STATE_COOKIE,
  clearStateCookie,
  page,
  parseCookies,
  verifyState,
} from "./_shared.js"

const API = "https://discord.com/api"

async function readJson(res) {
  return res.json().catch(() => ({}))
}

function failPage(status, heading, message, accent = "#f4a15b") {
  return page({
    title: heading,
    heading,
    message,
    status,
    accent,
    headers: { "set-cookie": clearStateCookie() },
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
  if (!res.ok) throw new Error(`token_exchange_failed_${res.status}`)
  return readJson(res)
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url)
  const oauthError = url.searchParams.get("error")
  const code = url.searchParams.get("code")
  const state = url.searchParams.get("state")

  if (oauthError) {
    return failPage(400, "Verificación cancelada", "Cancelaste el inicio de sesión con Discord. Puedes volver a intentarlo cuando quieras.")
  }
  if (!code || !state) {
    return failPage(400, "Enlace incompleto", "Falta información para completar la verificación. Vuelve a iniciar el proceso.")
  }
  if (!env.DISCORD_CLIENT_SECRET) {
    return failPage(500, "Verificación no disponible", "La verificación de Discord no está configurada en este momento.")
  }

  const cookieState = parseCookies(request.headers.get("cookie")).get(STATE_COOKIE)
  const validState = Boolean(cookieState) && cookieState === state && (await verifyState(env.DISCORD_CLIENT_SECRET, state))
  if (!validState) {
    return failPage(400, "Enlace inválido o expirado", "Este enlace de verificación ya no es válido. Abre de nuevo la verificación desde Discord.")
  }

  const redirectUri = `${url.origin}/verify/callback`
  try {
    const token = await exchangeCode({
      code,
      clientId: env.DISCORD_CLIENT_ID,
      clientSecret: env.DISCORD_CLIENT_SECRET,
      redirectUri,
    })
    const accessToken = token?.access_token
    if (typeof accessToken !== "string" || accessToken.length === 0) throw new Error("missing_access_token")

    const meRes = await fetch(`${API}/users/@me`, { headers: { authorization: `Bearer ${accessToken}` } })
    if (!meRes.ok) throw new Error(`user_fetch_failed_${meRes.status}`)
    const me = await readJson(meRes)
    const userId = me?.id
    if (typeof userId !== "string" || userId.length === 0) throw new Error("missing_user_id")

    const botToken = env.DISCORD_BOT_TOKEN
    if (!botToken) throw new Error("missing_bot_token")
    const guildId = env.DISCORD_GUILD_ID || DEFAULT_GUILD_ID
    const roleId = env.DISCORD_VERIFIED_ROLE_ID || DEFAULT_VERIFIED_ROLE_ID

    const memberRes = await fetch(`${API}/guilds/${guildId}/members/${userId}`, {
      headers: { authorization: `Bot ${botToken}` },
    })
    if (memberRes.status === 404) {
      const inviteUrl = env.DISCORD_INVITE_URL || "/"
      return page({
        title: "No estás en el servidor",
        heading: "No estás en el servidor",
        message: "Únete primero al servidor de CraftCode con esta cuenta de Discord y vuelve a verificar.",
        action: { href: inviteUrl, label: "Unirme al servidor" },
        secondary: { href: "/dashboard", label: "Entrar en CraftCode" },
        status: 403,
        accent: "#f4a15b",
        headers: { "set-cookie": clearStateCookie() },
      })
    }
    if (!memberRes.ok) throw new Error(`member_fetch_failed_${memberRes.status}`)
    const member = await readJson(memberRes)
    const existingRoles = Array.isArray(member?.roles) ? member.roles.filter((role) => typeof role === "string" && role.length > 0) : []

    if (!existingRoles.includes(roleId)) {
      const nextRoles = [...new Set([...existingRoles, roleId])]
      const patchRes = await fetch(`${API}/guilds/${guildId}/members/${userId}`, {
        method: "PATCH",
        headers: {
          authorization: `Bot ${botToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ roles: nextRoles }),
      })
      if (!patchRes.ok) {
        console.error("verify role assignment failed", patchRes.status, await patchRes.text().catch(() => ""))
        return failPage(
          500,
          "No se pudo dar el rol",
          "No se pudo asignar el rol Registrado. Avisa a un administrador para que revise los permisos del bot.",
        )
      }
    }

    const already = existingRoles.includes(roleId)
    const inviteUrl = env.DISCORD_INVITE_URL || "/"
    return page({
      title: "Registrado",
      heading: already ? "Ya estabas registrado" : "¡Registrado!",
      message: already
        ? "Tu cuenta ya tenía el rol Registrado. Entra en CraftCode con Discord para vincular tu cuenta y mantener tu racha."
        : "Ya tienes el rol Registrado. Entra en CraftCode con Discord para vincular tu cuenta y mantener tu racha.",
      action: { href: inviteUrl, label: "Ir al servidor" },
      secondary: { href: "/dashboard", label: "Entrar en CraftCode" },
      headers: { "set-cookie": clearStateCookie() },
    })
  } catch (error) {
    console.error("verify callback error", error instanceof Error ? error.message : String(error))
    return failPage(500, "Error en la verificación", "No se pudo completar la verificación. Inténtalo de nuevo en unos minutos.")
  }
}
