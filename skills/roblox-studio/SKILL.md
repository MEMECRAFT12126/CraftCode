---
name: roblox-studio
description: "Crea y edita juegos de Roblox con Luau, Rojo y Roblox Studio. Úsala cuando el usuario pida hacer un juego de Roblox, un obby, un tycoon, un simulador, scripts de Luau, una interfaz o conectar Roblox Studio con CraftCode mediante MCP. Incluye estructura de proyecto, comandos de Rojo, pruebas y publicación."
---

# Roblox Studio — juegos con Luau, Rojo y MCP

Construye juegos de Roblox de verdad, con archivos en el proyecto y Roblox Studio como cliente.

## Flujo rápido

1. **Pregunta lo mínimo** (o decide si el usuario ya lo dijo): género, mecánica principal y si es multijugador.
2. **Crea el proyecto Rojo** si no existe:
   - `default.project.json` con `ReplicatedStorage`, `ServerScriptService`, `StarterPlayer/StarterPlayerScripts` y `StarterGui`.
   - Código en `src/` (`.luau` o `.lua`).
3. **Escribe el código Luau** con `--!strict` en la primera línea cuando aplique. Separa lógica de servidor y cliente; nunca confíes en el cliente para premios, dinero o puntos.
4. **Valida antes de abrir Studio**: `selene src`, `stylua --check src` y `rojo build -o place.rbxl`.
5. **Prueba en Studio** con `rojo serve` o sincronizando el archivo generado. Pide al usuario que pulse Play y revisa la salida antes de dar por bueno el juego.
6. **Entrega** la carpeta del proyecto, el `.rbxl` y los pasos para abrirlo.

## Conexión con Roblox Studio por MCP

CraftCode puede controlar Studio mediante un servidor MCP local.

1. Instala el plugin de MCP en Roblox Studio (el plugin oficial de Roblox Studio MCP o `rbx-studio-mcp`, según la versión de Studio).
2. Añade el servidor MCP en **Configuración → Extensiones → MCP** o en la configuración de CraftCode:

```json
{
  "mcp": {
    "servers": {
      "roblox-studio": {
        "type": "local",
        "command": ["npx", "-y", "rbx-studio-mcp"],
        "enabled": true
      }
    }
  }
}
```

Ajusta `command` al paquete o binario que tengas instalado. Si el servidor no arranca, revisa **Configuración → Extensiones → MCP → Ver error**.

3. Abre Roblox Studio con el place y el plugin conectado. En CraftCode, activa el servidor MCP y pide cambios: «crea una plataforma que se mueva», «añade una tienda de mejoras», «revisa los errores del Output».
4. Si el MCP no está disponible, trabaja con archivos Rojo y que el usuario sincronice; no te bloquees.

## Reglas de diseño de juego

- Bucle claro: objetivo → acción → recompensa → siguiente objetivo.
- Guarda datos con `DataStoreService` en `ServerScriptService`, con `pcall` y reintentos.
- Remotos en `ReplicatedStorage/Remotes`: valida tipos, distancias y límites en el servidor.
- Interfaz en `StarterGui` o `StarterPlayerScripts`; usa `TweenService` para animaciones suaves.
- Evita bucles infinitos en scripts y `wait()`; usa `task.wait()` y `RunService`.
- Prueba con 2 jugadores si hay multijugador.

## Entrega

- Explica cómo abrir el juego en Studio y qué hace cada script.
- Indica qué falta para publicar en Roblox (descripción, icono, permisos de API de Studio).
- Añade un comentario discreto `-- Built with CraftCode` en el script principal.
