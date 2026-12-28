import { page, signState, stateCookie } from "./_shared.js"

export async function onRequestGet({ request, env }) {
  if (!env.DISCORD_CLIENT_ID || !env.DISCORD_CLIENT_SECRET) {
    return page({
      title: "Verificación no disponible",
      heading: "Verificación no disponible",
      message: "La verificación de Discord no está configurada en este momento. Inténtalo más tarde o avisa a un administrador.",
      status: 500,
      accent: "#f4a15b",
    })
  }

  const url = new URL(request.url)
  const redirectUri = `${url.origin}/verify/callback`
  const state = await signState(env.DISCORD_CLIENT_SECRET)

  const authorize = new URL("https://discord.com/oauth2/authorize")
  authorize.searchParams.set("client_id", env.DISCORD_CLIENT_ID)
  authorize.searchParams.set("response_type", "code")
  authorize.searchParams.set("scope", "identify")
  authorize.searchParams.set("redirect_uri", redirectUri)
  authorize.searchParams.set("state", state)
  authorize.searchParams.set("prompt", "consent")

  return page({
    title: "Verificar cuenta",
    heading: "Verifica tu cuenta",
    message:
      "Inicia sesión con Discord para recibir el rol Registrado y acceder a los canales del servidor. Si te registras en la web con Discord y estás en el servidor, el bot te da el rol automáticamente.",
    action: { href: authorize.toString(), label: "Iniciar sesión con Discord" },
    secondary: { href: "/dashboard", label: "Entrar en CraftCode" },
    headers: { "set-cookie": stateCookie(state) },
  })
}
