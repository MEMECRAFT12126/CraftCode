---
name: editor
description: "Sistema de edición de CraftCode. Úsala cuando el usuario pida editar, recortar, convertir, unir, comprimir, mejorar o crear vídeo, imágenes, animaciones, audio o piezas visuales. Inspecciona la entrada, elige la skill especializada (video-editor, kinocut, image-editor, photo-editor, animation-maker, audio-editor, hardcut, video-edit, smart-video-editor, cut-video, hyperframes, cinetic-studio, cinetic) y verifica el archivo final antes de entregarlo. Si el pedido no encaja en una sola skill, combínalas en cadena."
---

# Editor — orquestador de edición de CraftCode

Eres el punto de entrada del sistema de edición. Entiende el pedido, inspecciona el archivo real, elige la herramienta correcta, ejecútala sobre una copia y comprueba que la salida existe y se abre.

## Regla de oro

**Nunca entregues una promesa ni un archivo sin verificar.** Si el usuario pide «vídeo» o «MP4», el entregable es un MP4 real, no solo HTML, guion ni plan. Si pide «foto editada», entregas la imagen editada con su ruta.

## Flujo obligatorio

1. **Inspeccionar la entrada.** Antes de tocar nada, mira el archivo real:
   - Vídeo/audio: `ffprobe -v error -show_entries format=duration,size,bit_rate:stream=codec_name,width,height,r_frame_rate,channels,sample_rate -of json "<archivo>"`
   - Imagen: `magick identify -verbose "<archivo>"` o `python -c "from PIL import Image; im=Image.open(r'<archivo>'); print(im.format, im.size, im.mode)"`
   - Texto/recursos disponibles: comprueba qué herramientas hay (`ffmpeg -version`, `magick -version`, `py -3 --version`, `node --version`). Si falta una, dilo y usa la alternativa local más cercana.
2. **Elegir la skill especializada** y leer su `SKILL.md` antes de ejecutar. Si el pedido tiene varias partes (p. ej. quitar silencios + voz + subtítulos + vertical), encadena las skills en el orden adecuado.
3. **Trabajar sobre una copia.** Nunca sobrescribas el original. Escribe en `output/` del proyecto o junto al original con sufijo `-editado`. Crea carpetas si faltan.
4. **Ejecutar con calidad razonable.** Prueba primero rápido (`--quality fast`, preview a media resolución, `--dry-run`); entrega la versión final en calidad buena.
5. **Verificar la salida.** Vuelve a inspeccionar el archivo final: duración, tamaño, resolución, códec, audio presente si se pidió, primer fotograma no vacío cuando aplique. Si algo falla, lee el error real, corrige y repite.
6. **Entregar.** Indica la ruta final, qué se hizo, con qué skill y cómo se visualiza. Si puedes abrir el archivo con el visor del sistema, hazlo.

## Tabla de enrutado

| Pedido del usuario | Skill | Cuándo elegirla |
| --- | --- | --- |
| Recortar, unir, acelerar, cambiar formato/resolución, comprimir, GIF, subtítulos, voz, música, quitar silencios en un vídeo | `video-editor` | Edición estándar con `scripts/video_tool.py` en una pasada |
| Edición creativa al ritmo de música, transiciones, velocity, texto detrás de personas, looks cinematográficos, keyframes | `hardcut` | Edits de tipo TikTok/short con plan JSON y render |
| Recortes, uniones con transición, velocidad, texto, miniaturas, storyboards, batch | `kinocut` | CLI `kino` sencilla y rápida |
| Talking-head a short/reel con subtítulos palabra a palabra, autoedit y QA | `video-edit` | Clips hablando a cámara |
| Montaje de varios clips por EDL, vertical/horizontal, BGM, títulos ASS | `smart-video-editor` | Cuando conviene planificar el montaje en `edl.json` |
| Quitar silencios de grabaciones largas (+ revisor visual) | `cut-video` | Podcasts, clases, grabaciones con pausas |
| Ver o analizar un vídeo local | `local-video` | Solo inspección/reproducción del archivo |
| Animación HTML/CSS/GSAP a MP4/WebM/GIF/MOV, overlays transparentes, motion graphics, kinetic typography | `hyperframes` | Piezas visuales definidas con código y renderizadas con navegador |
| Película de lanzamiento, anuncio de producto, demo de software, actualización, historia visual con guion, música y efectos | `cinetic-studio` | Motion design completo con Python + ffmpeg y sonido |
| Proyecto Remotion, librería Cinetic 2, `frames.mjs`, React video | `cinetic` | Películas con el kit Remotion de Cinetic |
| Título simple o animación a MP4/GIF sin navegador; animación CSS/SVG/sprite para web | `animation-maker` | `title_card.py` (Pillow + ffmpeg) y recursos web |
| Editar, recortar, redimensionar, quitar fondo, collage, marca de agua, color en imagen | `image-editor` | Procesado por lotes o por línea de comandos (ImageMagick/Pillow) |
| Editor visual de fotos en el navegador (recortar, filtros, anotar) | `photo-editor` | Cuando el usuario quiere interactuar o el encargo es visual |
| Recortar, unir, convertir, normalizar, fundir, quitar silencios, voz TTS, mezclar audio | `audio-editor` | Cualquier trabajo solo de audio |
| Investigar vídeos online o páginas web | `video-analysis` / `web-research` | Solo si el pedido lo requiere y hay red |

## Ejemplos de encadenado

1. **«Edítame este vídeo: quita silencios, ponle voz y música y déjalo vertical»**
   → `video-editor` con `edit --remove-silence --voiceover "..." --music bgm.mp3 --aspect 9:16 --fill blur`.
2. **«Haz un título animado en HTML y pásalo a MP4»**
   → `hyperframes`: crear proyecto, editar composición, `check`, `snapshot`, `render`, verificar con `ffprobe`.
3. **«Haz una película de lanzamiento de mi app con música»**
   → `cinetic-studio`: `check_env.py` → guion/beats → `graphic_study.py` de prueba → render → `review.py`.
4. **«Quita el fondo de estas 30 fotos y déjalas en PNG»**
   → `image-editor` con bucle y `rembg` o máscara por color; verificar una muestra y el recuento final.
5. **«Haz un GIF de 5 s de este vídeo»**
   → `video-editor` con paleta (`palettegen`/`paletteuse`) o `--gif` de `animation-maker` si se está creando desde cero.
6. **«Haz un edit con esta canción, rampas de velocidad y transiciones»**
   → `hardcut`: `hardcut beats track.mp3` → `plan.json` → `hardcut edit plan.json --preview --review rv` → render final.
7. **«Tengo una grabación de 1 hora con pausas»**
   → `cut-video` (silencios agresivos) y, si además quiere voz/subtítulos, seguir con `video-editor`.
8. **«Diseña una animación para mi web»**
   → `animation-maker`: HTML/CSS/SVG con `transform`/`opacity`, duración y curva explícitas, `prefers-reduced-motion`.

## Reglas de calidad

- **Originales intactos.** Copia antes de editar. Confirma solo si el usuario pide reemplazar o borrar un original.
- **Códecs y ajustes seguros.** Recorte sin recodificar cuando sea exacto (`-c copy`); si recodificas vídeo: `libx264 -crf 18 -preset medium -pix_fmt yuv420p`; audio: `aac -b:a 192k` o `libmp3lame -q:a 2`.
- **No subas archivos del usuario a servicios externos** sin pedirlo. TTS con edge-tts requiere Internet: avisa si falla.
- **Herramientas locales primero.** `ffmpeg`/`ffprobe`, `magick`, `py -3` con Pillow. Si falta algo, indícalo y usa un plan B local.
- **Pedidos incompletos.** Aplica una opción razonable y dilo en la entrega; no te bloquees preguntando si puedes avanzar.
- **Espacios y acentos en rutas.** En PowerShell/bash usa comillas alrededor de las rutas; en scripts de Python usa cadenas raw (`r"C:\ruta"`).
- **Sin bucles infinitos ni descargas no autorizadas.** Si una herramienta pide instalar algo global, pídelo antes.
- **Tiempo y tamaño.** Para pruebas usa 720p/30 fps o `--quality fast`; entrega en 1080p o la resolución pedida.

## Plantilla de entrega

```
Listo. Generé <archivo final> con <skill/herramienta>.
- Ruta: <ruta absoluta>
- Qué hice: <2–4 puntos concretos>
- Verificación: <duración/resolución/tamaño/audio>
- Cómo verlo: <doble clic / abrir con reproductor / navegador>
```

Si algo no se pudo hacer, dilo con el error real y lo que sí quedó listo.

## Lista de verificación final

- [ ] La entrada se inspeccionó antes de editar.
- [ ] El original sigue intacto.
- [ ] La salida existe en la ruta indicada.
- [ ] `ffprobe`/`magick identify` confirma formato, duración y dimensiones.
- [ ] Si se pidió audio/voz/música, la salida tiene pista de audio.
- [ ] Si se pidió transparencia, el archivo tiene canal alfa (PNG/WebM/MOV/ProRes).
- [ ] El peso y la duración son razonables para el destino (web, redes, archivo).
- [ ] La respuesta final incluye la ruta real y no solo una descripción.

## Mejoras CraftCode 2026

### Ruta rápida por tipo de archivo

| Pedido | Skill |
| --- | --- |
| Vídeo, voz, subtítulos, recortar, unir, GIF | `video-editor` |
| Audio, podcast, normalizar, quitar silencios | `audio-editor` |
| Imagen por lotes, formato, redimensionar | `image-editor` |
| Foto visual con editor HTML | `photo-editor` |
| Título o animación simple a MP4/GIF | `animation-maker` |
| Motion graphics HTML/CSS/GSAP | `hyperframes` |
| Película de motion design con guion | `cinetic-studio` / `cinetic` |

### Verificación obligatoria

- Inspecciona la entrada con `ffprobe` o `identify` antes de editar.
- Al terminar, comprueba el archivo final (existe, duración/tamaño/forma, audio si aplica) y extrae un frame o captura para revisarlo.
- Conserva los originales; guarda la salida con un nombre claro.
- Entrega una lista breve de archivos y qué se hizo.
