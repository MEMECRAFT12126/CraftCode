export async function onRequestGet({ request, env }) {
  const verifyUrl = `https://discord.com/oauth2/authorize?client_id=${env.DISCORD_CLIENT_ID}&response_type=code&scope=identify%20guilds&redirect_uri=${encodeURIComponent("https://craftcode-website.pages.dev/verify/callback")}&state=${crypto.randomUUID()}`
  return html(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verificar cuenta · CraftCode</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#07151a;color:#edf7f4;font-family:system-ui,sans-serif}
.card{max-width:420px;padding:32px;border:1px solid rgba(195,238,231,.2);border-radius:22px;background:rgba(17,41,47,.72);text-align:center}
h1{margin:0 0 12px;font-size:26px}p{color:#94aaa9;font-size:14px;line-height:1.6}
a.btn{display:inline-block;margin-top:20px;padding:14px 22px;border-radius:12px;background:#4fe7d3;color:#062620;text-decoration:none;font-weight:700}
</style></head><body><div class="card">
<h1>Verifica tu cuenta</h1>
<p>Inicia sesión con Discord para recibir el rol de verificado y acceder a los canales.</p>
<a class="btn" href="${verifyUrl}">Iniciar sesión con Discord</a>
</div></body></html>`)
}

function html(body) {
  return new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } })
}