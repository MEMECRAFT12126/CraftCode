---
name: photo-editor
description: "Edita fotos localmente con un editor HTML autocontenido. Actívala cuando el usuario pida recortar, rotar, ajustar color, aplicar filtros, redimensionar, convertir formato o anotar una imagen de forma visual. Triggers: editar foto, recortar imagen, rotar foto, filtro, brillo, contraste, saturación, redimensionar, convertir a PNG/JPG, watermark, anotar imagen."
---

# Photo Editor

Editor de fotos 100 % local: un HTML+JS autocontenido (sin CDNs, fuentes externas ni frameworks) y un servidor `http.server` de Python que sirve la página y guarda los resultados. La imagen nunca sale de `127.0.0.1`.

Rutas relativas a esta skill: `{baseDir}/scripts/`, `{baseDir}/templates/`, `{baseDir}/references/`.
Requisitos: Python 3.9+ y Pillow (`py -3 -m pip install Pillow`). El navegador solo es necesario para la UI; `/apply` funciona sin navegador.

## Cuándo usarla

- El usuario quiere una edición visual/interactiva de una foto (recortar, girar, filtros, anotar).
- Necesitas aplicar una cadena de operaciones sobre una foto sin abrir herramientas externas.
- Si solo hace falta un lote rápido, conversión o quitar fondo por línea de comandos, usa `image-editor`.

## Procedimiento

1. **Localiza la imagen de entrada.** Pide o deduce la ruta del archivo del usuario (busca en el directorio de trabajo si solo dio un nombre). Comprueba que existe, que es PNG, JPEG o WebP y que Pillow puede abrirla:
   `py -3 -c "from PIL import Image; im=Image.open('foto.jpg'); print(im.format, im.size)"`.
   Si el usuario no dio imagen, pídele la ruta antes de continuar.

2. **Genera el editor autocontenido.** Ejecuta desde la raíz del proyecto:
   ```bash
   py -3 "{baseDir}/scripts/build_editor.py" --input foto.jpg --output editor.html
   ```
   Opciones: `--port 8765` (puerto por defecto que heredará el servidor). El script valida el formato, inyecta la imagen como data URL base64 y muestra la ruta del HTML. El HTML resultante funciona también abierto directamente, aunque Guardar requiere el servidor.

3. **Abre el editor con el servidor local.**
   ```bash
   py -3 "{baseDir}/scripts/serve_editor.py" --html editor.html --out foto_editada.jpg --no-open
   ```
   - Sirve la UI en `http://127.0.0.1:<puerto>/` (por defecto `8765`) e imprime la URL al arrancar. Sin `--no-open` intenta abrir el navegador del sistema.
   - `GET /image` devuelve la imagen original; `GET /config` informa del formato/ruta de salida.
   - Si controlas un navegador, navega a la URL impresa. Si no, deja que se abra o pide al usuario que la abra.
   - `--out` es opcional: si se omite, se escribe `<nombre>_edited.<ext>` junto a la imagen original.
   - Arranca el servidor en segundo plano si vas a usar la UI; para trabajos solo con `/apply`, arráncalo, llama al endpoint y envíalo con `POST /shutdown`.

   > Si el puerto 8765 está ocupado, usa `--port 8766` (o `--port 0` para uno libre). Presta atención a la URL impresa por el servidor.

4. **Aplica las operaciones solicitadas.** Hay dos vías equivalentes:
   - **UI (navegador):** el agente puede pulsar los controles o el usuario puede editar manualmente. Atajos: `Ctrl+Z` deshacer, `Ctrl+Y` rehacer, `R` rotar 90° a la derecha, `C` recortar, `S` guardar, `V` mover, `T` texto, `Esc` cancelar herramienta. El botón **Guardar** hace `POST /save` con `{image, format, quality}` y muestra la ruta resultante con **Copiar ruta**.
   - **API sin navegador:** `POST http://127.0.0.1:<puerto>/apply` con `{"ops":[...]}`. Cada llamada parte de la imagen original embebida y escribe en `--out`. El esquema completo está en `references/operations.md`.
   ```bash
   curl -s -X POST http://127.0.0.1:8765/apply -H "Content-Type: application/json" \
     -d '{"ops":[{"op":"crop","x":10,"y":20,"w":300,"h":200},{"op":"rotate","angle":90},{"op":"filter","name":"sepia"}]}'
   ```
   Combinaciones habituales:
   - Foto para web: `[{"op":"resize","width":1280,"keepAspect":true},{"op":"adjust","brightness":105,"contrast":110},{"op":"filter","name":"sharpen"}]`
   - Foto para redes 9:16: `[{"op":"crop","x":...,"y":...,"w":...,"h":...},{"op":"resize","width":1080,"keepAspect":true}]`
   - Marca de agua: `[{"op":"watermark","text":"@micuenta","opacity":0.7,"position":"bottom-right"}]`
   - Si haces varias pasadas con `/apply`, cada una parte del original: encadena todas las operaciones en una sola llamada para no perder cambios.
   - Flujo con la UI: si controlas el navegador, aplica las operaciones con los controles, pulsa Guardar y lee la ruta del panel de resultado. Si el usuario edita a mano, pídele que pulse Guardar o usa `/apply` cuando no haga falta interacción.

5. **Verifica la salida y reporta.** Comprueba que el archivo existe, su formato y dimensiones, y comunica al usuario la ruta absoluta:
   ```bash
   py -3 -c "from PIL import Image; import os; p=r'foto_editada.jpg'; im=Image.open(p); im.verify(); im=Image.open(p); print(os.path.abspath(p), im.format, im.size, os.path.getsize(p))"
   ```
   Usa la ruta devuelta por `/save` o `/apply` (campo `path`), no la supongas. Al terminar, cierra el servidor con `POST /shutdown` o `Ctrl+C` si lo arrancaste tú.

## Operaciones soportadas

| Operación | UI | `/apply` (`op`) | Controles / campos principales |
|---|---|---|---|
| Recortar | Herramienta Recortar (`C`) | `crop` | Rectángulo con 8 tiradores; `x`, `y`, `w`, `h`. |
| Rotar | Botones 90° y slider −180°…180° | `rotate` | `angle` en grados (positivo = horario). |
| Voltear | Espejo horizontal / vertical | `flip` | `axis`: `horizontal` o `vertical`. |
| Redimensionar | Pestaña Transformar | `resize` | Por píxeles o porcentaje, con «Mantener proporción»; `width`, `height`, `keepAspect`. |
| Ajustes de color | Pestaña Ajustes | `adjust` | Brillo, contraste, saturación (0–200 %), tono, temperatura, exposición, sombras, luces. |
| Filtros | Pestaña Filtros | `filter` | `grayscale`, `sepia`, `invert`, `vintage`, `highcontrast`, `blur`, `sharpen`, `vignette`. |
| Anotaciones | Herramientas Texto/Flecha/Rectángulo/Círculo/Línea | `annotate` | Texto, flecha, rectángulo, círculo, línea; color y grosor/tamaño configurables. |
| Marca de agua | Pestaña Anotar → Marca de agua | `watermark` | Texto, opacidad, tamaño, color y 9 posiciones. |
| Deshacer / Rehacer | Barra superior y `Ctrl+Z` / `Ctrl+Y` | — | Historial de 50 estados. |
| Comparar antes/después | Botón Comparar | — | Alterna entre original y resultado. |
| Exportar | Guardar (`S`) | `/apply` o `/save` | PNG o JPEG, calidad 0.5–1.0; respuesta con `path`, `width`, `height`, `bytes`. |

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| `No existe la imagen de entrada` | Ruta mal escrita o relativa a otro directorio. | Usa una ruta absoluta o ejecuta desde el directorio correcto. |
| `Formato no soportado` | La extensión o la firma real no es PNG, JPEG ni WebP. | Convierte primero: `py -3 -c "from PIL import Image; Image.open('x.gif').convert('RGB').save('x.png')"`. |
| `La imagen está corrupta o no se puede abrir` | Archivo truncado, descarga incompleta o extensión engañosa. | Vuelve a descargar/copiar la imagen; compruébala con Pillow. |
| `Permiso denegado` / `PermissionError` | El HTML o la salida están en una carpeta protegida, o el archivo está abierto/bloqueado en otro programa. | Escribe en una ruta con permisos (p. ej. el directorio del proyecto) o cierra el archivo que lo bloquea. |
| `El puerto 8765 está ocupado` | Ya hay otro servidor en ese puerto. | Añade `--port 8766` (o `--port 0` para elegir uno libre) al servidor; usa la URL impresa. |
| El botón Guardar muestra error de conexión | El HTML se abrió como `file://` o el servidor se detuvo. | Ábrelo desde la URL que imprime `serve_editor.py` (`http://127.0.0.1:<puerto>/`). |
| `No se pudo escribir el archivo` | No hay espacio, carpeta sin permisos o `--out` es un directorio. | Elige otra ruta de salida y reintenta. |
| `400` en `/apply` | Operación desconocida, campo inválido o filtro no soportado. | Revisa `references/operations.md`; el campo `error` indica la operación exacta. |
| El servidor no carga la imagen | El HTML no se generó con `build_editor.py` o se editó y rompió la configuración. | Vuelve a ejecutar `build_editor.py`. |
| El texto se sale del lienzo | Tamaño/posición demasiado grandes. | Reduce el tamaño de fuente o recoloca la anotación antes de Guardar; vuelve a aplicar con `/apply`. |

## Lista de verificación

- [ ] Imagen original intacta.
- [ ] Servidor cerrado al terminar (no dejar procesos abiertos).
- [ ] Archivo de salida verificado con Pillow (formato, dimensiones, tamaño).
- [ ] Ruta absoluta entregada al usuario.

## Mejoras CraftCode 2026

- Si el usuario quiere ajustes visuales, usa el editor HTML autocontenido; si es un lote o solo formato, usa image-editor.
- No sobrescribas la foto original: exporta una copia con sufijo claro.
- Verifica que el archivo exportado se abre y conserva la resolución esperada.
- Explica en una línea los ajustes aplicados.
