---
name: animation-maker
description: Crear y editar animaciones: CSS/JS/SVG para web, animaciones GIF/WebM/MP4 con ffmpeg, sprites y transiciones de interfaz. Úsala cuando pidan animar un logo, un texto, un personaje o exportar una animación.
---

# Animation Maker

Elige el soporte según el destino:

- **Web / app** → HTML + CSS (`@keyframes`, `transition`) o SVG SMIL/JS. Sin
  dependencias externas salvo que el proyecto ya las use.
- **Archivo de vídeo o GIF** → renderiza la animación en un HTML local y
  captura con `ffmpeg` o crea los fotogramas con un script.
- **Lottie** → JSON de Lottie si el proyecto ya usa lottie-web.

## Animación web (ejemplo base)

```html
<style>
  .logo { animation: spin 2s linear infinite; transform-origin: 50% 50%; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .logo { animation: none; } }
</style>
```

Reglas:
- Usa `transform` y `opacity` (son aceleradas por GPU). Evita animar `width`,
  `top` o `margin`.
- Respeta `prefers-reduced-motion`.
- Define la duración y la curva (`ease-in-out`, `cubic-bezier(...)`) de forma
  explícita.

## GIF / WebM / MP4

Con fotogramas generados (Pillow):

```bash
python frames.py        # crea frames/frame-000.png, frame-001.png, ...
ffmpeg -framerate 24 -i frames/frame-%03d.png -c:v libx264 -pix_fmt yuv420p out.mp4
ffmpeg -framerate 24 -i frames/frame-%03d.png -vf "scale=480:-1:flags=lanczos" out.gif
```

Con SVG/Canvas en HTML, captura una grabación local (Playwright instalado):

```python
# graba N segundos del HTML y guarda vídeo
```

Si no hay Playwright, exporta fotogramas con Python y móntalos con ffmpeg. Un
GIF debe durar pocos segundos (< 10 s) y pesar poco (< 8 MB).

## Verificación

- Web: abre el HTML y revisa que no haya saltos ni parpadeos; comprueba que la
  animación tenga estado final.
- Archivo: `ffprobe` para MP4/WebM y `magick identify out.gif` para GIF (confirma
  el número de fotogramas y la duración).
- Entrega la ruta y explica cómo se reproduce.
