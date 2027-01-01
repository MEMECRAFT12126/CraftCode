# CraftCode verification bot

Posts a verification announcement with a button linking to the web verification
flow (`/verify/start`). The web flow handles Discord OAuth2, checks the user is
in the server, and grants the verified role.

It also congratulates every member who joins the server: on each join, the bot
mentions the new member and posts a welcome embed with quick-start links in
`WELCOME_CHANNEL_ID`.

## Server management, levels and roles

On login (and with `/setup`) the bot runs an idempotent setup that organises the
server into categories and channels (`📢 INFORMACIÓN`, `💬 COMUNIDAD`,
`🛠️ CRAFTCODE`, `🎫 SOPORTE`, `🎮 VOZ`, `🏆 NIVELES`, `🛡️ STAFF`), creates
the level and interest roles, applies verified-only permissions, and posts or
updates the rules, commands, ranking, roles, FAQ, status and ticket panels.
Existing channels are reused and renamed, never duplicated.

- **Levels**: `levels.js` stores XP in `data/levels.json`. Members earn 15–25 XP
  per message (30 s cooldown). Level-up announcements and roles are automatic:
  Iniciado (5), Programador (10), Experto (20), Maestro (35), Leyenda (50).
- **Roles**: the `#roles` select menu (and `/roles`) lets members pick interest
  roles (JavaScript, TypeScript, Python, Rust, C#, Java, Go, PHP, Ruby, Web, IA, CraftAuth).
- **Tickets**: `tickets.js` posts a panel in `#abrir-ticket` with an **Abrir
ticket** button. It creates a private `ticket-<usuario>` channel inside the
  `🎫 SOPORTE` category for the member, the staff and the bot. Each ticket channel
  explicitly denies `ViewChannel` to `@everyone` and to the `Verificado` role,
  so the category's public access never leaks into tickets. Only the creator, the
  `Moderador` role and the bot keep access. The **Cerrar
ticket** button asks for confirmation, logs the close in `#registro-tickets` and
  deletes the channel. One open ticket per member.
- **DM de bienvenida**: `welcome.js` sends a private message on every join with
  the verification link, the download page, `#roles` and `#abrir-ticket`. If the
  member has DMs closed, the error is ignored and the channel welcome still
  posts.
- **Moderación** (`moderation.js`): comandos para staff con permiso `Gestionar mensajes`
  o rol `Moderador`: `/warn usuario motivo`, `/warnings usuario`,
  `/clear-warnings usuario`, `/timeout usuario duracion motivo`, `/kick usuario motivo`,
  `/ban usuario motivo dias` y `/clear cantidad [usuario]`. Las advertencias se guardan
  en `data/warnings.json`. Cada sanción avisa al miembro por privado (si tiene los DM
  abiertos) y se registra en `#moderacion`. El bot no puede sancionar a quien tiene un
  rol igual o superior al suyo, ni a ti mismo, ni al dueño del servidor.
- **Automoderación** (`moderation.js`): borra mensajes con 5 o más menciones (o
  `@everyone`) de miembros que no son staff y avisa por privado; si un miembro envía
  6 mensajes en menos de 5 segundos, borra el mensaje y lo silencia 1 minuto. Todo
  queda en `#moderacion`. No necesita el intent de contenido de mensajes.
- **Registro de miembros** (`moderation.js`): cada alta y baja se registra en
  `#registro-miembros` (canal de staff, solo el bot escribe), con la fecha de creación
  de la cuenta y la fecha de entrada.
- **Información** (`info.js`): `/serverinfo`, `/userinfo [usuario]` (incluye nivel,
  XP y advertencias), `/avatar [usuario]`, `/ping` y `/help` (lista de comandos).
- **Commands**: `/rank [usuario]`, `/leaderboard`, `/roles`, `/verificar` (private
  verification button), `/setup` (requires Manage Server), los comandos de moderación
  y los de información.
- **Storage**: `data/` is ignored by Git and holds the local levels and warnings databases.

## Run

1. Copy `.env.example` to `.env` and fill in:
   - `DISCORD_BOT_TOKEN` — the bot token.
   - `DISCORD_CLIENT_ID` — the application client ID.
   - `VERIFY_CHANNEL_ID` — the channel to post the verification announcement in.
   - `WELCOME_CHANNEL_ID` — the channel that receives each member's welcome message.
   - `VERIFY_URL` — the web verification start URL.
   - `WEBSITE_URL` — the public CraftCode website URL.
   - `BOT_LEVELS_TOKEN` — shared secret for the levels and verified-user API.
   - `CRAFTCODE_API_URL` — account API base URL (defaults to production).
   - `DISCORD_GUILD_ID`, `DISCORD_VERIFIED_ROLE_ID`, `DISCORD_INVITE_URL` — optional server overrides.
2. In the Discord Developer Portal, open the bot application → **Bot** and enable
   **Server Members Intent**. The join welcome depends on it; without it Discord
   rejects the login.
3. `npm install`
4. `npm start` (or `bun run index.js`)

The bot logs in, posts the verification announcement to `VERIFY_CHANNEL_ID`,
sends a congrats message to `WELCOME_CHANNEL_ID` on every `guildMemberAdd`, and
stays running. The actual verification and role grant happen in the web app
(`/verify/callback`), not in this bot.

## Standalone welcome script

`welcome.js` can run by itself with `node welcome.js` to handle only the join
welcomes. `index.js` already registers the same handler, so run only one of
them to avoid sending duplicate welcome messages.

## Note

The web flow (`/verify/start` and `/verify/callback`) runs as Cloudflare Pages
functions with `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, and
`DISCORD_CLIENT_ID` set as secrets. It requests only the `identify` scope, signs
the OAuth `state` with HMAC and binds it to an HttpOnly cookie with a 10-minute
expiry. When granting the role it keeps the member's existing roles and is
idempotent for members who already have it. Optional overrides:
`DISCORD_GUILD_ID`, `DISCORD_VERIFIED_ROLE_ID`, and `DISCORD_INVITE_URL`.

## Deploy 24/7 for free (Bot-Hosting.net)

The bot can run continuously on the free Bot-Hosting.net plan (no card required).
The free plan needs a manual renewal in the browser every 4 days and has no uptime
guarantee. See [DEPLOY_BOT_HOSTING.md](DEPLOY_BOT_HOSTING.md) for the full setup,
environment variables, first data upload and the update workflow with the
Bot-Hosting CLI.
