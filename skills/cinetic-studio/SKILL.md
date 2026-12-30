---
name: cinetic-studio
description: "Dirección de cine y motion design para CraftCode y OpenCode: escribe el guion, anima tipografía y arte, sincroniza música y efectos y revisa el export. Úsala para películas de lanzamiento, anuncios de producto, demos de software, actualizaciones, kinetic typography, historias visuales, transiciones gráficas, VFX y montaje al ritmo. Entrega MP4 y código editable; para títulos cortos HTML/CSS usa hyperframes."
license: MIT
---

# Cinetic Studio 3.1

Deliver a playable film and editable source outside this folder. Make its point clear on mute. Put the best idea into the movement.

## CraftCode · inicio rápido

> Adaptación para CraftCode y OpenCode en Windows. El resto de esta guía sigue siendo la referencia creativa y técnica.

**Flujo CraftCode en 7 pasos:**

1. **Entiende el brief** (audiencia, mensaje, duración, idioma, formato y marca). Si falta algo, elige un valor razonable y anótalo en `BRIEF.md`.
2. **Comprueba el entorno** con `check_env.py`; si falta una dependencia, instálala solo si el usuario lo permite y vuelve a comprobar.
3. **Escribe el guion y los beats** (`BRIEF.md`, `BEATS.md`): una sola idea, ritmo claro, texto legible sin sonido y un cierre que se recuerde.
4. **Haz una prueba corta primero** con `graphic_study.py` en 720p o 8 s para validar fuentes, colores y render antes del montaje completo.
5. **Construye la pieza** en `output\cinetic\<proyecto>\` con los scripts de la skill; no toques originales ni archivos internos de la skill.
6. **Revisa de verdad**: `ffprobe` para duración/resolución/códecs y `review.py` para fotogramas, legibilidad, saltos, silencios y clipping de audio. Corrige y repite.
7. **Entrega** el MP4 final, el póster, `BRIEF.md`, `BEATS.md`, `CREDITS.md` y la carpeta editable, con la ruta final en la respuesta.

**Calidad mínima antes de entregar:** sin fotogramas vacíos ni texto cortado, una sola línea legible a la vez, contraste suficiente, movimiento continuo sin saltos, audio sin saturar y con la música equilibrada bajo la voz, cierre con al menos 1 s de respiración. Si el usuario pide cambios, conserva lo aprobado y entrega una versión nueva (no sobrescribas la anterior).

**Errores típicos en Windows:** rutas con espacios sin comillas, `py` no encontrado (usa `py -3` o `python`), fuentes fuera de `C:\Windows\Fonts`, y `ffmpeg` sin `ffprobe` en el PATH. Comprueba `check_env.py` antes de culpar al render.

**Dónde vive.** En `~/.config/opencode/skill/cinetic-studio` (la usan OpenCode y la app CraftCode) y en `skills/cinetic-studio` del repositorio CraftCode (viaja con la app). Mantén las dos copias iguales.

**Comprueba el entorno antes de empezar** (`<S>` = la carpeta `scripts` de esta skill):

```powershell
py -3 "<S>/check_env.py"
py -3 -m pip install numpy scipy skia-python uharfbuzz opencv-python-headless Pillow
```

- Se necesita Python 3.10+, `ffmpeg`/`ffprobe` con libx264, `numpy`, `scipy`, `skia-python`, `uharfbuzz` y `opencv-python-headless`. `Pillow` y `playwright` son opcionales (`playwright` solo para `canvas_movie.py`).
- En este PC ya están instalados Python 3.11, ffmpeg 9.1, numpy, scipy, skia-python, uharfbuzz, opencv-python-headless y Pillow. El navegador se descarga aparte si usas `canvas_movie.py`.
- **Trabaja en** `output\cinetic\<proyecto>\` dentro del proyecto del usuario. Nunca sobrescribas originales ni archivos de la skill; deja el MP4 final, el póster y los documentos en la carpeta del proyecto.
- **Prueba de humo (8 s, silenciosa):**
  `py -3 "<S>/graphic_study.py" --font "C:\Windows\Fonts\segoeui.ttf" --sheet output\cinetic\prueba\study.png --movie output\cinetic\prueba\study.mp4`
- **Verifica siempre la entrega:**
  `ffprobe -v error -show_entries format=duration,size:stream=codec_name,width,height -of json <mp4>`
  y `py -3 "<S>/review.py" <mp4> --fps 60 --size 1920x1080`.
- **Enrutado con `editor`:** si el pedido es editar metraje existente (recortar, unir, subtítulos, quitar silencios, talking-head) usa `video-editor`, `kinocut`, `cut-video`, `video-edit`, `smart-video-editor` o `hardcut`. Si es un título corto HTML/CSS/GSAP usa `hyperframes`. Si es una animación sencilla a MP4/GIF sin navegador usa `animation-maker`. Cinetic Studio es para **crear** una pieza de motion design desde un brief.
- **Idioma:** responde y redacta `BRIEF.md`, `BEATS.md` y `CREDITS.md` en el idioma del usuario; el copy de la película, en el idioma que pida el brief.
- **Evaluación local (checkout de cinetic):** `py -3 evals/studio.py --font "C:\Windows\Fonts\segoeui.ttf"`. En este checkout ya está corregido el `PermissionError` de limpieza temporal en Windows (`TemporaryDirectory(..., ignore_cleanup_errors=True)` en `evals/studio.py`); si usas otro checkout y ves ese error después de pasar todas las comprobaciones, aplícale el mismo cambio.

- **Entrega CraftCode:** guarda el MP4 final, el póster y los documentos en `output\cinetic\<proyecto>\`; entrega siempre archivos verificados con `ffprobe` y `review.py`, nunca solo scripts o instrucciones. Si el usuario pide editar metraje existente, deriva a `video-editor`/`cut-video`; si pide un proyecto Remotion, deriva a `cinetic`.

## Choose what drives the edit

Decide who is watching, what they should understand and which change will let them see it. Use the brief and the admired references to pick a lead. A product name alone leaves the treatment open.

- **Motion design, kinetic type, brand film, software launch or an open creative brief.** Start with [graphic storytelling](references/motion-design.md). Give the words a job in the composition. Test a passage where a change **inside a phrase** drives the next image and a second where the image completes a thought. In the first two seconds show a distinctive action, its consequence or a question the product can answer. [Showing several features?](references/motion-design.md#direct-a-launch-with-several-features) Hide the explanatory labels. Take something viewers just read and give it a second job on screen. If a row and its copy sit still while a connector animates, try moving the original ink. Test the most ambitious change early.
- **Physical product, live action, material study or an explicit photographic ad.** Read [Direct a launch](references/launch.md). Let the real subject, light, scale and use lead. Protect physical continuity. Model volume when the lens exposes a new surface. Keep a strong existing visual treatment when extending a series.
- **Walkthrough, tutorial or a request to demonstrate the actual interface.** Follow [Directing from the product](references/directing.md). Keep a continuous example, show the relevant controls, respect state and let viewers see the result. Animate the changes that depend on the input. Preserve the time needed to learn the steps.
- **Feature or update.** Start with a visible difference. Follow one item through the choice, change and a second use. Use the graphic treatment for an announcement and the walkthrough treatment for instructions.
- **Visual article.** Start with [a graphic comparison](references/motion-design.md#watch-a-complete-example). Pose one question. Let the evidence change the composition. Try an animated comparison and an unexpected return to the opening. Verify facts and credit primary sources.
- **Revision.** Review the supplied cut first. Keep approved work, including timing or sound when requested. Give timecodes and reasons for changes. Verify the revised export. For boards or concepts only, stop at the requested decision with actual wording, poses and timings.

Combine treatments when the brief calls for it. In a graphic launch the UI might lead for two seconds. In a hardware film a short graphic passage might explain an invisible action. Choose [what stays in view](references/motion-design.md#choose-the-handoff) at a cut. Try changing two parts of a sentence in place or turning a single stroke into the next control. Use [the effects toolbox](references/effects.md#run-the-toolbox) for a specific change of material. Step through its nine moves offline or [open a word onto a moving shot](references/tools.md#play-footage-through-type). A convincing pause, a clean replacement and a cut on motion are options too.

## Write for moving images

Honor audience, language, tone, duration, destination, delivery requirements and approvals. If open, start at 1920 × 1080, 60 progressive fps with music and sound design. Compose for portrait from the first shot when requested. Try 16–22 s for one feature, 20–28 s for an update, 22–32 s for a launch, or 25–38 s for a visual article. Deepen the evidence for longer cuts.

For a real product, check primary material, the relevant version, its own mark, typography, colors, UI and behavior. Use approved captures or a measured reconstruction with safe example content. Keep accounts and personal information out of frame. Verify metrics and release claims. For a fictional product, design a coherent mark, controls and outcome around one demonstrable promise. Identify staged material in the handoff.

Write what a viewer could say to a friend. Name the subject and show the useful change early. Break the sentence where the picture can finish the thought. Remove lines that merely label the next screen. [Time one line by ear](assets/phrasing.html) or [play the words alone](references/tools.md#play-the-words-before-there-is-a-movie). Then hide the words. Does something specific still happen? Rework a passage where the only action is reading, clicking through a dashboard, orbiting a prop or changing the background.

Use **sans serif throughout** unless explicitly directed otherwise. Inspect labels, figures, punctuation and fallbacks. Preserve official brand art. Default to one optically centered line of regular or medium weight. Try visible ink 5–8% of the short edge high for wide titles. Rephrase before wrapping. Keep one place to read even during an intricate move. [Shape complete lines](references/type-and-vfx.md#one-place-to-read) with real kerning, give shared words continuity and leave the final ink sharp. Avoid giant headline stacks, heavy poster faces, color echoes and punctuation tricks.

For a graphic film, sketch a continuous phrase **through** the cuts. Identify the exact moment when its spelling, spacing, alignment or color becomes essential to the idea. If the type could be pasted on after a finished illustration or screen recording, rework that passage. If the whole film could play in a slide deck, give one sentence a visual answer that needs time to unfold. Respect a wordless brief.

## Direct the motion

With references, distinguish admired clips from examples to avoid. Locate a complete passage. [Step through the change](references/launch.md#read-a-transition), including the frame that hides a cut. Note the first clear word, actual reading window, carry into the next composition, residual movement and sound. [Sample every other frame](references/tools.md#read-every-other-frame) for deep reviews. Add `--html` to mark the first and last readable frames, then loop the change. A split reel may contain independent edits. Study each panel on its own clock. Compare the draft to the admired passage at normal speed. Match the clarity, energy and time left to read. Borrow timing and relationships. Keep private footage and sound out of the deliverables.

Without references, try three genuinely different openings. Make one work without an opening question. The [live studies](references/motion-design.md#try-the-live-studies) show how the picture can replace a noun, change a number or restore a deleted word. In Stagger one timing change turns a line into a wave. Take the relationship and find a fresh expression for this brief. A changed outcome, an interrupted action and an input becoming the composition can suggest different stories. Choose the most legible surprise. Develop [one visual rule](references/launch.md#develop-one-visual-rule) across the cut. In a graphic sequence vary the scale, the density of what moves and the relationship between words and images. In a series, compare the actual openings, copy, strongest changes, scores and endings. Rewrite anything that could move between products unchanged.

[Find the first instant the viewer gets it](references/motion-design.md#cut-the-repeat). If the next move only repeats the demonstration, change what responds to the gesture, let the result become part of the typography or cut ahead. Let one thought stay readable while two or three visual events develop. Move the eye with occlusion, contrasting travel and selective focus. A precise cut can cover more distance than a repeated zoom. [Compare both sides of an invisible join](references/graphic-tools.md#compare-both-sides-of-a-cut) at the same instant, then check how they move. [Compare two treatments](references/tools.md#compare-two-moments) on the same audio. Check the first useful read, the fastest frame and the last moving edge at full size and phone width.

## Score before picture lock

Honor a silent brief. Otherwise audition several professionally produced tracks from allowed sources. Verify terms for the actual recording, edits, synchronization and distribution. Log artist, license, URL, required attribution and edits. The [sound guide](references/tools.md) covers shortlisting and excluding past credits. Listen for a change of texture, a useful rest, an accent for the payoff and a real ending. Give the best two candidates full arrangements. [Switch against the same picture](references/tools.md#listen-against-one-picture) at matched loudness. Let the winning phrase change the cut.

Place foley and movement on one clock. Let a sound anticipate a change, put the attack on contact and let a tail cross the cut. Choose a few material details that can be heard at low volume. Leave some actions silent. [Track a moving sound in stereo](references/tools.md#follow-the-picture-in-stereo) when location matters. Check attacks after trimming, resampling, processing and encoding.

## Build and finish

Choose an appropriate renderer. The [local tools](references/tools.md) work independently of a repository. For a Canvas film, [export by frame](references/tools.md#export-a-canvas-by-frame) to avoid skipped drawings. Check memory, storage, CPU and GPU headroom. Serialize heavy work on shared machines. Use small proofs, bounded worker counts, cached layers, recoverable segments and piped encodes. Keep the last good export.

- Work in seconds and latch edits to integer frames. Protect type and contacts between frame centers. Use directional exposure on moving layers. Keep shutter samples within the shot. Render at the requested cadence. [Check color](references/tools.md#check-color-on-a-short-proof) before the long render.
- [Check pace](references/effects.md#review-the-weak-seconds) on a proxy. Watch the weakest passage beside the best. Shorten waits, keep intentional rests and save the edit decision in the project. Rebuild and recheck fixes.
- [Review the delivered file](references/tools.md#review-a-delivered-file). Check duration, decoded frames, timestamps, color, size, seeking and audio. For an important transition [mark, loop and inspect the join](references/tools.md#inspect-a-join). Inspect consecutive frames through masks, contacts and type, then watch at normal speed. Center the complete final mark by visible bounds. Give it a clean still ending, often 1–1.5 s.
- Listen in stereo, quietly and in mono. [Isolate effects](references/tools.md#listen-against-one-picture) at their actual level. Check the opening, transitions and final decay. For web, start near −15 to −14 LUFS integrated and below −1 dBTP after encoding. State any checks you could not perform.

Deliver the playable movie first, then editable source or rebuild path, concise credits and material limits. Identify fictional content, real captures and reconstructions accurately. Publish only what the user authorized. Keep third-party production inputs separate from redistributable packages.
