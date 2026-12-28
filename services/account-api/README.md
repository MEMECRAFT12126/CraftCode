# CraftCode Account API

Autenticación, registro de dispositivos y sincronización de solo lectura de
sesiones (Cloudflare Workers + D1). Es el backend del dashboard de CraftCode.

## ⚠️ Seguridad: credenciales OAuth (LEER ANTES DE GUARDAR CUALQUIER COSA)

Este proyecto **no debe contener secretos** en el repositorio.

- El **Client Secret de Google** (y cualquier otro secreto de proveedor OAuth) **nunca** se
  commitea, se sube a un repo público, se pega en archivos del proyecto, ni se sube a
  CI/CD. Se guarda como **secret del Worker en Cloudflare** con:
  `wrangler secret put OAUTH_GOOGLE_CLIENT_SECRET --env production` (y `--env dev`).
- El **Client ID** es público por naturaleza, pero igualmente no lo subas al repo: se
  inyecta como secret/variable del Worker (`wrangler secret put OAUTH_GOOGLE_CLIENT_ID`
  o `wrangler var put`), nunca en `wrangler.jsonc` ni en archivos versionados.
- Los valores de entorno reales viven solo en Cloudflare (secrets/variables del
  Worker), nunca en este repositorio.
- Si una credencial se filtra (commit, log, captura), **rótala de inmediato** en Google
  Cloud Console y vuelve a subirla como secret.

Los únicos valores que sí aparecen en `wrangler.jsonc` son no secretos y
placeholders (`STAGE`, `TOKEN_TTL_SECONDS`, `APP_ORIGIN`). Las credenciales OAuth
son secrets de Cloudflare, fuera del repo.

Ver `GOOGLE_OAUTH_SETUP.md` para los pasos de configuración (Google Cloud,
Cloudflare, migración D1, deploy).

## Endpoints de auth

- `POST /auth/register`, `POST /auth/login` — email/contraseña.
- `GET /auth/providers` — proveedores OAuth habilitados (según secrets configurados).
- `GET /auth/:provider/start`, `GET /auth/:provider/callback` — flujo OAuth (code flow
  server-side). Google y Discord activos. Al entrar con Discord, la cuenta queda
  vinculada y, si el miembro está en el servidor de CraftCode y el Worker tiene
  `DISCORD_BOT_TOKEN`, se le concede el rol `Verificado` automáticamente
  (`DISCORD_GUILD_ID` y `DISCORD_VERIFIED_ROLE_ID` como variables).
- `POST /auth/confirm` — confirma el enlace de cuenta cuando el email no se puede
  vincular automáticamente.
- `POST /auth/logout`, `GET /auth/me` (incluye `providers` vinculados) — sesión.
- `/auth/sessions*`, `/auth/logout-all`, `/auth/password` — sesiones activas y contraseña.
- `GET /streak`, `POST /streak/checkin` — racha diaria por cuenta (día según la zona
  horaria enviada por el cliente, con `UTC` por defecto).
- `/devices*`, `/sessions*` — dispositivos y sincronización de sesiones (Bearer). `DELETE /sessions` borra todas las sesiones, mensajes y comandos sincronizados del usuario.
- `GET /status` — estado global de la app (público): `{ maintenance, message, updated_at }`.
- `GET /admin/status`, `PUT /admin/status` — panel de administración (Bearer de una cuenta en `ADMIN_EMAILS`). `PUT` acepta `{ maintenance, message }` y activa o quita el modo mantenimiento para todas las versiones y usuarios. Durante el mantenimiento, las rutas que no son `/auth/*`, `/admin/*`, `/status` ni `/health` responden `503` con `code: "maintenance"`.

## Esquema

Migraciones en `migrations/`. `0001_init.sql` (usuarios, sesiones, dispositivos,
transcripciones), `0003_oauth.sql` (verificación de email + cuentas OAuth + state
/ pending de confirmación), `0004_streak.sql` (días de racha), `0005_auth_security.sql`
(sesiones con dispositivo y límite de intentos) y `0006_session_commands.sql`
(mensajes del panel a la app). Las cuentas OAuth-only guardan un `password_hash` de un
secreto aleatorio no usable, para no rehacer la tabla ni romper claves foráneas.

## Secretos de verificación

- `DISCORD_BOT_TOKEN` — secret del Worker (`wrangler secret put DISCORD_BOT_TOKEN --env production`).
  Si falta, el inicio de sesión con Discord sigue funcionando pero no concede el rol.
- `DISCORD_GUILD_ID` y `DISCORD_VERIFIED_ROLE_ID` — variables no secretas en `wrangler.jsonc`.

## Desarrollo

```bash
bun run dev              # wrangler dev --env dev
bun run db:migrate:dev   # aplicar migraciones remotas (dev)
bun run db:migrate:production
bun run deploy           # wrangler deploy
bun test
bun run typecheck
```
