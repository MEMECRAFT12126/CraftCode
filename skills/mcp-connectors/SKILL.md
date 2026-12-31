---
name: mcp-connectors
description: "Conecta CraftCode con aplicaciones externas mediante MCP (Model Context Protocol): Roblox Studio, GitHub, Notion, Slack, Google, navegadores, bases de datos y más. Úsala cuando el usuario quiera conectar una app, añadir un servidor MCP, revisar por qué una conexión falla o usar herramientas externas desde el chat."
---

# Conectores MCP — conectar apps con CraftCode

Los MCP dan herramientas nuevas al agente. Se configuran en **Configuración → Extensiones → MCP** o en la configuración del proyecto.

## Flujo rápido para conectar una app

1. **Identifica la app y el transporte**: local (`command`) o remoto (`url` con OAuth o cabecera).
2. **Busca el servidor oficial** de esa app (documentación del proveedor). No inventes paquetes.
3. **Añade la configuración** en la configuración global o del proyecto (`mcp.servers`):

```json
{
  "mcp": {
    "servers": {
      "nombre": {
        "type": "local",
        "command": ["npx", "-y", "paquete-oficial"],
        "enabled": true
      }
    }
  }
}
```

Para remoto:

```json
{
  "mcp": {
    "servers": {
      "nombre": {
        "type": "remote",
        "url": "https://servidor.example/mcp",
        "enabled": true
      }
    }
  }
}
```

4. **Activa el servidor** en Extensiones → MCP. El estado debe pasar a «Conectado».
5. **Comprueba** preguntando al agente por las herramientas disponibles; si falla, abre «Ver error» y corrige el comando, la ruta o la autenticación.
6. **No guardes tokens en el chat**: el usuario los pone en **Configuración → Secretos** y se pasan como variables de entorno o cabeceras.

## Conectores recomendados para instalar por defecto

| App | Para qué sirve | Transporte típico |
| --- | --- | --- |
| Roblox Studio | Crear y editar juegos, ejecutar Luau, leer Output | local + plugin de Studio |
| GitHub | Repos, issues, pull requests, acciones | remoto con OAuth o local con token |
| Playwright | Navegar webs desde el agente | local (`npx @playwright/mcp`) |
| Filesystem | Leer y escribir archivos fuera del proyecto | local |
| Notion | Páginas y bases de datos | remoto con OAuth |
| Slack | Leer y enviar mensajes | remoto con OAuth |
| Google Workspace | Gmail, Calendar y Drive | remoto con OAuth |

## Si una conexión falla o pide reiniciar

- Revisa el error real en **Configuración → Extensiones → MCP** y en los registros del servidor.
- Un servidor local falla si el comando no existe: prueba el comando en una terminal antes.
- Un servidor remoto falla si la URL, el token o la autorización OAuth no son válidos.
- Tras cambiar la configuración, vuelve a abrir Extensiones; si la app lo pide, reiníciala una vez. Si sigue fallando, no sigas reiniciando: corrige el comando/URL o desactiva ese MCP y trabaja con la alternativa (herramientas locales o navegador).
- Si no hay MCP conectado para una app, CraftCode puede usar su navegador o el control del ordenador como alternativa.
