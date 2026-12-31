---
name: hyperframes
description: "Crear vídeos y animaciones con HTML + CSS + GSAP y renderizarlos a MP4/WebM/GIF/MOV con HyperFrames (`npx hyperframes`, v0.10.79, Node 24). Úsala para títulos animados, motion graphics, kinetic typography, explicativos, lower-thirds, overlays transparentes, composiciones con audio o cualquier pieza visual definida con código; también para previsualizar, validar (`check`), capturar frames (`snapshot`) y renderizar. Se combina con hardcut/video-editor para integrar el resultado en una edición mayor. Si solo quieres un título simple a MP4 sin navegador, usa animation-maker; para películas de lanzamiento con guion y sonido, cinetic-studio."
---

# HyperFrames — vídeo programático con HTML/CSS/GSAP

Crea piezas visuales como composiciones HTML/CSS/GSAP y las renderiza a vídeo real (MP4/WebM/MOV/GIF/PNG) con `npx --yes hyperframes` (requiere Node 22+ y ffmpeg en el PATH).

## Cuándo usarla

- Títulos animados, lower-thirds, contadores, gráficos, kinetic typography, explicativos o piezas visuales que quedan mejor definidas en HTML/CSS/GSAP que con filtros de ffmpeg.
- Overlays con transparencia (WebM/MOV con alfa, o secuencia PNG) para superponer en `hardcut` o `video-editor`.
- Si solo quieres un título simple a MP4 sin navegador, usa `animation-maker` (`title_card.py`).
- Si el usuario solo quiere editar metraje existente (cortes, ritmo, transiciones), usa `hardcut`, `video-editor` o `kinocut`; HyperFrames es para **crear** la pieza visual desde código.
- Para películas con guion, música y sonido, usa `cinetic-studio` (o `cinetic` si es un proyecto Remotion).

## Entorno (Windows / CraftCode / OpenCode)

- Comprueba el entorno una vez: `npx --yes hyperframes doctor` (Node, ffmpeg, Chrome).
- La primera vez que renderiza descarga `chrome-headless-shell` (puede tardar ~30–90 s). Si se queda atascado, reintenta o define `HYPERFRAMES_BROWSER_PATH` con un Chrome/Chromium instalado.
- `$env:HYPERFRAMES_NO_TELEMETRY = "1"` es opcional.
- No instales skills globales de HyperFrames sin permiso (`--skip-skills` al crear el proyecto).
- Trabaja en `output\hyperframes\<proyecto>` del proyecto actual (o en la carpeta que indique el usuario); no toques archivos originales ajenos. Deja el MP4 final junto al proyecto o en `output\`.

## Reglas de composición

- **Determinista:** nada de `Date.now()`, `Math.random()` ni `fetch` en runtime. Para "aleatoriedad" usa una semilla fija.
- **Timeline raíz pausada siempre:**
  `window.__timelines = window.__timelines || {}; window.__timelines["main"] = gsap.timeline({ paused: true });`
  Las timelines hijas añadidas a la raíz **no** deben ir pausadas.
- **Elementos temporizados:** `class="clip"`, `data-start`, `data-duration` (y `data-track-index` opcional). El contenedor raíz lleva `data-composition-id`, `data-start`, `data-duration`, `data-width`, `data-height`.
- Si dos bloques de texto se solapan a propósito, pon `data-layout-allow-overlap` en un contenedor interior (no en la raíz de la escena) para que `check` no marque `content_overlap`.
- El primer frame no debe estar vacío (es la miniatura): que el título ya se vea en t=0 (p. ej. `fromTo` de escala/blur sin opacidad 0) para evitar `first_frame_empty`.
- **Fuentes:** si usas una familia que el renderer no resuelve (p. ej. `Cascadia Code`, `Consolas`), `lint` falla con `font_family_without_font_face` y el vídeo sale con tipografía incorrecta. Solución verificada: carga la fuente con `<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&display=swap" rel="stylesheet">` y usa `font-family:"JetBrains Mono", monospace;` (familias de Google Fonts como `Inter`, `Roboto`, `Space Grotesk`, `JetBrains Mono` las resuelve automáticamente). Para render sin red, declara `@font-face` con un `.woff2` local o vendoriza GSAP y cambia el `<script src>`.
- GSAP por CDN: `https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js`.
- Diseño: respeta un margen seguro del 8 %, contraste alto (7:1 para texto nuevo como objetivo, nunca < 4.5:1), jerarquía clara y una sola idea por plano. Evita saturar y animaciones lineales aburridas; usa curvas exponenciales y deja que las escenas respiren.

## Flujo de trabajo verificado

```powershell
$env:HYPERFRAMES_NO_TELEMETRY = "1"
# 0) Desde la raíz del proyecto del usuario:
mkdir output\hyperframes -Force | Out-Null; cd output\hyperframes

# 1) Crear proyecto (ejemplos: blank, warm-grain, swiss-grid...)
npx --yes hyperframes init mi-proyecto --example blank --non-interactive --skip-skills --resolution landscape
#   resoluciones: landscape (1920x1080), portrait (1080x1920), square (1080x1080), landscape-4k, portrait-4k...

cd mi-proyecto
# 2) Editar index.html (y compositions/*.html si hay subcomposiciones)

# 3) Validar SIEMPRE antes de renderizar (lint + runtime + layout + motion + contraste)
npx --yes hyperframes check
#   Si hay errores de lint: npx --yes hyperframes lint  (corrígelos; no los ignores)

# 4) Ver frames concretos antes de renderizar
npx --yes hyperframes snapshot --at 0,1,2.5

# 5) Renderizar a MP4 (draft rápido / looks por defecto / delivery alta calidad)
npx --yes hyperframes render . -o "..\..\..\mi-proyecto.mp4" --fps 30 --quality draft

# 6) Verificar con ffprobe
ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height,r_frame_rate -of json "..\..\..\mi-proyecto.mp4"
```

Opciones útiles de `render`: `--format mp4|webm|mov|gif|png-sequence|hls`, `--quality draft|looks|delivery`, `--fps`, `--start`/`--end` (segundos), `-c compositions/intro.html`, `--crf`, `--workers`, `--strict` (bloquea si el lint falla). Salida esperada de un render corto en este PC: ~20 s para 4 s a 1080p30.

## Flujo por fases (recomendado)

1. **Brief de 5 líneas:** mensaje, formato/aspecto, duración, tono y texto exacto. Si falta algo, elige un valor razonable y anótalo.
2. **Storyboard en escenas:** 3–6 escenas con duración y qué se mueve en cada una (entrada, hold, salida) y cómo se encadenan.
3. **Composición:** crea el proyecto, escribe HTML/CSS y una timeline GSAP por escena. Nada de código aleatorio en runtime.
4. **Validación:** `check` sin errores; `snapshot` en t=0, medio y final para revisar legibilidad, recortes y contraste.
5. **Render de prueba:** `--quality draft --fps 30`; revisa con `ffprobe` y, si puedes, extrae frames con `npx hyperframes snapshot` o `ffmpeg -vf fps=2`.
6. **Entrega:** render `looks`/`delivery` si va a redes o cliente; guarda el MP4 final y el proyecto editable.
7. **Verificación final:** duración, resolución, fps, audio (si pidió), tamaño y primeras/últimas imágenes correctas.

## Plantilla mínima de composición (verificada: `check` 0 errores / 0 warnings, contraste 10/10)

```html
<!doctype html>
<html lang="es" data-resolution="landscape">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=1920, height=1080">
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.15.0/dist/gsap.min.js"></script>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;700&display=swap" rel="stylesheet">
    <style>
      html, body { margin:0; width:1920px; height:1080px; overflow:hidden; background:#0a0e17; color:#e5edf5; font-family:"JetBrains Mono", monospace; }
      #root { width:100%; height:100%; display:flex; align-items:center; justify-content:center; }
      .title { display:flex; align-items:baseline; font-size: clamp(2.2rem, 6vw, 4.5rem); font-weight:700; letter-spacing:0.02em; white-space:nowrap; }
      .prompt { color:#4ade80; text-shadow:0 0 18px rgba(74,222,128,0.55); }
      .cursor { display:inline-block; width:0.55ch; height:1.05em; margin-left:0.15ch; background:#4ade80; box-shadow:0 0 14px rgba(74,222,128,0.8); transform:translateY(0.12em); animation:blink 0.9s steps(1,end) infinite; }
      @keyframes blink { 0%,55% {opacity:1;} 56%,100% {opacity:0;} }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="4" data-width="1920" data-height="1080">
      <div class="title">
        <span class="prompt">&gt;&gt;</span><span class="typed">CraftCode&nbsp;Project</span><span class="cursor"></span>
      </div>
    </div>
    <script>
      window.__timelines = window.__timelines || {};
      const tl = gsap.timeline({paused: true});
      tl.fromTo(".typed", {width:0}, {width:"16ch", duration:2, ease:"power2.out"}, 0);
      tl.to(".prompt", {opacity:0.65, duration:0.5, yoyo:true, repeat:3, ease:"sine.inOut"}, 0);
      tl.to({}, {duration:0.01}, 4);
      window.__timelines["main"] = tl;
      tl.seek(0);
    </script>
  </body>
</html>
```

## Recetas frecuentes

### Lower-third (barra baja)

Añade un contenedor `.lower-third` fijo abajo a la izquierda dentro del margen del 8 %, con fondo sólido oscuro y texto claro. Anímalo con `tl.fromTo(".lower-third", {x:-80, opacity:1}, {x:0, duration:0.5, ease:"power3.out"}, 0.2)` y sácalo con `x:80, opacity:0` en el último 0.5 s. Evita texto sobre vídeo sin contraste.

### Contador numérico

Usa un objeto JS (`const total = {value: 0}`) y `gsap.to(total, { value: 1280, duration: 1.6, ease:"power2.out", onUpdate: () => { /* actualizar textContent */ } })` dentro de la timeline. Formatea con `Intl.NumberFormat("es-ES")`.

### Overlay transparente

Crea el proyecto con resolución landscape/portrait, fondo `transparent` en `html, body` y renderiza con `--format webm` o `--format mov` (según necesites alfa). Verifica el canal alfa con `ffprobe` o `magick identify` (no aplica a WebM con `ffprobe` simple; si dudas, renderiza secuencia PNG y comprueba alfa en un frame).

### Música o locución

Añade un elemento `<audio class="clip" data-start="0" data-duration="4" src="audio.mp3"></audio>` (o usa `data-has-audio` en vídeo). Comprueba que el MP4 final tiene pista de audio con `ffprobe` y que dura lo mismo que el vídeo.

### Multiescena

Usa subcomposiciones: `data-composition-src="compositions/otra.html"` o timelines por escena con `data-start`/`data-duration`. Para audio o vídeo dentro de la composición: `<video class="clip" data-start="0" data-duration="5" data-has-audio="true" src="...">` (sin `muted` si lleva sonido; `muted` para b-roll silencioso).

## Solución de problemas comunes

| Síntoma | Causa / solución |
| --- | --- |
| `font_family_without_font_face` en `lint` | La fuente no está en la lista auto-resuelta. Usa una familia de Google Fonts con `<link rel="stylesheet">` (ver plantilla) o declara `@font-face` con un `.woff2` local. |
| `first_frame_empty` | El frame 0 está vacío: haz que el título ya se vea en t=0 (`fromTo` de escala/blur sin opacidad 0). |
| `content_overlap` | Textos que se solapan a propósito: añade `data-layout-allow-overlap` al contenedor interior, no a la raíz. |
| `Missing class="clip"` / timeline no avanza | Revisa `class="clip"`, `data-start`, `data-duration` y que `window.__timelines["main"]` exista y no esté pausada como hija. |
| El render ignora errores de lint | Por defecto continúa tras un error de lint. Corrige `lint` o usa `--strict` para que aborte. |
| El render se queda en "download" / no encuentra Chrome | Reintenta, ejecuta `npx --yes hyperframes doctor` o exporta `HYPERFRAMES_BROWSER_PATH` con un Chrome instalado. |
| Sin red | Vendoriza GSAP (`gsap.min.js` local) y declara fuentes locales con `@font-face`; descarga la fuente antes si puedes. |
| El render no coincide con la previsualización | Diferencias de fuentes/Chrome: usa `--docker` o verifica `snapshot --at ...` con `check`. |
| El MP4 sale sin audio | El `<audio>`/`<video>` no tiene `class="clip"` o le falta `data-duration`, o está `muted`. Corrige y vuelve a renderizar. |
| Colores lavados o contraste bajo | Ajusta el fondo y el color del texto; comprueba el contraste y evita grises sobre negros. |
| Se corta el final de la animación | La timeline dura más que `data-duration`. Iguala la duración o añade un `tl.to({}, {duration:0.01}, total)` al final. |

## Documentación y ayuda

- `npx --yes hyperframes docs data-attributes|gsap|compositions|rendering|examples|troubleshooting` (referencia local sin red).
- `npx --yes hyperframes <comando> --help` para opciones exactas.
- `npx --yes hyperframes preview --background`, `preview --status`, `preview --stop` para abrir/cerrar Studio local.

## Lista de verificación final

- [ ] `check` sin errores (usa `--strict` en la entrega si es posible).
- [ ] `snapshot` en inicio, medio y final revisado: texto legible, sin solapes ni cortes.
- [ ] MP4/WebM/GIF final existe y `ffprobe` confirma duración, resolución, fps y audio si aplica.
- [ ] Si es overlay, transparencia verificada.
- [ ] Ruta final entregada y proyecto editable conservado.

## Mejoras CraftCode 2026

- Ejecuta `check` antes de renderizar y corrige cualquier error.
- Usa `snapshot` para revisar 2–3 momentos clave antes del render completo.
- Renderiza con la resolución y fps pedidos; verifica el MP4 con `ffprobe`.
- Si la pieza se integra en una edición mayor, exporta con fondo transparente (WebM/ProRes) si la plantilla lo permite.
- Entrega el vídeo y el proyecto fuente.
