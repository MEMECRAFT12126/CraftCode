---
name: video-editor
description: "Editor de vídeo de CraftCode con ffmpeg, voz (TTS), música, subtítulos y limpieza automática de silencios. Úsala cuando el usuario diga «edítame este vídeo», o pida recortar, unir, acelerar, cambiar formato o resolución, poner voz o música, subtitular, quitar silencios, comprimir, crear GIF o cualquier edición de vídeo local."
---

# Video Editor (ffmpeg + voz + sonido)

Herramienta principal: `{baseDir}/scripts/video_tool.py`. Hace la edición en **una sola pasada** de vídeo cuando no hay subtítulos (y como máximo dos si se queman subtítulos). Trabaja siempre sobre una copia y **nunca sobrescribas el original**.

## Inicio rápido

```bash
# Inspeccionar
py -3 "{baseDir}/scripts/video_tool.py" info "C:\ruta\video.mp4"
```

Si el pedido es solo un recorte exacto sin recodificar, usa ffmpeg directo:

```bash
ffmpeg -ss 00:00:10 -to 00:00:25 -i in.mp4 -c copy out.mp4
```

## Flujo obligatorio cuando dicen «edítame este vídeo»

1. **Inspecciona** con `info`: duración, resolución, fps, códec y si tiene audio.
2. **Decide el montaje** según lo pedido:
   - «quítale los silencios / las pausas» → `silence-cut` o `edit --remove-silence`.
   - «ponle voz / nárralo / hazle una voz» → `edit --voiceover "texto"` (edge-tts) o `voice` + `--voice-audio`.
   - «ponle música» → `edit --music bgm.mp3` (mezcla y normaliza solo).
   - «ponle subtítulos» → `edit --burn-subtitles` (transcribe con faster-whisper y los quema).
   - vertical 9:16 / horizontal 16:9 / recortar → `--aspect 9:16 --fill blur` (o `crop`/`pad`).
   - «acelera», «recorta», «baja a 720p» → `--speed`, `--trim-start/--trim-end`, `--max-height`.
   - Si no concreta: quita silencios largos, deja formato limpio y añade música/voz solo si lo pidió; dilo en la entrega.
3. **Ejecuta** `edit` (o `silence-cut`) con `--quality fast` para pruebas y `balanced`/`best` para la entrega.
4. **Verifica** la salida con `info`: duración, resolución, tamaño y `audio=si` cuando se pidió voz o música.
5. **Entrega** la ruta final, un resumen de lo hecho y cómo verlo.

## Comandos

### Edición completa (`edit`)

```bash
py -3 "{baseDir}/scripts/video_tool.py" edit "C:\ruta\video.mp4" -o "C:\ruta\editado.mp4" --remove-silence --quality balanced --aspect 9:16 --fill blur --voiceover "Texto de la narración." --voice-name es-ES-AlvaroNeural --music "C:\ruta\musica.mp3" --music-volume 0.12 --burn-subtitles --subtitle-lang es --title "Título del vídeo"
```

Opciones útiles:

| Opción | Qué hace |
| --- | --- |
| `--remove-silence` | Quita silencios largos y junta las partes útiles (una pasada). |
| `--silence-db -35`, `--min-silence 0.35`, `--silence-padding 0.08` | Ajuste de la detección de silencios. |
| `--quality fast` / `balanced` / `best` | `fast` = veryfast + 720p aprox. y muy rápido; `balanced` = 1080p (por defecto); `best` = medium/crf 18. |
| `--aspect original\|9:16\|16:9\|1:1\|4:5\|3:4` | Cambia el encuadre. |
| `--fill crop\|blur\|pad` | Relleno al cambiar de proporción: recorte, fondo desenfocado o barras negras. |
| `--max-height 1080` | Baja el alto manteniendo proporción (0 = no tocar). |
| `--speed 1.5` | Acelera o ralentiza vídeo y audio sincronizados (0.25–4). |
| `--trim-start 2 --trim-end 15` | Recorta el inicio/fin en segundos. |
| `--title "Texto"` | Texto grande en pantalla durante los 3 primeros segundos. |
| `--voiceover "texto"` / `--voice-script guion.txt` | Genera una voz con edge-tts y la mezcla sobre el vídeo. |
| `--voice-audio voz.mp3` | Usa un audio de voz ya generado. |
| `--voice-name`, `--voice-rate +10%`, `--voice-volume +0%`, `--voice-delay 0.5` | Voz, velocidad, volumen y retardo de la voz. |
| `--music bgm.mp3`, `--music-volume 0.12` | Música de fondo mezclada y normalizada. |
| `--original-volume 0.25` / `--no-original-audio` | Baja o quita el audio original. Si hay voz/música se baja solo (0.25 / 0.4). |
| `--burn-subtitles` + `--subtitle-lang es` + `--subtitle-model small` | Transcribe (faster-whisper local) y quema los subtítulos. |

### Quitar silencios (`silence-cut`)

```bash
py -3 "{baseDir}/scripts/video_tool.py" silence-cut "C:\ruta\video.mp4" -o "C:\ruta\limpio.mp4" --quality fast
```

### Voz (`voice`)

```bash
py -3 "{baseDir}/scripts/video_tool.py" voice "Hola, soy CraftCode." -o "C:\ruta\voz.mp3" --voice es-ES-AlvaroNeural
edge-tts --list-voices          # ver todas las voces disponibles
```

Voces recomendadas: `es-ES-AlvaroNeural` (hombre, España), `es-ES-ElviraNeural` (mujer, España),
`es-MX-JorgeNeural` / `es-MX-DaliaNeural` (México), `es-AR-TomasNeural`, `es-CO-SalomeNeural`,
`en-US-AndrewNeural` / `en-US-AriaNeural`, `pt-BR-FranciscaNeural`. Requiere Internet.

### Subtítulos (`subtitles`)

```bash
# Solo crear el SRT
py -3 "{baseDir}/scripts/video_tool.py" subtitles "C:\ruta\video.mp4" --subtitle-lang es -o "C:\ruta\video.srt"
# Transcribir y quemar en una sola orden
py -3 "{baseDir}/scripts/video_tool.py" subtitles "C:\ruta\video.mp4" --burn --subtitle-lang es --quality fast -o "C:\ruta\subtitulado.mp4"
```

El modelo `small` ya está en caché local; `--subtitle-model base` o `tiny` tarda menos; `medium` es más preciso pero lento. Revisa el SRT generado antes de quemarlo si el audio tiene nombres propios o ruido.

### Mezclar solo audio (`mix`)

```bash
py -3 "{baseDir}/scripts/video_tool.py" mix "C:\ruta\video.mp4" --voice-audio voz.mp3 --music bgm.mp3 -o "C:\ruta\final.mp4"
```

## Recetas con ffmpeg directo

```bash
# Recortar sin recodificar (rápido y sin pérdida)
ffmpeg -ss 00:00:10 -to 00:00:25 -i in.mp4 -c copy out.mp4

# Unir clips del mismo formato
printf "file 'a.mp4'\nfile 'b.mp4'\n" > lista.txt && ffmpeg -f concat -safe 0 -i lista.txt -c copy out.mp4

# Unir clips distintos (re-codifica para normalizar)
ffmpeg -i a.mp4 -i b.mp4 -filter_complex "[0:v][0:a][1:v][1:a]concat=n=2:v=1:a=1[v][a]" -map "[v]" -map "[a]" out.mp4

# Comprimir para web 1080p
ffmpeg -i in.mp4 -c:v libx264 -crf 24 -preset fast -pix_fmt yuv420p -c:a aac -b:a 128k -movflags +faststart out.mp4

# GIF con buena paleta (5 s, 12 fps, 480 px de ancho)
ffmpeg -ss 00:00:02 -t 5 -i in.mp4 -vf "fps=12,scale=480:-1:flags=lanczos,palettegen" paleta.png
ffmpeg -ss 00:00:02 -t 5 -i in.mp4 -i paleta.png -lavfi "fps=12,scale=480:-1:flags=lanczos[x];[x][1:v]paletteuse" out.gif

# Velocidad x2 (vídeo y audio sincronizados)
ffmpeg -i in.mp4 -filter_complex "[0:v]setpts=0.5*PTS[v];[0:a]atempo=2.0[a]" -map "[v]" -map "[a]" -c:v libx264 -crf 20 -c:a aac out.mp4

# Poner audio nuevo y quitar el original
ffmpeg -i in.mp4 -i voz.mp3 -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k -shortest out.mp4

# Vertical 9:16 con fondo desenfocado
ffmpeg -i in.mp4 -filter_complex "[0:v]split[bg][fg];[bg]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,boxblur=24:2[bg];[fg]scale=1080:1920:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1" -c:v libx264 -crf 20 -c:a aac out.mp4

# Extraer 1 fotograma en el segundo 3
ffmpeg -ss 3 -i in.mp4 -frames:v 1 -q:v 2 frame.jpg

# Convertir a GIF/webm con transparencia (si parte de PNG/WebM alfa)
ffmpeg -i in.mov -c:v libvpx-vp9 -pix_fmt yuva420p -b:v 0 -crf 30 out.webm
```

## Reglas de calidad y velocidad

- **No recodifiques de más.** Para un simple recorte sin cambios usa ffmpeg directo con `-c copy`.
- Usa `--quality fast` mientras pruebas y sube a `balanced` o `best` para la entrega final.
- Pide `--max-height 1080` (o 720) si el original es 4K: editar en 4K es mucho más lento y no aporta en redes.
- Deja `--remove-silence` para grabaciones con pausas; en clips cortos no hace falta.
- El audio final se normaliza con `loudnorm` (EBU R128, −16 LUFS) y se mezcla a 48 kHz estéreo; así no satura.
- No descargues música con copyright de YouTube/Spotify. Si el usuario no da música, usa una pista libre (Pixabay Music, Free Music Archive CC0, etc.) o entrega sin música y dilo.
- La voz usa edge-tts (Internet). Si falla la red, avisa y entrega el vídeo sin voz o usa `--voice-audio`.
- Si la salida falla, lee el error real de ffmpeg y corrige; no ignores el fallo.
- Mantén nombres claros: `-o` o la carpeta `output/` junto al original con sufijo `-editado`.
- Para `-c copy` con recorte: coloca `-ss` antes de `-i` solo si el corte cae en un keyframe; si el primer frame sale negro o desfasado, recodifica con `libx264`.

## Problemas frecuentes

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| `edge-tts` falla o no da audio | Sin Internet o voz inexistente. | Prueba otra voz, revisa la red o usa `--voice-audio` con un audio local. |
| Los subtítulos salen en otro idioma o vacíos | Idioma mal indicado o audio muy bajo. | Usa `--subtitle-lang es`, sube el volumen del original o revisa si el modelo está descargado. |
| `faster-whisper` tarda mucho | Modelo grande o CPU lenta. | Usa `--subtitle-model base` o `tiny` y `--quality fast`. |
| Error de fuente al quemar texto/subtítulos | Falta la fuente o el filtro `subtitles` no encuentra el archivo. | Usa una fuente del sistema o `--title` con el filtro integrado; evita rutas con caracteres raros. |
| Dimensiones impares y falla libx264 | Algunos códecs exigen ancho/alto par. | Añade `-vf "scale=trunc(iw/2)*2:trunc(ih/2)*2"` o usa `--aspect`/`--max-height`. |
| Voz y vídeo desfasados tras velocidad | Se cambió uno sin el otro. | Usa `--speed` del script o aplica `setpts` + `atempo` al mismo tiempo. |
| Audio saturado o muy bajo | Mezcla sin normalizar. | Deja que el script aplique `loudnorm` o usa `--voice-volume`/`--music-volume` y verifica con `ffmpeg -af volumedetect`. |
| «No such filter: subtitles» | ffmpeg sin libass. | Instala un ffmpeg con libass o entrega el SRT aparte sin quemar. |
| El archivo de salida pesa muchísimo | CRF bajo/preset lento o 4K. | Sube CRF (20–24), baja `--max-height` y usa `-movflags +faststart`. |

## Verificación

```bash
py -3 "{baseDir}/scripts/video_tool.py" info "C:\ruta\salida.mp4"
```

Comprueba duración, resolución, tamaño y que `audio=si` cuando se pidió voz o música. Entrega la ruta final y lo que hiciste.

## Catálogo de skills de edición (enrutado)

- `video-editor` (esta): edición rápida, voz, música, subtítulos, silencios, formato.
- `hardcut`: edición creativa con efectos, ritmo y keyframes.
- `kinocut`: CLI `kino` para recortes, transiciones, plantillas y batch.
- `video-edit`: talking-head a short con QA.
- `smart-video-editor`: montaje de varios clips por EDL con títulos animados.
- `cut-video`: quitar silencios con editor visual `review.html`.
- `hyperframes`: animaciones HTML/GSAP a vídeo.
- `cinetic-studio`: películas de lanzamiento y motion design con guion y sonido.
- `cinetic`: kit Remotion para películas en proyectos React.

## Mejoras CraftCode 2026

- **Inspecciona siempre antes de tocar:** `video_tool.py info` y, si el archivo es raro, `ffprobe -v error -show_streams -show_format`. Decide con esos datos (duración, fps, audio, resolución).
- **Una pasada:** encadena todos los filtros en una sola ejecución de `edit`. Para cortes sin recodificar usa `-c copy`; si el frame inicial sale negro, recodifica.
- **Prueba rápido, entrega bien:** `--quality fast` para validar y `balanced`/`best` para el archivo final. En 4K baja a 1080p con `--max-height 1080` para ahorrar tiempo.
- **Voz y música:** genera la voz con `voice` y revisa que dure lo suficiente; mezcla con `mix` o `--voiceover`/`--music`. Comprueba que el resultado tenga `audio=si`.
- **Subtítulos:** revisa el SRT antes de quemarlo si hay nombres propios; si ffmpeg no trae libass, entrega el SRT aparte.
- **Verifica la salida:** `info` (duración, resolución, audio, tamaño) y extrae un fotograma (`ffmpeg -ss 2 -i salida.mp4 -frames:v 1 frame.jpg`) para mirarlo.
- **No sobrescribas originales:** escribe en `output/` o con sufijo `-editado`.
- **Proyecto `F:\Editor de Videos`:** contiene renders (`craftcode-promo.mp4`, `craftcode.mp4`, etc.), scripts (`film_short.py`, `short_overlay.py`) y un subproyecto `cinetic`. Reutiliza los renders existentes como material, guarda los nuevos en `output/` y no modifiques los MP4 originales. Si la pieza es Remotion/Cinetic usa la skill `cinetic` en esa carpeta; si es edición con ffmpeg usa esta skill con rutas absolutas.
- **Entrega:** ruta final, resumen de cambios (formato, duración, voz/música/subtítulos) y un fotograma o enlace para revisarlo.
