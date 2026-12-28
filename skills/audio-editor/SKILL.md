---
name: audio-editor
description: Editar audio localmente con ffmpeg: recortar, unir, cambiar de formato, normalizar volumen, quitar silencios, extraer audio de vídeo, fundidos y generar voz si hay un motor TTS instalado.
---

# Audio Editor (ffmpeg)

Trabaja sobre copias y verifica la salida con `ffprobe`.

```bash
# Inspeccionar
ffprobe -v error -show_entries format=duration,size:stream=codec_name,channels,sample_rate -of json in.mp3

# Recortar
ffmpeg -ss 00:00:05 -to 00:00:30 -i in.wav -c:a libmp3lame -q:a 2 out.mp3

# Convertir a MP3 192k
ffmpeg -i in.wav -c:a libmp3lame -b:a 192k out.mp3

# Unir dos audios
ffmpeg -i a.mp3 -i b.mp3 -filter_complex "[0:a][1:a]concat=n=2:v=0:a=1[a]" -map "[a]" out.mp3

# Normalizar volumen (EBU R128)
ffmpeg -i in.mp3 -af loudnorm=I=-16:TP=-1.5:LRA=11 -c:a libmp3lame -b:a 192k out.mp3

# Fundido de entrada y salida
ffmpeg -i in.mp3 -af "afade=t=in:st=0:d=1,afade=t=out:st=20:d=2" out.mp3

# Extraer el audio de un vídeo
ffmpeg -i in.mp4 -vn -c:a libmp3lame -b:a 192k out.mp3

# Quitar silencios largos (inicio y final)
ffmpeg -i in.wav -af "silenceremove=start_periods=1:start_silence=0.1:start_threshold=-50dB" out.wav
```

Consejos:
- Para voz, `mono -ar 44100` suele bastar; para música conserva estéreo.
- Si el usuario pide "más alto", usa `loudnorm` en vez de subir ganancia a mano.
- Si el archivo está corrupto, `ffmpeg` lo dirá; informa el error real.

## Verificación

```bash
ffprobe -v error -show_entries format=duration,size -of default=nw=1 out.mp3
```

Confirma que la duración y el tamaño son razonables y entrega la ruta final.
