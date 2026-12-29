# CraftAuth API · Craft Company

Key auth para proyectos: credenciales por proyecto, licencias con activaciones y usuarios
finales con sesiones. Cloudflare Worker + D1 (mismo patrón que `services/account-api`).
Es la API que usa la página `/craftauth` de `services/craftcode-website`.

## Modelo

- **Cuenta de desarrollador (owner)**: correo y contraseña (PBKDF2-SHA256). Sesión con token
  `ca_…` enviado como `Authorization: Bearer`.
- **Proyecto**: lleva una clave pública `pk_live_…` (para apps/webs) y una clave secreta
  `sk_live_…` (solo servidor). La secreta se guarda como hash SHA-256 y se muestra una única
  vez al crear el proyecto o rotarla.
- **Licencia**: clave `CA-XXXX-XXXX-XXXX-XXXX`, con `plan`, `status` (`active`/`revoked`),
  `max_activations` (0 = sin límite), `expires_at` opcional y `note`. Las activaciones se
  guardan por `device_id`.
- **Usuario final**: por proyecto (correo, contraseña PBKDF2, `banned`). Sesión con token
  `cau_…` enviado como `Authorization: Bearer`.

Los límites de intentos se guardan en la tabla `rate_limits` de D1.

## Endpoints

### Panel del desarrollador (`Bearer ca_…`)

- `POST /v1/auth/register`, `POST /v1/auth/login` → `{ token, token_type, expires_at, account }`
- `POST /v1/auth/logout`, `GET /v1/auth/me`, `POST /v1/auth/password`
- `GET|POST /v1/projects`, `GET|PATCH|DELETE /v1/projects/:id`
- `POST /v1/projects/:id/rotate-secret`
- `GET|POST /v1/projects/:id/licenses`
- `PATCH|DELETE /v1/projects/:id/licenses/:licenseId`
- `GET /v1/projects/:id/licenses/:licenseId/activations`
- `POST /v1/projects/:id/licenses/:licenseId/reset`
- `GET|POST /v1/projects/:id/users`, `PATCH|DELETE /v1/projects/:id/users/:userId`

### API de cliente (`x-api-key: pk_live_…` o `sk_live_…`, o `Bearer`)

- `GET /v1/client/ping`
- `POST /v1/client/register`, `POST /v1/client/login`, `GET /v1/client/me`, `POST /v1/client/logout`
- `POST /v1/client/license/validate`
- `POST /v1/client/license/activate` (cuerpo: `license_key`, `device_id`, `device_name`)
- `POST /v1/client/license/deactivate` (cuerpo: `license_key`, `device_id`)

### API de servidor (`x-api-key: sk_live_…` o `Authorization: Bearer sk_live_…`)

Pensada para que el backend de tu app cree y gestione licencias y usuarios sin exponer la
clave secreta en el cliente. La clave pública `pk_live_…` no sirve aquí (responde 403).

- `GET /v1/server/project` — datos del proyecto y conteos.
- `GET /v1/server/licenses` — lista licencias con filtros (`status`, `q`, `limit`, `offset`).
- `POST /v1/server/licenses` — crea una licencia (`plan`, `max_activations`, `expires_at`, `note`, `prefix`). Cuerpo: `{ license: { id, license_key, plan, status, max_activations, expires_at, note, created_at } }`.
- `PATCH /v1/server/licenses/:id` — cambia `plan`, `status`, `max_activations`, `expires_at` o `note`.
- `DELETE /v1/server/licenses/:id` — elimina la licencia y sus activaciones.
- `GET /v1/server/licenses/:id/activations` — lista las activaciones por `device_id`.
- `POST /v1/server/licenses/:id/reset` — borra todas las activaciones (`{ ok: true, deactivated }`).
- `GET /v1/server/users` — lista usuarios finales (`q`, `limit`, `offset`).
- `POST /v1/server/users` — crea un usuario (`email`, `password`, `banned` opcional); la contraseña se guarda con PBKDF2.
- `PATCH /v1/server/users/:id` — cambia `password` o `banned`.
- `DELETE /v1/server/users/:id` — elimina el usuario y sus sesiones.

Todos los endpoints de servidor responden con CORS abierto para `Authorization` y `x-api-key`.

## SDK y guía paso a paso

La guía completa para conectar una app está en [`sdk/README.md`](sdk/README.md): crear cuenta,
proyecto, licencias y usuarios, y usar el SDK en cada lenguaje.

| Lenguaje | Archivo | Notas |
| --- | --- | --- |
| JavaScript / Node | `sdk/javascript/craftauth.mjs` | Sin dependencias (`fetch`), ESM; Node 18+, Bun, Deno y navegador |
| C# | `sdk/csharp/CraftAuth.cs` | Un solo archivo, .NET 6+ |
| C++ | `sdk/cpp/craftauth.hpp` | Header-only, C++17, requiere `libcurl` |
| Python | `sdk/python/craftauth.py` | Solo biblioteca estándar, Python 3.8+ |

Los SDK también están publicados en el repositorio [`MEMECRAFT12126/CraftAuth`](https://github.com/MEMECRAFT12126/CraftAuth). Cada carpeta incluye un `example` funcional y la copia pública se sirve desde la web en
`https://craftcode-website.pages.dev/sdk/craftauth/…` (sección «SDK y guía paso a paso» de
`/craftauth`). Al cambiar un SDK, cópialo a `services/craftcode-website/public/sdk/craftauth/`.

`GET /health` responde sin autenticación.

## Desarrollo local

```bash
cd services/craftauth-api
npx wrangler d1 migrations apply craftauth-db --local
npx wrangler dev --local --ip 127.0.0.1 --port 8788
bun test
bun run typecheck:tsc
```

En la web, la URL de la API se configura con `CRAFTCODE_CRAFTAUTH_API_URL` (por defecto
`https://craftauth-api-production.bddjf00.workers.dev`).

## Producción

Desplegado en la cuenta de Cloudflare `4a83a7fcb8671a06b5ce1d4632db1cf9`:

- API: `https://craftauth-api-production.bddjf00.workers.dev` (Worker `craftauth-api-production`).
- D1 producción: `craftauth-db-production` (`7f4ebc91-eff8-48d2-aeea-e8988ba7532f`).
- D1 dev: `craftauth-db-dev` (`9365e073-fd1c-4dea-a025-af042beb4883`).
- Migración aplicada: `0001_init.sql`.

Comandos usados (repetir si se cambia el Worker):

```bash
cd services/craftauth-api
CI=true bun run db:migrate:production
CI=true bun run db:migrate:dev
CI=true npx wrangler deploy --env production
```

El panel `/craftauth` de la web usa por defecto la URL de producción; en desarrollo local se
puede apuntar a `http://127.0.0.1:8788` con `CRAFTCODE_CRAFTAUTH_API_URL`.

## Verificación rápida

```bash
curl https://craftauth-api-production.bddjf00.workers.dev/health
curl -i -X OPTIONS https://craftauth-api-production.bddjf00.workers.dev/v1/server/licenses \
  -H "Origin: https://craftcode-website.pages.dev" \
  -H "Access-Control-Request-Method: PATCH" \
  -H "Access-Control-Request-Headers: x-api-key,content-type"
```
