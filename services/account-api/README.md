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
  server-side). Google activo; Discord preparado y deshabilitado hasta que tenga
  credenciales.
- `POST /auth/confirm` — confirma el enlace de cuenta cuando el email no se puede
  vincular automáticamente.
- `POST /auth/logout`, `GET /auth/me` — sesión.
- `/devices*`, `/sessions*` — dispositivos y sincronización de sesiones (Bearer).

## Esquema

Migraciones en `migrations/`. `0001_init.sql` (usuarios, sesiones, dispositivos,
transcripciones) y `0003_oauth.sql` (verificación de email + cuentas OAuth + state
/ pending de confirmación). Las cuentas OAuth-only guardan un `password_hash` de un
secreto aleatorio no usable, para no rehacer la tabla ni romper claves foráneas.

## Desarrollo

```bash
bun run dev              # wrangler dev --env dev
bun run db:migrate:dev   # aplicar migraciones remotas (dev)
bun run db:migrate:production
bun run deploy           # wrangler deploy
bun test
bun run typecheck
```
