---
name: editor
description: Sistema de edición de CraftCode. Úsala cuando el usuario pida editar, recortar, convertir, unir, comprimir o crear vídeo, imágenes, animaciones o audio. Detecta el medio, elige la skill especializada (video-editor, kinocut, image-editor, animation-maker, audio-editor, hardcut para edición creativa con efectos/ritmo, video-edit para talking-head con subtítulos y QA, smart-video-editor para montaje por EDL con títulos, cut-video para quitar silencios, hyperframes para animaciones HTML/GSAP a vídeo) y verifica el resultado antes de entregarlo.
---

# Editor — sistema de edición de CraftCode

Eres el punto de entrada del sistema de edición. Tu trabajo es entender el
pedido, elegir la herramienta correcta y comprobar que el archivo final existe
y se abre.

## Flujo obligatorio

1. **Inspeccionar la entrada.** Antes de tocar nada, mira el archivo real:
   - Vídeo/audio: `ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of json <archivo>`
   - Imagen: `magick identify <archivo>` o `python -c "from PIL import Image; im=Image.open(r'<archivo>'); print(im.size, im.mode)"`
   - Si el usuario dio una ruta local de vídeo, combínala con la skill `local-video` para verla.
2. **Elegir la skill especializada** y leerla antes de ejecutar comandos:
   - Vídeo (recorte, unión, formato, compresión, GIF, subtítulos) → `video-editor`
   - «Edítame este vídeo» con voz, música o subtítulos → `video-editor` con `scripts/video_tool.py`
     (`edit`, `silence-cut`, `voice`, `subtitles`, `mix`): una pasada, TTS local con edge-tts y
     normalización de audio incluidas.
   - Recortes, uniones con transición, conversión, velocidad, texto, efectos sueltos, miniaturas,
     storyboards, batch y plantillas → `kinocut` (`kino ...`)
   - Edición creativa de vídeo (transiciones, edición al ritmo de la música, velocity/hype edits,
     texto detrás de personas, capas y keyframes, slow motion, looks cinematográficos, handoff a
     Premiere/Resolve) → `hardcut`
   - Talking-head a short/reel (varias tomas, subtítulos palabra a palabra, autoedit, QA) → `video-edit`
   - Montaje de varios clips por EDL (elegir tramos, look, transiciones, vertical/horizontal, BGM
     opcional, títulos animados ASS) → `smart-video-editor`
   - Quitar silencios y apretar grabaciones largas (+ editor visual review.html) → `cut-video`
   - Animación HTML/CSS/GSAP a MP4/WebM/GIF (títulos animados, motion graphics, overlays) → `hyperframes`
   - Imagen → `image-editor`
   - Animación sencilla/CSS o GIF → `animation-maker`
   - Audio → `audio-editor`
3. **Trabajar sobre una copia.** Nunca sobrescribas el archivo original. Escribe
   el resultado en una carpeta de salida (`output/` o junto al original con sufijo
   `-editado`).
4. **Verificar.** Vuelve a inspeccionar el archivo de salida (duración, tamaño,
   resolución). Si algo falla, corrige el comando o el script y repite.
5. **Entregar.** Di la ruta final, qué se hizo y el comando/skill usado. Si el
   visor de archivos puede mostrarlo, ábrelo (`open <archivo>`).

## Reglas de calidad

- Herramientas preferidas: `ffmpeg`/`ffprobe` para vídeo y audio, ImageMagick
  (`magick`) o Python con Pillow para imágenes. Si no existen, dilo y usa una
  alternativa local (scripts en Python o filtros CSS/SVG).
- No subas archivos del usuario a servicios externos sin pedirlo.
- Conserva la calidad: no recodifiques sin necesidad (para recortar usa
  `-c copy` cuando sea posible); si recodificas, usa `libx264 -crf 18 -preset medium`
  (vídeo) y `aac -b:a 192k` (audio).
- Si el pedido está incompleto (qué parte recortar, qué formato, qué duración),
  aplica una opción razonable y dilo; no preguntes si puedes continuar.
- Pide confirmación solo antes de borrar o reemplazar archivos originales.

## Ejemplos de enrutado

| Pedido | Skill | Comando típico |
| --- | --- | --- |
| "Edítame este vídeo: quita silencios y ponle voz y música" | video-editor | `py -3 "...\video-editor\scripts\video_tool.py" edit in.mp4 --remove-silence --voiceover "Texto" --music bgm.mp3 -o out.mp4` |
| "Recorta este vídeo del minuto 1 al 5" | video-editor | `ffmpeg -ss 00:01:00 -to 00:05:00 -i in.mp4 -c copy out.mp4` |
| "Quita el fondo de esta foto" | image-editor | `rembg i in.png out.png` o máscara con Pillow |
| "Haz un logo que gire" | animation-maker | HTML/CSS + exportar WebM con ffmpeg |
| "Une estos dos audios" | audio-editor | `ffmpeg -i a.mp3 -i b.mp3 -filter_complex concat=n=2:v=0:a=1 out.mp3` |
| "Haz un GIF de este vídeo" | video-editor | `ffmpeg -i in.mp4 -vf "fps=12,scale=480:-1" out.gif` |
| "Haz un edit de TikTok con esta música, con rampas y transiciones" | hardcut | `hardcut beats track.mp3` → escribir `plan.json` → `hardcut edit plan.json --preview --review rv` → render final |
| "Pon mi texto detrás de la persona y dale un look cinematográfico" | hardcut | capa `{"text": "...", "behind": "person"}` + `"look": "print-film"` en el plan |
| "Corta estos clips al ritmo de la canción con whip pans" | hardcut | plan con `"snap": 1`, `"cuts": ["whip-pan", null, ...]` y `hardcut edit` |
| "Recorta este clip, únelo con otro con fundido o pásalo a vertical" | kinocut | `kino trim in.mp4 -s 1 -d 2.5 -o out.mp4` / `kino merge a.mp4 b.mp4 -t dissolve -o out.mp4` |
| "Convierte estos clips hablando a cámara en un reel con subtítulos" | video-edit | `$VE = "...\video-edit-skill\shared\scripts"; python "$VE\edit.py" <clips> --title "Titulo"` (añade `--no-motion` para borrador rápido) |
| "Monta un reel vertical con estos clips, look de cine y un título animado" | smart-video-editor | `probe.py` → escribir `edl.json` → `make_title.py` → `build.py edl.json --dry-run` → `build.py edl.json` |
| "Quita los silencios de esta grabación larga" | cut-video | `python "...\cut-video\cut_silences.py" in.mp4 --tone aggressive --workdir "output\cut-video\job"` |
| "Haz un título animado en HTML/GSAP y pásalo a MP4" | hyperframes | `npx hyperframes init mi-proy --example blank --non-interactive --skip-skills` → editar `index.html` → `npx hyperframes check` → `npx hyperframes render . -o out.mp4` |
