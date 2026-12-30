# Desplegar el bot 24/7 gratis en Bot-Hosting.net

Servicio recomendado: **Bot-Hosting.net**, plan **Free**.
No pide tarjeta. El bot corre en un contenedor Node.js con auto-reinicio.

## Límites y condiciones del plan Free

- 256 MB de RAM, 25% de CPU, 512 MB de disco y 1 deployment.
- Backups cada hora, con 24 horas de historial.
- **Renovación manual cada 4 días** en el panel: `Billing` → `Renew free plan` → pasar la comprobación anti-bots → `Renew for 4 days`.
- La renovación no se puede automatizar. Debe hacerla una persona desde su navegador.
- Si no renuevas: el deployment se suspende al vencer la fecha. Tienes 3 días de gracia para renovar. Si pasan, se borra (queda un backup restaurable durante 30 días).
- El plan Free no garantiza uptime: Bot-Hosting puede mover o reiniciar el deployment sin aviso.

Documentación oficial: <https://bot-hosting.net/docs/billing/free-plan>,
<https://bot-hosting.net/docs/guides/renew-free-subscription> y
<https://bot-hosting.net/docs/developer/cli>.

## 1. Crear la cuenta y el deployment

1. Entra en <https://bot-hosting.net> y crea la cuenta (Discord, GitHub o correo).
2. Crea un deployment: **Application** → runtime **Node.js 24**.
3. Nombre sugerido: `craftcode-verify-bot`.
4. Recursos: 256 MB de RAM, 25% de CPU, 512 MB de disco.
5. No conectes el repositorio de GitHub. El bot vive en `verify-bot/`, dentro de un monorepo; es más seguro subirlo con la CLI desde esa carpeta.
6. Entry file: `index.js`. El comando de inicio puede ser `npm start`.

## 2. Variables de entorno

En el deployment, pestaña **Environment**, agrega las variables de
`verify-bot/.env`. Marca **Secret** en los tokens.

- `DISCORD_BOT_TOKEN` (obligatoria, secreta)
- `DISCORD_CLIENT_ID`
- `VERIFY_CHANNEL_ID`
- `WELCOME_CHANNEL_ID`
- `VERIFY_URL`
- `WEBSITE_URL`
- `BOT_LEVELS_TOKEN` (secreta)
- `CRAFTCODE_API_URL`

No subas el archivo `.env` al host. En Bot-Hosting las variables del panel ya
están en `process.env`; no hace falta el archivo.

También confirma en el Discord Developer Portal que el bot tiene activado
**Server Members Intent** (ya está activado en la configuración actual).

## 3. Subir el código con la CLI

En tu PC, dentro de `verify-bot/`:

```bash
npx --yes bot-hosting login
npx --yes bot-hosting link <DEPLOYMENT_ID>
npx --yes bot-hosting deploy --dry-run
npx --yes bot-hosting deploy
```

- La clave para `login` se crea en el deployment: **Files** → **Open in IDE** →
  **Create a key for the CLI** → **Copy key**. La clave se guarda en tu equipo,
  no en el repositorio. No hace falta mandarla por chat.
- `link` guarda el ID del deployment en `verify-bot/.bothosting/` (ignorado por git).
- `deploy --dry-run` debe mostrar los archivos del bot y **no** debe incluir `.env` ni `data/`.
- `deploy` sube solo lo que cambió, instala dependencias al arrancar y reinicia el bot.
- Para ver el arranque: `npx --yes bot-hosting logs -n 100`. Debe aparecer
  `Logged in as <bot> · CraftBot v...`.

## 4. Conservar los niveles actuales

El CLI no sube `data/` (está en `.bothostingignore`) para no pisar el progreso
vivo con una copia vieja de tu PC.

En el primer despliegue:

1. Detén el deployment en el panel.
2. Abre **Files** y sube `verify-bot/data/levels.json` a `/data/levels.json`.
   Si existe `verify-bot/data/warnings.json`, súbelo también a `/data/`.
3. Inicia el deployment con **Start**.

El bot crea `data/` y escribe ahí sus niveles y advertencias. Los backups del
plan Free se hacen cada hora.

## 5. Renovación cada 4 días

Entra en el panel → **Billing** → **Renew free plan** → completa la comprobación
anti-bots → **Renew for 4 days**. Repítelo cada 4 días. Si no lo haces, el bot
se suspende y puede borrarse tras 3 días de gracia.

## 6. Actualizaciones futuras

Con la CLI ya autenticada en este PC y el deployment vinculado, para actualizar:

```bash
cd verify-bot
npx --yes bot-hosting deploy --dry-run
npx --yes bot-hosting deploy
```

Sube solo los archivos cambiados y reinicia. No toca `.env`, variables del panel
ni `data/`. No hace falta hacer commit ni push para actualizar el bot.
