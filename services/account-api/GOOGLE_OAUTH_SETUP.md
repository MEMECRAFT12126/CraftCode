# Configuración de OAuth (Google y Discord)

Prerrequisito: el código de OAuth ya está implementado y commiteado
(`services/account-api/src/oauth.ts`, migración `0003_oauth.sql`, endpoints
`/auth/:provider/start`, `/auth/:provider/callback`, `/auth/confirm`, `/auth/providers`).
Lo que falta es desplegar y crear las credenciales en Google Cloud / Cloudflare.

Este documento asume el Worker `craftcode-account-api` (vars en
`services/account-api/wrangler.jsonc`). Ajusta `<SUBDOMAIN>` y los dominios a tus
valores reales.

---

## 1. Crear el OAuth Client en Google Cloud Console

1. Entra a https://console.cloud.google.com y crea (o selecciona) un proyecto.
2. "APIs y servicios" → "Biblioteca" → habilita **Google+ / OpenAPI** no hace falta;
   lo importante es ir a "Credenciales" → "Crear credenciales" → "ID de cliente OAuth".
3. Tipo de aplicación: **Aplicación web**.
4. "Orígenes de JavaScript autorizados": **deja vacío** (flujo server-side, no hace falta).
5. "URIs de redirección autorizados" — añade EXACTAMENTE (sin barra final extra),
   para prod y dev por separado si despliegas ambos:
   ```
   https://craftcode-account-api-production.<SUBDOMAIN>.workers.dev/auth/google/callback
   https://craftcode-account-api-dev.<SUBDOMAIN>.workers.dev/auth/google/callback
   ```
   `<SUBDOMAIN>` es el subdominio de workers.dev de tu cuenta Cloudflare (verás la URL
   del Worker tras desplegar o en el dashboard de Cloudflare → Workers → tu worker).
6. Crea el cliente y copia:
   - **Client ID** → variable `OAUTH_GOOGLE_CLIENT_ID`
   - **Client secret** → secret `OAUTH_GOOGLE_CLIENT_SECRET`

## 2. Configurar variables/secrets del Worker (Cloudflare)

Desde `services/account-api/`:

```bash
# secret (te pide el valor; no se guarda en el repo)
wrangler secret put OAUTH_GOOGLE_CLIENT_ID --env production
wrangler secret put OAUTH_GOOGLE_CLIENT_SECRET --env production
wrangler secret put OAUTH_GOOGLE_CLIENT_ID --env dev
wrangler secret put OAUTH_GOOGLE_CLIENT_SECRET --env dev

# APP_ORIGIN ya está en wrangler.jsonc; no se guarda aquí.

# ídem para --env dev si desplegas dev
```

- `OAUTH_GOOGLE_CLIENT_ID` = el Client ID que copiaste.
- `APP_ORIGIN` = origen **real** donde se sirve `dashboard.html` (ej.
  `https://craftcode-website.pages.dev` o tu dominio custom). En `wrangler.jsonc`
  ya apunta a `https://craftcode-website.pages.dev`.
- El secret NUNCA va en `wrangler.jsonc`.

## 3. Migración D1 (una vez por entorno)

```bash
wrangler d1 migrations apply craftcode-account-api-production --env production --remote
wrangler d1 migrations apply craftcode-account-api-dev --env dev --remote
```

Aplica `0003_oauth.sql` (crea `oauth_accounts`, `oauth_states`, `oauth_pending` y
añade `users.email_verified`).

## 4. Desplegar

```bash
wrangler deploy --env production
wrangler deploy --env dev
```

Tras el deploy, la URL del Worker (para el redirect URI del paso 1) es:
`https://craftcode-account-api-production.<SUBDOMAIN>.workers.dev`.

## 5. Verificar

- `GET https://<worker>/auth/providers` debe devolver `{"providers":[{"id":"google","name":"Google"}]}`
  (si devuelve `[]`, falta `OAUTH_GOOGLE_CLIENT_ID`).
- En el dashboard, el botón "Iniciar con Google" debe aparecer y redirigir a Google.
- Al completar el consentimiento, vuelve a `/dashboard.html#auth=<token>` y entra.

## 6. Discord (opcional)

1. Discord Developer Portal → tu aplicación → **OAuth2** → *URIs de redirección
   autorizados*. Añade exactamente:
   ```
   https://craftcode-account-api-production.bddjf00.workers.dev/auth/discord/callback
   https://craftcode-account-api-dev.bddjf00.workers.dev/auth/discord/callback
   ```
2. Copia el **Client ID** y el **Client Secret** de la misma app.
3. Desde `services/account-api/`:
   ```bash
   wrangler secret put OAUTH_DISCORD_CLIENT_ID --env production
   wrangler secret put OAUTH_DISCORD_CLIENT_SECRET --env production
   wrangler secret put OAUTH_DISCORD_CLIENT_ID --env dev
   wrangler secret put OAUTH_DISCORD_CLIENT_SECRET --env dev
   ```
4. El proveedor aparece en `/auth/providers` solo cuando están definidos **el ID y
   el secret**. El scope solicitado es `identify email`.
5. Si reinicias el secret en el portal de Discord, actualiza también el secret del
   flujo de verificación en Pages, o dejará de funcionar:
   ```bash
   wrangler pages secret put DISCORD_CLIENT_SECRET --project-name craftcode-website
   ```

## Notas

- Discord queda preparado pero inactivo: se habilita solo con
  `OAUTH_DISCORD_CLIENT_ID` **y** `OAUTH_DISCORD_CLIENT_SECRET` más su redirect URI.
- Los usuarios email/contraseña ya existentes tienen `email_verified=0`, así que su
  primer enlace con Google pedirá confirmación (según la regla del plan). Para
  auto-enlace inmediato habría que verificar emails de usuarios de contraseña.
- El token OAuth se devuelve al frontend por fragmento de URL (`#auth=`), no en query.
