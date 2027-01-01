# CraftAuth SDK · Guía paso a paso

CraftAuth es el servicio de **auth con claves, licencias y usuarios** de **Craft Company**, la empresa detrás de CraftCode. Con CraftAuth puedes:

- Crear **credenciales** para tu proyecto: una clave pública `pk_live_…` y una clave secreta `sk_live_…`.
- Emitir **licencias** `CA-XXXX-XXXX-XXXX-XXXX` con plan, caducidad y límite de dispositivos.
- Crear y gestionar **usuarios con contraseña** (registro, inicio de sesión, bloqueo y cierre de sesión).
- Añadir todo esto a tu app con los SDK de **JavaScript, C#, C++, Python, PHP, Go, Java y Ruby** (o llamando a la API HTTP directamente).

Esta guía explica, paso a paso, cómo conectar tu app a CraftAuth.

---

## Archivos del SDK

Los archivos también están publicados en GitHub: [`MEMECRAFT12126/CraftAuth`](https://github.com/MEMECRAFT12126/CraftAuth).

| Lenguaje | Archivo principal | Ejemplo | Requisitos |
| --- | --- | --- | --- |
| JavaScript | [`javascript/craftauth.mjs`](javascript/craftauth.mjs) | [`javascript/example.mjs`](javascript/example.mjs) | Navegador moderno, Node.js 18+, Bun o Deno (usa `fetch`, sin dependencias) |
| C# | [`csharp/CraftAuth.cs`](csharp/CraftAuth.cs) | [`csharp/Example.cs`](csharp/Example.cs) | .NET 6 o posterior (un solo archivo, sin paquetes externos) |
| C++ | [`cpp/craftauth.hpp`](cpp/craftauth.hpp) | [`cpp/example.cpp`](cpp/example.cpp) | C++17 y `libcurl` (un solo archivo de cabecera) |
| Python | [`python/craftauth.py`](python/craftauth.py) | [`python/example.py`](python/example.py) | Python 3.8+ (solo librería estándar) |
| PHP | [`php/CraftAuth.php`](php/CraftAuth.php) | [`php/example.php`](php/example.php) | PHP 8.0+ con extensión `curl` (un solo archivo) |
| Go | [`go/craftauth.go`](go/craftauth.go) | [`go/example.go`](go/example.go) | Go 1.18+ (solo biblioteca estándar) |
| Java | [`java/CraftAuth.java`](java/CraftAuth.java) | [`java/Example.java`](java/Example.java) | Java 11+ (`java.net.http`, sin dependencias) |
| Ruby | [`ruby/craftauth.rb`](ruby/craftauth.rb) | [`ruby/example.rb`](ruby/example.rb) | Ruby 2.7+ (solo librería estándar) |

También puedes descargarlos desde la web:

- `https://craftcode-website.pages.dev/sdk/craftauth/README.md`
- `https://craftcode-website.pages.dev/sdk/craftauth/javascript/craftauth.mjs`
- `https://craftcode-website.pages.dev/sdk/craftauth/csharp/CraftAuth.cs`
- `https://craftcode-website.pages.dev/sdk/craftauth/cpp/craftauth.hpp`
- `https://craftcode-website.pages.dev/sdk/craftauth/python/craftauth.py`
- `https://craftcode-website.pages.dev/sdk/craftauth/php/CraftAuth.php`
- `https://craftcode-website.pages.dev/sdk/craftauth/go/craftauth.go`
- `https://craftcode-website.pages.dev/sdk/craftauth/java/CraftAuth.java`
- `https://craftcode-website.pages.dev/sdk/craftauth/ruby/craftauth.rb`

> **Regla de oro:** la clave pública `pk_live_…` puede ir en tu app o web. La clave secreta `sk_live_…` **solo** puede vivir en tu servidor. Nunca la escribas en una app de escritorio, un móvil, una web pública ni un repositorio.

---

## Paso 1 · Crea tu cuenta y tu proyecto

1. Entra en el panel de CraftAuth: **https://craftcode-website.pages.dev/craftauth**
2. Pulsa **Crear cuenta** y regístrate con tu correo y una contraseña (mínimo 8 caracteres, con al menos una letra y un número).
3. En **Proyectos**, escribe el nombre de tu app (por ejemplo `Mi App`) y pulsa **Crear proyecto**.
4. CraftAuth te muestra dos claves:
   - **Clave pública** `pk_live_…`: va en tu app o web. Se puede ver siempre en el panel.
   - **Clave secreta** `sk_live_…`: se muestra **una sola vez**. Cópiala y guárdala en un lugar seguro (variables de entorno o gestor de secretos de tu servidor).
5. Pulsa **Ya la he guardado**. Si algún día se te pierde o se filtra, usa **Rotar clave secreta** en el panel: la anterior deja de funcionar y se genera una nueva.

Anota también la URL base de la API:

```
https://craftauth-api-production.bddjf00.workers.dev
```

---

## Paso 2 · Crea licencias y usuarios desde el panel

En el panel de tu proyecto tienes tres pestañas:

### Licencias

- **Plan**: texto libre para organizarte (`standard`, `pro`, `lifetime`, el que quieras).
- **Clasificación**: categoría de la licencia para filtrar y organizar: `standard`, `trial`, `pro`, `enterprise`, `lifetime`, `subscription`, `education`, `internal` o `beta`.
- **Activaciones máx.**: cuántos dispositivos pueden activar la licencia a la vez. Usa `0` para no poner límite.
- **Caduca**: fecha opcional. Al llegar a esa fecha la licencia deja de ser válida.
- **Cantidad**: de 1 a 100 licencias en una sola vez.
- **Nota**: opcional (cliente, pedido, etc.).

Cada licencia tiene el formato `CA-XXXX-XXXX-XXXX-XXXX`. Las acciones disponibles son:

- **Copiar** la clave.
- **Revocar** / **Reactivar**.
- **Reiniciar**: libera todas las activaciones para que la licencia se pueda usar en otros dispositivos.
- **Eliminar**: borra la licencia y sus activaciones.

### Usuarios

- **Correo**, **contraseña** (mínimo 8 caracteres, con letra y número) y **nombre** opcional.
- Puedes **Bloquear** a un usuario (se cierran sus sesiones y no podrá entrar) o **Eliminarlo**.

### Integración

Muestra ejemplos listos para copiar con la URL base y tu clave pública. La API se puede usar desde cualquier lenguaje; los SDK son comodidad.

---

## Paso 3 · Descarga los archivos

Copia la carpeta del lenguaje que uses dentro de tu proyecto. Por ejemplo:

```
mi-app/
  sdk/
    javascript/craftauth.mjs
    o csharp/CraftAuth.cs
    o cpp/craftauth.hpp
    o python/craftauth.py
    o php/CraftAuth.php
    o go/craftauth.go
    o java/CraftAuth.java
    o ruby/craftauth.rb
```

Cada ejemplo (`example.mjs`, `Example.cs`, `example.cpp`, `example.py`, `example.php`, `example.go`, `Example.java`, `example.rb`) es un archivo aparte que puedes usar como plantilla.

---

## Paso 4 · Conecta tu app (cliente)

En tu app usa la **clave pública** `pk_live_…`. El SDK crea la conexión y añade la cabecera `x-api-key` por ti.

### JavaScript

```js
import { CraftAuth } from "./craftauth.mjs"

const auth = new CraftAuth({
  apiUrl: "https://craftauth-api-production.bddjf00.workers.dev",
  apiKey: "pk_live_TU_CLAVE_PUBLICA",
})

// Comprobar la conexión
console.log(await auth.ping())
```

En el navegador, sube `craftauth.mjs` a tu web y cárgalo con `<script type="module">`. En Node.js 18+ funciona directamente con `import`.

### C#

1. Copia `CraftAuth.cs` a tu proyecto (con `using CraftAuth;` ya puedes usar la clase).
2. Crea el cliente:

```csharp
using CraftAuth;

using var auth = new CraftAuthClient(
    "https://craftauth-api-production.bddjf00.workers.dev",
    "pk_live_TU_CLAVE_PUBLICA");

bool ok = await auth.PingAsync();
Console.WriteLine(ok ? "Conectado" : "Error de conexión");
```

### C++

1. Copia `craftauth.hpp` a tu proyecto.
2. Instala `libcurl` (en Linux/macOS suele estar disponible; en Windows con vcpkg: `vcpkg install curl:x64-windows`).
3. Compila enlazando `libcurl` (`g++ -std=c++17 tu_app.cpp -lcurl`).
4. Crea el cliente:

```cpp
#include "craftauth.hpp"

craftauth::Client auth(
    "https://craftauth-api-production.bddjf00.workers.dev",
    "pk_live_TU_CLAVE_PUBLICA");

craftauth::Json ping = auth.ping();
std::cout << (ping["ok"].asBool() ? "Conectado" : "Error") << "\n";
```

### Python

```python
from craftauth import CraftAuth

auth = CraftAuth(
    api_key="pk_live_TU_CLAVE_PUBLICA",
    api_url="https://craftauth-api-production.bddjf00.workers.dev",
)
print(auth.ping())
```

---

## Paso 5 · Licencias en tu app

El flujo típico de una app con licencia es:

1. El usuario introduce su clave `CA-XXXX-XXXX-XXXX-XXXX`.
2. **Valida** la licencia. Si es válida, guárdala y deja usar la app.
3. Si quieres limitar dispositivos, **activa** la licencia con un identificador estable del equipo (por ejemplo el UUID de la máquina o un hash del hardware).
4. Al desinstalar o cerrar sesión, puedes **desactivar** para liberar el cupo.
5. En cada arranque, vuelve a **validar** para detectar si la licencia fue revocada o caducó.

### JavaScript

```js
// Validar sin activar
const check = await auth.validateLicense({ licenseKey, deviceId })
if (!check.valid) {
  // check.reason: "not_found" | "revoked" | "expired"
  console.log("Licencia no válida:", check.reason)
}

// Activar en este dispositivo (device_id es libre; usa uno estable por equipo)
const activated = await auth.activateLicense({
  licenseKey,
  deviceId: "mi-equipo-123",
  deviceName: "PC de casa",
})
console.log("Activaciones usadas:", activated.license.activations)

// Liberar el dispositivo
await auth.deactivateLicense({ licenseKey, deviceId: "mi-equipo-123" })
```

Si el límite de activaciones está lleno, `activateLicense` lanza `CraftAuthError` con `status: 409` y `code: "activation_limit"`.

### C#

```csharp
try
{
    var check = await auth.ValidateLicenseAsync(licenseKey, deviceId);
    if (!check.Valid)
    {
        Console.WriteLine("Licencia no válida: " + check.Reason);
    }

    var activated = await auth.ActivateLicenseAsync(licenseKey, "mi-equipo-123", "PC de casa");
    Console.WriteLine("Activaciones usadas: " + activated.License?.Activations);

    await auth.DeactivateLicenseAsync(licenseKey, "mi-equipo-123");
}
catch (CraftAuthException error)
{
    Console.WriteLine($"{error.Code}: {error.Message}"); // activation_limit, license_revoked, license_expired...
}
```

### C++

```cpp
try {
    craftauth::Json check = auth.validateLicense(licenseKey, "mi-equipo-123");
    if (!check["valid"].asBool()) {
        std::cout << "No válida: " << check["reason"].asString() << "\n";
    }

    craftauth::Json activated = auth.activateLicense(licenseKey, "mi-equipo-123", "PC de casa");
    std::cout << "Activaciones usadas: " << activated["license"]["activations"].asInt() << "\n";

    auth.deactivateLicense(licenseKey, "mi-equipo-123");
} catch (const craftauth::Error& error) {
    std::cerr << error.status << " " << error.code << " " << error.what() << "\n";
}
```

### Python

```python
from craftauth import CraftAuthError

try:
    check = auth.validate_license(license_key, device_id="mi-equipo-123")
    if not check["valid"]:
        print("No válida:", check.get("reason"))

    activated = auth.activate_license(license_key, device_id="mi-equipo-123", device_name="PC de casa")
    print("Activaciones usadas:", activated["license"]["activations"])

    auth.deactivate_license(license_key, device_id="mi-equipo-123")
except CraftAuthError as error:
    print(error.status, error.code, error)
```

### Respuestas de licencia

| Caso | Resultado |
| --- | --- |
| Válida | `{ "valid": true, "license": {...}, "activated": true/false, "activation": {...} }` |
| No existe | `{ "valid": false, "reason": "not_found" }` |
| Revocada | `{ "valid": false, "reason": "revoked", "license": { "id": "...", "plan": "..." } }` |
| Caducada | `{ "valid": false, "reason": "expired", "license": { "id": "...", "plan": "..." } }` |
| Límite de activaciones | Error HTTP `409` con `code: "activation_limit"` |

La clave de licencia se acepta con mayúsculas, minúsculas, espacios o sin guiones (`ca xxxx xxxx xxxx xxxx`). El `device_id` es opcional: si no lo envías, se usa `"default"`.

---

## Paso 6 · Usuarios y contraseñas en tu app

1. **Registro**: el usuario elige correo y contraseña. CraftAuth guarda la contraseña con hash PBKDF2-SHA256 y devuelve un token de sesión `cau_…`.
2. **Login**: devuelve un token nuevo. Guárdalo en tu app (almacenamiento seguro) y envíalo como `Bearer` en las llamadas que lo necesiten.
3. **Me**: obtiene el usuario dueño del token.
4. **Logout**: invalida ese token.

Requisitos de contraseña: mínimo 8 caracteres, al menos una letra y un número. Las contraseñas nunca se guardan en claro ni se devuelven en ninguna respuesta.

### JavaScript

```js
const session = await auth.register({ email, password, name: "Ana" }) // o auth.login({ email, password })
const token = session.token            // "cau_..."
const { user } = await auth.me(token)  // { id, email, name, banned, ... }
await auth.logout(token)
```

### C#

```csharp
var session = await auth.RegisterAsync(email, password, "Ana"); // o LoginAsync(email, password)
var me = await auth.MeAsync(session.Token);
await auth.LogoutAsync(session.Token);
```

### C++

```cpp
craftauth::Json session = auth.registerUser(email, password, "Ana"); // o auth.login(email, password)
std::string token = session["token"].asString();
craftauth::Json me = auth.me(token);
auth.logout(token);
```

### Python

```python
session = auth.register(email, password, name="Ana")  # o auth.login(email, password)
token = session["token"]
me = auth.me(token)
auth.logout(token)
```

Si un usuario está bloqueado, `/v1/client/login` responde `403` con `code: "user_banned"` y sus tokens anteriores dejan de servir.

---

## Paso 7 · Crea licencias y usuarios desde tu servidor

Si vendes licencias o gestionas usuarios desde tu backend (por ejemplo después de un pago), usa la **clave secreta** `sk_live_…`. Estas funciones llaman a `/v1/server/…` y **solo funcionan con la clave secreta**. La clave pública recibe `401 invalid_api_key`, y el SDK también bloquea la llamada si no tiene la secreta.

> En la API HTTP la cabecera es `x-api-key: sk_live_…`. En los SDK se pasa `secretKey` (o se usa directamente la `sk_` como `apiKey`).

### JavaScript

```js
const server = new CraftAuth({ apiUrl: API_URL, apiKey: "sk_live_TU_CLAVE_SECRETA" })

// Crear una licencia para un cliente
const { licenses } = await server.createLicenses({
  plan: "pro",
  maxActivations: 2,
  count: 1,
  expiresAt: Date.now() + 365 * 24 * 60 * 60 * 1000, // opcional (milisegundos)
  note: "Pedido #1042",
})
console.log(licenses[0].key) // CA-XXXX-XXXX-XXXX-XXXX

// Crear un usuario con contraseña
const { user } = await server.createUser({ email: "cliente@correo.com", password: "Password123", name: "Cliente" })

// Más acciones
await server.listLicenses()
await server.revokeLicense(licenses[0].id)
await server.reactivateLicense(licenses[0].id)
await server.resetLicense(licenses[0].id)
await server.listActivations(licenses[0].id)
await server.listUsers()
await server.setUserBanned(user.id, true)
await server.renameUser(user.id, "Nuevo nombre")
await server.deleteUser(user.id)
```

### C#

```csharp
using var server = new CraftAuthClient(ApiUrl, "sk_live_TU_CLAVE_SECRETA");

var licencias = await server.CreateLicensesAsync(plan: "pro", maxActivations: 2, count: 1, note: "Pedido #1042");
Console.WriteLine(licencias[0].Key);

var user = await server.CreateUserAsync("cliente@correo.com", "Password123", "Cliente");
await server.SetUserBannedAsync(user.Id, true);
```

### C++

```cpp
craftauth::Client server(API_URL, "sk_live_TU_CLAVE_SECRETA");
craftauth::Json licencias = server.createLicenses("pro", 2, 1, 0, "Pedido #1042");
std::cout << licencias["licenses"][0]["key"].asString() << "\n";
craftauth::Json user = server.createUser("cliente@correo.com", "Password123", "Cliente");
```

### Python

```python
server = CraftAuth(api_key="sk_live_TU_CLAVE_SECRETA", api_url=API_URL)
licencias = server.create_licenses(plan="pro", max_activaciones=2, count=1, note="Pedido #1042")
user = server.create_user("cliente@correo.com", "Password123", name="Cliente")
```

---

## Paso 8 · Referencia rápida de la API HTTP

URL base: `https://craftauth-api-production.bddjf00.workers.dev`

### Cliente (`x-api-key: pk_live_…` o `sk_live_…`)

| Método y ruta | Qué hace |
| --- | --- |
| `GET /v1/client/ping` | Comprueba la conexión y devuelve el proyecto. |
| `POST /v1/client/register` | Crea un usuario (`email`, `password`, `name` opcional). Devuelve `token` `cau_…`. |
| `POST /v1/client/login` | Inicia sesión (`email`, `password`). Devuelve `token`. |
| `GET /v1/client/me` | Usuario del token (`Authorization: Bearer cau_…`). |
| `POST /v1/client/logout` | Cierra la sesión del token (`Authorization: Bearer cau_…`). |
| `POST /v1/client/license/validate` | Valida una licencia (`license_key`, `device_id` opcional). |
| `POST /v1/client/license/activate` | Activa una licencia (`license_key`, `device_id`, `device_name`). |
| `POST /v1/client/license/deactivate` | Libera una activación (`license_key`, `device_id`). |

### Servidor (`x-api-key: sk_live_…` obligatoria)

| Método y ruta | Qué hace |
| --- | --- |
| `GET /v1/server/project` | Proyecto y contadores. |
| `GET /v1/server/licenses` | Lista licencias. |
| `POST /v1/server/licenses` | Crea licencias (`plan`, `max_activations`, `count`, `expires_at`, `note`). |
| `PATCH /v1/server/licenses/:id` | Modifica `status`, `plan`, `max_activations`, `expires_at` o `note`. |
| `DELETE /v1/server/licenses/:id` | Elimina una licencia. |
| `POST /v1/server/licenses/:id/reset` | Reinicia las activaciones de una licencia. |
| `GET /v1/server/licenses/:id/activations` | Lista las activaciones de una licencia. |
| `GET /v1/server/users` | Lista los usuarios finales. |
| `POST /v1/server/users` | Crea un usuario (`email`, `password`, `name`). |
| `PATCH /v1/server/users/:id` | Bloquea (`banned`) o cambia el nombre (`name`). |
| `DELETE /v1/server/users/:id` | Elimina un usuario y sus sesiones. |

Ejemplo con `curl`:

```bash
API="https://craftauth-api-production.bddjf00.workers.dev"
KEY="pk_live_TU_CLAVE_PUBLICA"

curl -s "$API/v1/client/ping" -H "x-api-key: $KEY"

curl -s "$API/v1/client/license/validate" \
  -H "x-api-key: $KEY" -H "content-type: application/json" \
  -d '{"license_key":"CA-XXXX-XXXX-XXXX-XXXX","device_id":"mi-equipo"}'
```

---

## Paso 9 · Errores frecuentes

| `code` | Qué significa | Cómo se arregla |
| --- | --- | --- |
| `invalid_api_key` | La clave `pk_`/`sk_` no existe o rotaste la secreta. | Copia la clave actual del panel. |
| `secret_key_required` | Usaste una función de servidor sin clave secreta. | Pasa `sk_live_…` en el servidor. |
| `invalid_email` | El correo no tiene formato válido. | Revisa el correo. |
| `email_taken` | Ya hay un usuario con ese correo en el proyecto. | Usa otro correo o inicia sesión. |
| `password_too_short` / `password_weak` | La contraseña no cumple los requisitos. | Mínimo 8 caracteres, con letra y número. |
| `invalid_credentials` | Correo o contraseña incorrectos. | Revisa los datos. |
| `user_banned` | El usuario está bloqueado. | Desbloquéalo en el panel o con `setUserBanned(..., false)`. |
| `license_not_found` | La licencia no existe en este proyecto. | Revisa la clave o crea una nueva. |
| `license_revoked` / `license_expired` | La licencia fue revocada o caducó. | Reactívala o cambia la fecha. |
| `activation_limit` | La licencia ya está activa en el máximo de dispositivos. | Libera otro dispositivo, reinicia activaciones o sube el límite. |
| `rate_limited` | Demasiados intentos seguidos. | Espera unos minutos (la respuesta trae `retry_after`). |
| `network_error` | No hubo conexión con la API. | Revisa internet, la URL base y el firewall. |

---

## Paso 10 · Buenas prácticas

- Guarda `sk_live_…` en una variable de entorno del servidor (`CRAFTAUTH_SECRET_KEY`), nunca en el cliente.
- Usa un `device_id` estable por equipo. No uses datos personales; basta un UUID guardado en la configuración de la app.
- Valida la licencia al arrancar la app y cuando el usuario introduzca una clave. Si usas activaciones, activa una sola vez por dispositivo (la activación es idempotente).
- No confíes solo en el cliente: si tu app tiene funciones de pago, comprueba la licencia también en tu servidor antes de servir contenido premium.
- Rota la clave secreta si sospechas que se filtró. La clave pública no cambia.
- Usa el panel para pruebas rápidas y el SDK o la API para automatizar (pagos, altas masivas, soporte).

---

## Ejecutar los ejemplos

Cada ejemplo usa claves de placeholder (`pk_live_TU_CLAVE_PUBLICA`, `sk_live_TU_CLAVE_SECRETA`, `CA-XXXX-XXXX-XXXX-XXXX`). Cámbialas por las de tu proyecto antes de ejecutarlo.

```bash
# JavaScript
node example.mjs

# Python
py -3 example.py        # o python3 example.py

# C# (crea un proyecto de consola, copia CraftAuth.cs y Example.cs)
dotnet run

# C++
g++ -std=c++17 example.cpp -lcurl -o example && ./example
```

> ¿Necesitas otra URL de API (por ejemplo, un entorno de pruebas propio)? Cambia `apiUrl` / `api_url` en el SDK. La web de CraftAuth usa la variable `CRAFTCODE_CRAFTAUTH_API_URL` al compilar.
