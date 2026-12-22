# Plan: Inicios de sesión OAuth (Google, Discord, etc.) en la web de CraftCode

**Objetivo:** Añadir al dashboard de CraftCode (`services/craftcode-website`) formas de login además de email/contraseña: Google, Discord y otros proveedores OAuth.

**Servicios involucrados:**
- `services/account-api` (Cloudflare Worker + D1) — autenticación
- `services/craftcode-website` (dashboard SPA) — interfaz de login

**Estado actual:** Solo email/contraseña (`/auth/register`, `/auth/login` en `services/account-api/src/index.ts`). Tabla `users` con `password_hash` obligatorio.

---

## Arquitectura propuesta

### 1. D1 — tabla `oauth_accounts`
Migración nueva (`0003_oauth_accounts.sql`):
```sql
CREATE TABLE oauth_accounts (
  provider TEXT NOT NULL,            -- 'google' | 'discord' | ...
  provider_user_id TEXT NOT NULL,    -- ID del usuario en el proveedor
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_user_id)
);
CREATE INDEX oauth_accounts_user ON oauth_accounts(user_id);
```

Opción alternativa: hacer `password_hash` nullable y añadir `provider`/`provider_id` a `users`. La tabla separada es más limpia (permite múltiples cuentas enlazadas por usuario).

### 2. account-api — endpoints OAuth
- `GET /auth/:provider/start` → redirige al proveedor con `state` (CSRF) y `redirect_uri`
- `GET /auth/:provider/callback?code&state` → intercambia `code` por token (server-side con client secret), obtiene perfil (email, id), busca/enlaza/crea usuario, emite sesión Bearer

Configuración por proveedor vía vars/secrets de wrangler:
- `OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GOOGLE_CLIENT_SECRET`
- `OAUTH_DISCORD_CLIENT_ID`, `OAUTH_DISCORD_CLIENT_SECRET`
- (genérico: mapa proveedor → autorize/token/userinfo URLs, scopes)

Flujo de enlace:
1. Si el email del proveedor existe en `users` (con password), enlaza la cuenta OAuth a ese usuario y emite sesión (opcional: confirmación por email si se quiere evitar unión automática).
2. Si no existe, crea usuario sin password (password_hash nullable o cuenta OAuth-only).

### 3. Dashboard UI (`dashboard.html` + `dashboard.js`)
- Botones "Iniciar con Google", "Iniciar con Discord" (y otros) que redirigen a `/auth/:provider/start` del account-api.
- Mantener el flujo email/contraseña actual.
- Al volver del callback, el worker ya emitió el token Bearer; el dashboard lo guarda (como hoy) y entra.

### 4. Credenciales que el usuario debe configurar (no las invento yo)
- Google: crear OAuth Client en Google Cloud Console, URI de callback = `https://<account-api>/auth/google/callback`
- Discord: crear Application en Discord Developer Portal, redirect URI = `https://<account-api>/auth/discord/callback`
- Definir como `secrets` en wrangler (`wrangler secret put OAUTH_GOOGLE_CLIENT_SECRET` etc.), y `vars` para client IDs o también secrets.

---

## Tareas

1. [ ] Migración `0003_oauth_accounts.sql` (tabla oauth_accounts + índice)
2. [ ] `account-api`: lógica OAuth genérica (start/callback) + mapa de proveedores; endpoints `/auth/:provider/start` y `/auth/:provider/callback`
3. [ ] `account-api`: enlace/creación de usuario al recibir el perfil; emisión de sesión Bearer
4. [ ] `wrangler.jsonc`: vars/secrets placeholders para client IDs (los secrets se ponen con `wrangler secret put`)
5. [ ] `dashboard.html`: añadir botones de proveedores OAuth en el login
6. [ ] `dashboard.js`: manejar el flujo (redirect, y al volver leer token si el worker lo devuelve; hoy el dashboard guarda el token del login directo — revisar cómo devuelve el callback)
7. [ ] Tests: unit tests del intercambio (mock del proveedor) y del enlace de cuenta
8. [ ] Documentar pasos para configurar cada proveedor (Google Cloud, Discord Portal) y `wrangler secret put`
9. [ ] Rebuild/despliegue del account-api y el website

---

## Decisiones / open questions

- **Enlace automático por email:** ¿unimos la cuenta OAuth a un usuario email/contraseña existente con el mismo email, o obligamos a confirmación? (Recomendado: enlace automático solo si no hay ambigüedad, con email verificado del proveedor.)
- **Proveedores iniciales:** empezar con Google + Discord (los que pide el usuario); el código es genérico para añadir más.
- **Usuario sin contraseña:** si un usuario solo OAuth, `password_hash` debe ser opcional → requiere ajustar el schema/login existente (hacer `password_hash` nullable y permitir login OAuth-only).

---

## Riesgos

- Requiere credenciales OAuth reales (client ID/secret) del usuario; sin ellas los botones no funcionarán en producción.
- Cloudflare Workers: `fetch` al proveedor y `redirect` son soportados; el callback debe ser GET.
- Enlace de cuentas por email tiene riesgo de unión indebida; mitigar con email verificado del proveedor.
- Migración de D1: `password_hash` nullable o tabla separada (evita romper login existente).

---

## Criterios de aceptación

- Un usuario puede iniciar sesión con Google y con Discord en el dashboard.
- El callback emite una sesión Bearer y el dashboard entra a la app.
- Un usuario email/contraseña existente puede enlazar su cuenta OAuth (o crearse nuevo si no existe).
- Tests pasan para el intercambio y el enlace.
- Documentación de configuración de credenciales incluida.
