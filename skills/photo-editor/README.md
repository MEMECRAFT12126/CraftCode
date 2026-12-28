# Photo Editor — CraftCode Skill

Editor de fotos 100 % local. Genera **un único HTML+JS autocontenido** (sin CDNs, fuentes externas ni frameworks) que sirve como editor en el navegador, y un servidor `http.server` de Python que sirve la página y escribe los resultados en disco. La imagen **nunca sale de `127.0.0.1`**.

## Contenido

| Archivo | Qué hace |
|---|---|
| `SKILL.md` | Procedimiento que sigue el agente en CraftCode (frontmatter incluido). |
| `templates/editor.html` | Plantilla HTML+CSS+JS del editor (el único archivo del lado seguro; se inyecta la imagen en build). |
| `scripts/build_editor.py` | Valida la imagen (PNG/JPEG/WebP), inyecta la imagen y escribe el HTML generado. |
| `scripts/serve_editor.py` | Sirve el HTML en `http://127.0.0.1:<puerto>/`; expone `GET /image`, `GET /config`, `POST /save`, `POST /apply` y `POST /shutdown`. |
| `scripts/test_skill.py` | Prueba de extremo a extremo (stdlib + Pillow): genera una imagen de prueba, construye y sirve el editor, aplica `crop + rotate + sepia` vía `/apply` y verifica el archivo. |
| `scripts/test_skill.sh` | Envoltorio bash para Linux/macOS/WSL/Git Bash (llama a `test_skill.py`). |
| `scripts/test_skill.ps1` | Envoltorio PowerShell para Windows (llama a `test_skill.py`). |
| `references/operations.md` | Esquema completo de operaciones para `POST /apply`. |

## Requisitos

- **Python 3.9+** (verificado con 3.11.9).
- **Pillow** (`python -m pip install Pillow`) — usado por `serve_editor.py` (validación y `/apply`) y por la prueba.
- El navegador solo es necesario para la UI; `/apply` funciona **sin navegador**.

## Instalación en CraftCode

1. Copia la carpeta `.claude/skills/photo-editor/` a tu proyecto (o usa la que ya está en este repositorio).
2. Asegúrate de que existe `.claude/skills/photo-editor/SKILL.md` — CraftCode lo carga de forma diferida.
3. Verifica que `/skills` (o la lista de Skills en la interfaz) detecte **photo-editor**.
4. Instala Pillow si no está: `python -m pip install Pillow`.

No hay pasos adicionales: la Skill no requiere build ni dependencias de red.

## Ejemplo de uso de extremo a extremo

Desde la raíz del proyecto, con `foto.jpg` como imagen de entrada:

```bash
# 1) Generar el editor autocontenido (la imagen va embebida como data URL)
python .claude/skills/photo-editor/scripts/build_editor.py --input foto.jpg --output editor.html

# 2) Servirlo (el agente abre la URL impresa o deja que el usuario la abra)
python .claude/skills/photo-editor/scripts/serve_editor.py --html editor.html --out foto_editada.jpg --no-open

# 3a) UI: el usuario (o el agente controlando el navegador) edita y pulsa "Guardar".
#     El editor hace POST /save; la respuesta devuelve la ruta resultante.

# 3b) Sin navegador, vía la API (útil para trabajos automatizados):
curl -s -X POST http://127.0.0.1:8765/apply \
  -H "Content-Type: application/json" \
  -d '{"ops":[{"op":"crop","x":10,"y":20,"w":300,"h":200},{"op":"rotate","angle":90},{"op":"filter","name":"sepia"}]}'

# 4) Verificar el resultado con Pillow
python -c "from PIL import Image; import os; p=r'foto_editada.jpg'; im=Image.open(p); im.verify(); im=Image.open(p); print(os.path.abspath(p), im.format, im.size, os.path.getsize(p))"

# 5) Cerrar el servidor
curl -s -X POST http://127.0.0.1:8765/shutdown
```

Si `serve_editor.py` arranca en segundo plano (p. ej. con `--no-open`) y la prueba lo necesita, puedes cerrarlo al final con `POST /shutdown` o `Ctrl+C`.

## Prueba de extremo a extremo

```bash
# Linux / macOS / WSL / Git Bash
bash .claude/skills/photo-editor/scripts/test_skill.sh

# Windows (PowerShell)
powershell -ExecutionPolicy Bypass -File .claude\skills\photo-editor\scripts\test_skill.ps1

# O directamente con Python (cualquier SO)
python .claude/skills/photo-editor/scripts/test_skill.py
```

La prueba genera una imagen de prueba (640×480), construye y sirve el editor, aplica `crop + rotate + sepia` vía `POST /apply` y verifica el archivo de salida (existen, son PNG válidos, dimensiones correctas). Sale con código `0` si todo pasa y `1` si algo falla.

### Opciones de la prueba

- `--keep` — conserva el directorio de trabajo (por defecto se borra el temporal creado).
- `--workdir DIR` — usa `DIR` como directorio de trabajo (no se borra automáticamente).

## Decisiones de diseño (documentadas)

1. **La lógica de prueba vive en `test_skill.py` (Python, biblioteca estándar + Pillow)** y `test_skill.sh` / `test_skill.ps1` son envoltorios finos. Es la opción más simple que cumple los requisitos: funciona igual en Windows, macOS y Linux, y los envoltorios permiten ejecutarlo con un solo comando cada uno según el SO. En Linux/macOS/WSL/Git Bash usar `.sh`; en Windows usar `.ps1`.
2. **La imagen se inyecta como data URL base64** en el HTML (máximo ~160 MB de cuerpo) en lugar de servirla por separado para la UI. `serve_editor.py` además expone `GET /image` para poder servirla sin embeberla si se prefiere. Ventaja: un único archivo autocontenido; sin contar la imagen, el HTML pesa ~123 KB (por debajo del límite de 200 KB).
3. **El servidor usa solo `http.server` de la biblioteca estándar** + Pillow, sin Flask/FastAPI/requests. Escucha únicamente en `127.0.0.1` y no realiza ninguna petición de red externa.
4. **`POST /save` reutiliza los bytes tal cual si ya están en el formato destino** (evita una re-codificación JPEG innecesaria); `POST /apply` siempre re-codifica para garantizar el formato pedido.
5. **El formato de salida se infiere de la extensión de `--out`** (`.png` / `.jpg` / `.jpeg`); si no se especifica extensión, se usa `format` de la petición (PNG por defecto).
6. **La UI y `/apply` son equivalentes pero no bit-idénticos**: la UI usa `ctx.filter` y manipulación de píxeles en Canvas 2D; `/apply` replica esas fórmulas con Pillow (ver `references/operations.md`).

## Resolución de la configuración

La plantilla contiene el marcador `__PHOTO_EDITOR_CONFIG__` (exactamente una vez), que `build_editor.py` reemplaza por JSON con la imagen embebida, el nombre y ruta de salida por defecto, el puerto y el tamaño de la imagen. `serve_editor.py` lo extrae con una regex. Si `build_editor.py` no se ejecuta, el servidor devuelve un error claro en lugar de servir una página vacía.

## Limitaciones

- La plantilla base no puede superar 200 KB (sin contar la imagen). La plantilla actual pesa ~123 KB.
- El historial en la UI mantiene 50 estados (seguro para imágenes típicas; guardar muchos estados de imágenes muy grandes puede consumir memoria).
- `/apply` limita operaciones a 200 por llamada y dimensiones a 20000 px.
