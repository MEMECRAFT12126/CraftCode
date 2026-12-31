---
name: secrets
description: "Secretos oficiales de CraftCode. Úsala cuando el usuario pida usar un token, una clave de API, una contraseña o cualquier secreto guardado en Configuración → Secretos, o cuando una tarea necesite credenciales del proyecto sin escribirlas en el chat. Los secretos se leen de .craftcode/secrets.json y se pasan al comando como variables de entorno, con la salida redactada. Ejemplos: «usa mi token de GitHub para ver mis repos», «llama a la API con mi OPENAI_API_KEY», «usa el secreto de Cloudflare para desplegar»."
---

# Secretos del proyecto

Los secretos que el usuario guarda en **Configuración → Secretos** se escriben en `.craftcode/secrets.json` dentro del proyecto (ignorado por git). El archivo tiene la forma `{"version":1,"secrets":{"NOMBRE":"valor"}}`.

**Regla de oro:** nunca escribas el valor de un secreto en el chat, en el prompt ni en un archivo, y nunca imprimas el contenido de `.craftcode/secrets.json`. Para usarlo, ejecuta el comando con el secreto como variable de entorno. La skill lo hace por ti y redacta los valores de la salida.

## Script

`scripts/secrets.py` (Python 3, sin dependencias). Busca `.craftcode/secrets.json` desde la carpeta actual hacia arriba; si la sesión no está en la carpeta del proyecto, pásale `CRAFTCODE_PROJECT_DIR=<carpeta del proyecto>`.

| Acción | Comando |
| --- | --- |
| Ver los nombres guardados (sin valores) | `python scripts/secrets.py list` |
| Comprobar si existe un secreto | `python scripts/secrets.py has GITHUB_TOKEN` |
| Ejecutar un comando con todos los secretos | `python scripts/secrets.py run -- gh api user` |
| Ejecutar con un subconjunto de secretos | `python scripts/secrets.py run --only GITHUB_TOKEN -- gh api user` |
| Usar los secretos dentro de bash | `python scripts/secrets.py run --shell 'curl -s -H "Authorization: Bearer $GITHUB_TOKEN" https://api.github.com/user'` |

## Cómo actuar

1. Si no sabes qué nombre tiene el secreto, ejecuta `list` primero. Devuelve solo los nombres.
2. Ejecuta la tarea con `run` (o `run --shell` si necesitas tuberías o redirecciones). Cada secreto está disponible como variable de entorno con su nombre exacto, por ejemplo `$GITHUB_TOKEN`.
3. La salida del comando se muestra con los valores sustituidos por `[REDACTED]`; aun así, no pidas al usuario que pegue el valor en el chat.
4. Si falta un secreto o el archivo no existe, pide al usuario que lo guarde en **Configuración → Secretos** para ese proyecto. No inventes valores ni los busques en otros sitios.
5. En Windows, `--shell` usa sintaxis de bash (`$NOMBRE`); el script elige `bash` si está instalado. Sin `--shell`, el comando se ejecuta directamente con las variables ya puestas en el entorno.

## Mejoras CraftCode 2026

- **Nunca muestres el valor** de un secreto en el chat ni en la salida de un comando. Pásalo como variable de entorno y redacta la salida.
- Si falta un secreto, pide al usuario que lo guarde en **Configuración → Secretos** para el proyecto correcto.
- El archivo `.craftcode/secrets.json` no debe subirse a git; comprueba que `.craftcode/.gitignore` lo incluye.
- No escribas secretos en archivos del proyecto ni en logs.
- La pantalla de Secretos ahora agrupa los secretos en tarjetas con proyecto, estado y acciones de mostrar, copiar y eliminar.
