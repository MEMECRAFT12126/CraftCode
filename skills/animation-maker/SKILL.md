---
name: animation-maker
description: "Crea animaciones y las exporta de verdad: títulos y tarjetas animadas a MP4/GIF con Pillow + ffmpeg (sin navegador), animaciones web en HTML/CSS/SVG con prefers-reduced-motion y sprites. Úsala cuando pidan animar un logo, un texto o un personaje, un título que diga «...», un intro/outro, una animación para web o exportar una animación a MP4/GIF. Para piezas HTML/CSS/GSAP ricas (kinetic typography, lower-thirds, overlays) usa hyperframes; para películas de motion design con guion y sonido usa cinetic-studio."
---

# Animation Maker

Elige el soporte según el destino. Si el usuario pide «vídeo» o «MP4», **nunca entregues solo HTML**: genera el archivo de vídeo y verifícalo. Si pide animación para web, entrega HTML/CSS/SVG funcional que respete `prefers-reduced-motion`.

## Decisión rápida

| Pedido | Vía | Herramienta |
| --- | --- | --- |
| «Haz una animación que diga X», título, intro/outro a MP4 | **MP4 directo** | `{baseDir}/scripts/title_card.py` (Pillow + ffmpeg, sin navegador) |
| GIF corto de un título o tarjeta | MP4 → GIF | `--gif` de `title_card.py` o `palettegen`/`paletteuse` |
| Título animado rico en HTML/CSS/GSAP, kinetic typography, overlay transparente | `hyperframes` | ver la skill `hyperframes` |
| Animación para web/app (CSS/JS/SVG) | HTML + CSS/SVG | `@keyframes`, `transition`, WAAPI, SMIL/JS |
| Película de lanzamiento/producto con guion y sonido | `cinetic-studio` | ver la skill `cinetic-studio` |
| Proyecto Remotion / React video | `cinetic` | ver la skill `cinetic` |

## MP4 directo con `title_card.py`

Requisitos: `py -3`, Pillow y `ffmpeg` en el PATH (`py -3 -m pip install Pillow` si falta).
Script: `{baseDir}/scripts/title_card.py`.

```powershell
# Título tipo terminal: ">> CraftCode Project" (máquina de escribir + cursor + subrayado)
py -3 "{baseDir}/scripts/title_card.py" --text ">> CraftCode Project" --out "output\craftcode-intro.mp4"

# Con subtítulo y fundido, 720p, 2.5 s + GIF
py -3 "{baseDir}/scripts/title_card.py" --text "Lanzamiento 2.0" --subtitle "CraftCode" --style fade --width 1280 --height 720 --duration 2.5 --out "output\lanzamiento.mp4" --gif "output\lanzamiento.gif"

# Deslizar hacia arriba, vertical 1080x1920
py -3 "{baseDir}/scripts/title_card.py" --text "Novedades" --style slide --width 1080 --height 1920 --out "output\novedades.mp4"

# Colores y fuente propios
py -3 "{baseDir}/scripts/title_card.py" --text "Mi marca" --bg "#101820" --accent "#f97316" --accent2 "#facc15" --font "C:\Windows\Fonts\segoeuib.ttf" --out "output\marca.mp4"
```

Opciones verificadas:

- **Estilos:** `--style terminal` (por defecto; escribe letra a letra, cursor parpadeante y subrayado), `fade` (fundido) y `slide` (desliza hacia arriba).
- **Texto:** `--text "..."` (obligatorio), `--subtitle "texto"` opcional. Si el texto empieza por `>>`, el prompt se pinta en color de acento y el resto lleva degradado.
- **Vídeo:** `--width`/`--height` (pares, ≥ 64; 1920×1080 por defecto), `--fps` (1–120; 30 por defecto), `--duration` (≥ 0.6 s; 4 s por defecto), `--crf` (18 por defecto), `--preset` (medium por defecto).
- **Aspecto:** `--font ruta.ttf` (si se omite usa una sans del sistema), `--font-size` (0 = automático para caber en el 90 % del ancho), `--bg --bg2 --accent --accent2 --accent3 --subtitle-color` en hex, `--seed`.
- **GIF:** `--gif salida.gif`.
- Usa `--width 1280 --height 720` o `--duration 2` para pruebas rápidas; entrega en 1920×1080 cuando el destino lo pida.
- Guarda la salida en `output\` del proyecto o junto al original con otro nombre; nunca sobrescribas originales.

## Verificación obligatoria (archivo)

```powershell
ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate,nb_frames -of json "salida.mp4"
```

Comprueba que el MP4 existe, dura lo pedido y tiene resolución y códec correctos (H.264, yuv420p). Para GIF: `ffprobe` o `magick identify salida.gif` (debe durar < 10 s y pesar < 8 MB). En la respuesta final entrega **la ruta del MP4** (no solo la del HTML) y di cómo se reproduce.

## Animación web (HTML/CSS/SVG)

```html
<style>
  .logo { animation: spin 2s linear infinite; transform-origin: 50% 50%; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .logo { animation: none; } }
</style>
```

Buenas prácticas:

- Anima `transform` y `opacity` (aceleradas por GPU). Evita animar `width`, `top`, `left` o `margin`.
- Define duración y curva explícitas (`ease-in-out`, `cubic-bezier(...)`); para entradas usa `cubic-bezier(0.22, 1, 0.36, 1)`.
- Respeta `prefers-reduced-motion` y no hagas animaciones infinitas sin control si el usuario no lo pidió.
- Para secuencias coordinadas, usa la Web Animations API desde JS o una clase CSS que se active al cargar/entrar en viewport (`IntersectionObserver`).
- SVG: anima `stroke-dasharray`/`stroke-dashoffset` para dibujar trazos; usa `transform-box: fill-box; transform-origin: center` para rotaciones dentro del SVG.
- Entrega un solo archivo HTML autocontenido si es una demo; si es un componente, aísla el CSS y documenta las clases.

Ejemplo de trazo SVG animado:

```html
<svg viewBox="0 0 300 80" width="300" height="80" aria-label="CraftCode">
  <path d="M10 60 C 60 10, 120 70, 180 30 S 260 20, 290 40" fill="none" stroke="#4ade80" stroke-width="6" stroke-linecap="round" class="draw" />
</svg>
<style>
  .draw { stroke-dasharray: 500; stroke-dashoffset: 500; animation: draw 1.8s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
  @keyframes draw { to { stroke-dashoffset: 0; } }
  @media (prefers-reduced-motion: reduce) { .draw { animation: none; stroke-dashoffset: 0; } }
</style>
```

## GIF / WebM / MP4 desde fotogramas propios

```bash
# Exportar fotogramas con Pillow a frames/frame-000.png, frame-001.png...
ffmpeg -framerate 24 -i frames/frame-%03d.png -c:v libx264 -crf 18 -pix_fmt yuv420p out.mp4

# GIF con buena calidad (dos pasadas con paleta)
ffmpeg -framerate 24 -i frames/frame-%03d.png -vf "scale=480:-1:flags=lanczos,palettegen" paleta.png
ffmpeg -framerate 24 -i frames/frame-%03d.png -i paleta.png -lavfi "scale=480:-1:flags=lanczos[x];[x][1:v]paletteuse" out.gif

# WebM con alfa (overlay transparente)
ffmpeg -framerate 24 -i frames/frame-%03d.png -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 30 out.webm

# ProRes 4444 con alfa para edición
ffmpeg -framerate 30 -i frames/frame-%03d.png -c:v prores_ks -profile:v 4444 -pix_fmt yuva444p10le out.mov
```

Un GIF debe durar pocos segundos (< 10 s) y pesar poco (< 8 MB). Para HTML/CSS/JS complejo con audio o transparencia, usa `hyperframes` en lugar de capturar con Playwright a mano.

## Problemas frecuentes

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| `No module named PIL` | Pillow no instalado. | `py -3 -m pip install Pillow`. |
| El texto se sale del vídeo | Fuente o tamaño raro. | Deja `--font-size 0` (automático) o baja el tamaño; comprueba que la fuente existe. |
| `ffmpeg` no encontrado | No está en rutas. | Instala ffmpeg o usa la ruta completa; verifica `ffmpeg -version`. |
| El vídeo sale con dimensiones raras | `--width`/`--height` no pares o < 64. | Usa pares, p. ej. 1280×720 u 1920×1080. |
| GIF pesa mucho | Demasiados fps o colores. | Baja a 12–15 fps y 480 px de ancho; usa `palettegen`/`paletteuse`. |
| La animación web se ve estática | Falta `@keyframes` o el selector no coincide; o `prefers-reduced-motion` la desactiva. | Revisa selectores y prueba sin la media query; deja la reducción solo como accesibilidad. |
| WebM sin transparencia | Códec/píxel format incorrecto. | Usa `libvpx-vp9 -pix_fmt yuva420p` y comprueba que los PNG de origen tienen alfa. |

## Lista de verificación

- [ ] La salida real (MP4/GIF/HTML) existe y se abre.
- [ ] `ffprobe` confirma duración, resolución, fps y códec.
- [ ] GIF < 10 s y razonable de peso.
- [ ] HTML de web incluye `prefers-reduced-motion` y no depende de CDNs innecesarios.
- [ ] Ruta final entregada al usuario.

## Mejoras CraftCode 2026

- **Plan antes de animar:** define duración, fps, tamaño y paleta. Si falta un dato, elige un valor razonable y dilo.
- **Sin navegador si no hace falta:** para títulos y tarjetas usa Pillow + ffmpeg; reserva HTML/CSS/GSAP para piezas ricas (hyperframes) o cinetic-studio.
- **Previsualiza un fotograma** antes de exportar todo. Corrige posición, contraste y tiempo.
- **Verifica el archivo final** con `ffprobe` (duración, fps, códecs) y ábrelo o extrae un frame para comprobar que no está vacío.
- **Entrega** el archivo exportado y el script fuente. Añade un comentario discreto `Built with CraftCode`.
