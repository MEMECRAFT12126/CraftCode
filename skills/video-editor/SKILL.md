---
name: video-editor
description: Editor de vídeo de CraftCode con ffmpeg, voz (TTS), música, subtítulos y limpieza automática de silencios. Úsala cuando el usuario diga «edítame este vídeo», pida recortar, unir, acelerar, cambiar formato, poner voz o música, subtitular, quitar silencios, comprimir, GIF o cualquier edición de vídeo local.
---

# Video Editor (ffmpeg + voz + sonido)

Herramienta principal: `scripts/video_tool.py`. Hace la edición en **una sola pasada**
de vídeo cuando no hay subtítulos (y como máximo dos si se queman subtítulos). Trabaja
siempre sobre una copia y **nunca sobrescribas el original**.

```bash
# Inspeccionar
py -3 "{baseDir}/scripts/video_tool.py" info "C:\ruta\video.mp4"
```

## Flujo obligatorio cuando dicen «edítame este vídeo»

1. **Mira el archivo** con `info`. Anota duración, resolución, fps y si tiene audio.
2. **Decide** el montaje según lo que pida el usuario:
   - «quítale los silencios / las pausas» → `silence-cut`.
   - «ponle voz / nárralo / hazle una voz» → `edit --voiceover "texto"` (voz TTS con edge-tts) o `voice` + `--voice-audio`.
   - «ponle música» → `edit --music bgm.mp3` (se mezcla solo y se normaliza el volumen).
   - «ponle subtítulos» → `edit --burn-subtitles` (transcribe con faster-whisper y los quema).
   - vertical 9:16 / horizontal 16:9 / recortar → `--aspect 9:16 --fill blur`.
   - Si no concreta, aplica un montaje razonable: quita silencios si son largos, deja un formato limpio y añade música/voz solo si lo pidió; dilo.
3. **Ejecuta** `edit` (o `silence-cut`) con `--quality fast` para pruebas y `balanced`/`best` para la entrega.
4. **Verifica** la salida con `info` y revisa duración, resolución y audio.
5. **Entrega** la ruta final y un resumen de lo que se hizo.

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

El modelo `small` ya está en caché local; `--subtitle-model base` o `tiny` tarda menos.

### Mezclar solo audio (`mix`)

```bash
py -3 "{baseDir}/scripts/video_tool.py" mix "C:\ruta\video.mp4" --voice-audio voz.mp3 --music bgm.mp3 -o "C:\ruta\final.mp4"
```

## Reglas de calidad y velocidad

- **No recodifiques de más.** Para un simple recorte sin cambios usa ffmpeg directo con `-c copy`:
  `ffmpeg -ss 00:00:10 -to 00:00:25 -i in.mp4 -c copy out.mp4`.
- Usa `--quality fast` mientras pruebas y sube a `balanced` o `best` para la entrega final.
- Pide `--max-height 1080` (o 720) si el original es 4K: editar en 4K es mucho más lento y no aporta en redes.
- Deja `--remove-silence` para grabaciones con pausas; en clips cortos no hace falta.
- El audio final se normaliza con `loudnorm` (EBU R128, −16 LUFS) y se mezcla a 48 kHz estéreo; así no satura.
- No descargues música con copyright de YouTube/Spotify. Si el usuario no da música, usa una pista libre
  (Pixabay Music, Free Music Archive CC0, etc.) o entrega sin música y dilo.
- La voz usa edge-tts (Internet). Si falla la red, avisa y entrega el vídeo sin voz o usa `--voice-audio`.
- Si la salida falla, lee el error real de ffmpeg y corrige; no ignores el fallo.
- Mantén nombres claros: `-o` o la carpeta `output/` junto al original con sufijo `-editado`.

## Flujo con ffmpeg directo (sin el script)

```bash
# Recortar sin recodificar (rápido y sin pérdida)
ffmpeg -ss 00:00:10 -to 00:00:25 -i in.mp4 -c copy out.mp4
# Unir clips del mismo formato
printf "file 'a.mp4'\nfile 'b.mp4'\n" > lista.txt && ffmpeg -f concat -safe 0 -i lista.txt -c copy out.mp4
# Comprimir
ffmpeg -i in.mp4 -c:v libx264 -crf 24 -preset fast -c:a aac -b:a 128k out.mp4
# GIF
ffmpeg -ss 00:00:02 -t 5 -i in.mp4 -vf "fps=12,scale=480:-1:flags=lanczos" out.gif
# Velocidad x2
ffmpeg -i in.mp4 -filter_complex "[0:v]setpts=0.5*PTS[v];[0:a]atempo=2.0[a]" -map "[v]" -map "[a]" out.mp4
```

## Verificación

```bash
py -3 "{baseDir}/scripts/video_tool.py" info "C:\ruta\salida.mp4"
```

Comprueba duración, resolución, tamaño y que `audio=si` cuando se pidió voz o música.

## Catálogo de skills de edición (enrutado)

- `video-editor` (esta): edición rápida, voz, música, subtítulos, silencios, formato.
- `hardcut`: edición creativa con efectos, ritmo y keyframes.
- `kinocut`: CLI `kino` para recortes, transiciones, plantillas y batch.
- `video-edit`: talking-head a short con QA.
- `smart-video-editor`: montaje de varios clips por EDL con títulos animados.
- `cut-video`: quitar silencios con editor visual `review.html`.
- `hyperframes`: animaciones HTML/GSAP a vídeo.
