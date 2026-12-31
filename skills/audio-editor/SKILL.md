---
name: audio-editor
description: "Editar audio localmente con ffmpeg: recortar, unir, cambiar de formato, normalizar volumen, quitar silencios, extraer audio de vídeo, fundidos, mezclar pistas, cambiar velocidad y generar voz con TTS si hay un motor instalado. Úsala para cualquier edición de audio o podcast."
---

# Audio Editor (ffmpeg)

Trabaja siempre sobre copias y verifica la salida con `ffprobe`. No sobrescribas el original.

## Flujo

1. **Inspeccionar** el archivo: duración, códec, canales, frecuencia y tamaño.
2. **Elegir** la receta o cadena de recetas según el pedido.
3. **Ejecutar** sobre una copia con salida en `output/` o junto al original con sufijo `-editado`.
4. **Verificar** con `ffprobe` y, si toca volumen, con `volumedetect`/`ebur128`.
5. **Entregar** la ruta y un resumen breve.

```bash
# Inspeccionar
ffprobe -v error -show_entries format=duration,size,bit_rate:stream=codec_name,channels,sample_rate -of json in.mp3
```

## Recetas esenciales

```bash
# Recortar (re-codifica para que el corte sea exacto)
ffmpeg -ss 00:00:05 -to 00:00:30 -i in.wav -c:a libmp3lame -q:a 2 out.mp3
ffmpeg -ss 00:00:05 -t 00:00:25 -i in.wav -c:a pcm_s16le out.wav

# Convertir a MP3 192k (mono o estéreo según destino)
ffmpeg -i in.wav -c:a libmp3lame -b:a 192k out.mp3
ffmpeg -i in.mp3 -ac 1 -ar 44100 -c:a libmp3lame -b:a 128k voz.mp3

# Cambiar formato: AAC, OGG, FLAC, WAV
ffmpeg -i in.wav -c:a aac -b:a 192k out.m4a
ffmpeg -i in.wav -c:a libvorbis -q:a 5 out.ogg
ffmpeg -i in.wav -c:a flac out.flac
ffmpeg -i in.mp3 -ar 48000 -ac 2 -c:a pcm_s16le out.wav

# Unir dos audios (mismo formato y parámetros)
ffmpeg -i a.mp3 -i b.mp3 -filter_complex "[0:a][1:a]concat=n=2:v=0:a=1[a]" -map "[a]" -c:a libmp3lame -q:a 2 out.mp3

# Unir con fundido cruzado de 1 s
ffmpeg -i a.mp3 -i b.mp3 -filter_complex "[0:a][1:a]acrossfade=d=1:c1=tri:c2=tri[a]" -map "[a]" out.mp3

# Fundido de entrada y salida
ffmpeg -i in.mp3 -af "afade=t=in:st=0:d=1,afade=t=out:st=20:d=2" -c:a libmp3lame -q:a 2 out.mp3

# Extraer el audio de un vídeo
ffmpeg -i in.mp4 -vn -c:a libmp3lame -b:a 192k out.mp3

# Cambiar velocidad (mantiene el tono)
ffmpeg -i in.wav -filter_complex "atempo=1.25" out.wav
# Para 2x o más, encadena atempo: 0.5*PTS... p. ej. 3x → atempo=1.5,atempo=2.0
```

## Normalizar volumen

```bash
# Medir primero (EBU R128)
ffmpeg -i in.mp3 -af loudnorm=I=-16:TP=-1.5:LRA=11:print_format=summary -f null -

# Normalizar en una pasada (bueno para voz/podcast)
ffmpeg -i in.mp3 -af loudnorm=I=-16:TP=-1.5:LRA=11 -c:a libmp3lame -b:a 192k out.mp3

# Subir solo el pico si el audio es muy bajo
ffmpeg -i in.wav -af "volume=6dB" out.wav
```

- Para voz hablada usa `I=-16` (o `-14` para redes); para música `I=-14` a `-12`.
- Si el resultado satura, sube `TP` (pico verdadero) a `-1.0` o baja la ganancia.
- `loudnorm` en audios muy cortos (< 3 s) puede fallar: usa `dynaudnorm` o `volume`.

## Quitar silencios

```bash
# Silencios al inicio y al final (deja 0.1 s de margen)
ffmpeg -i in.wav -af "silenceremove=start_periods=1:start_silence=0.1:start_threshold=-50dB" out.wav

# Silencios también en medio (corta pausas mayores de 0.6 s por debajo de -40 dB)
ffmpeg -i in.wav -af "silenceremove=start_periods=1:start_duration=0.1:start_threshold=-40dB:stop_periods=-1:stop_duration=0.6:stop_threshold=-40dB:stop_silence=0.15" out.wav
```

Comprueba siempre la duración antes y después: si recorta demasiado, baja el umbral (p. ej. `-50dB`) o sube `stop_duration`.

## Mezclar voz y música

```bash
# Voz principal + música al 15 %, sin picos (sidechain/compresor opcional)
ffmpeg -i voz.mp3 -i musica.mp3 -filter_complex "[1:a]volume=0.15[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2,loudnorm=I=-16:TP=-1.5:LRA=11[a]" -map "[a]" -c:a libmp3lame -b:a 192k out.mp3

# Música con fundido de salida bajo la voz
ffmpeg -i voz.mp3 -i musica.mp3 -filter_complex "[1:a]volume=0.15,afade=t=out:st=25:d=3[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2[a]" -map "[a]" -c:a aac -b:a 192k out.m4a
```

## Voz (TTS)

Si el usuario pide voz y hay motor instalado:

```bash
# edge-tts (requiere Internet; instalar con: py -3 -m pip install edge-tts)
edge-tts --voice es-ES-AlvaroNeural --text "Hola, esto es una prueba." --write-media voz.mp3
edge-tts --list-voices

# Alternativa local sin Internet (si está instalado)
espeak-ng -v es -s 150 -w voz.wav "Hola, esto es una prueba."
```

Si no hay motor o falla la red, dilo y entrega el audio sin voz o pide un archivo de voz al usuario. No inventes una voz sintética con calidad falsa.

## Lote y verificación

```bash
# Convertir todos los WAV de una carpeta a MP3 192k
for f in *.wav; do ffmpeg -y -i "$f" -c:a libmp3lame -b:a 192k "${f%.wav}.mp3"; done

# Verificar salida
ffprobe -v error -show_entries format=duration,size:stream=codec_name,channels,sample_rate -of json out.mp3
ffmpeg -i out.mp3 -af volumedetect -f null - 2>&1 | grep -E "mean_volume|max_volume"
```

## Problemas frecuentes

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| El corte con `-c copy` suena mal o no cuadra | El mp3/AAC no permite cortes exactos sin recodificar. | Usa `-c:a libmp3lame -q:a 2` o `pcm_s16le` y coloca `-ss`/`-to` antes de `-i`. |
| `Unknown encoder 'libmp3lame'` | ffmpeg sin MP3. | Convierte a AAC (`-c:a aac`) o WAV; revisa tu instalación. |
| El audio unido se oye cortado o desfasado | Diferente frecuencia de muestreo/canales. | Normaliza antes: `-ar 48000 -ac 2` en ambos archivos. |
| El volumen no cambia con `loudnorm` | Audio demasiado corto o pico ya al máximo. | Usa `volume=3dB` o `dynaudnorm`; mide con `volumedetect`. |
| `silenceremove` se come palabras | Umbral o duración demasiado agresivos. | Baja a `-45dB`/`-50dB` y `stop_duration=0.8`. |
| edge-tts no responde | Sin Internet o bloqueo del servicio. | Avisa, ofrece `--voice-audio` o `espeak-ng` si está instalado. |
| El archivo final pesa demasiado | Bitrate alto o WAV. | Usa `-b:a 128k` para voz o `-b:a 192k` para música; WAV solo si se pide sin pérdida. |

## Lista de verificación

- [ ] Original intacto; salida en ruta nueva.
- [ ] `ffprobe` confirma duración, códec y canales esperados.
- [ ] Volumen razonable (sin clipping) si se normalizó o mezcló.
- [ ] Si se pidió TTS, el audio de voz está presente y se entiende.
- [ ] Se indica la ruta final en la respuesta.

## Mejoras CraftCode 2026

- **Inspecciona primero** con `ffprobe`: formato, duración, canales y frecuencia de muestreo.
- **Una sola pasada de ffmpeg** cuando sea posible: encadena filtros (`atrim`, `loudnorm`, `afade`, `silenceremove`, `acrossfade`) en vez de re-codificar varias veces.
- **Normaliza con cuidado:** usa `loudnorm=I=-16:TP=-1.5:LRA=11` para voz/podcast y comprueba que no recorta.
- **Verifica la salida** con `ffprobe` y revisa el volumen (`volumedetect`). Conserva el original salvo que el usuario pida sobrescribir.
- **Entrega** el archivo final con su duración, formato y qué se hizo.
