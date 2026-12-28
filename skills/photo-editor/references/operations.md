# Operaciones de `POST /apply`

`serve_editor.py` expone `POST /apply` para editar la imagen original sin abrir el navegador. El cuerpo es un JSON con una lista ordenada de operaciones:

```json
{ "ops": [ ... ] }
```

Las operaciones se aplican **en orden** sobre una copia de la imagen original embebida en el HTML. Cada llamada parte de cero (no encadena con llamadas anteriores). Si una operación falla, no se escribe ningún archivo y se devuelve `400` con `{ "error": "..." }`.

Respuesta correcta (`200`):

```json
{
  "path": "C:\\ruta\\absoluta\\foto_editada.jpg",
  "width": 800,
  "height": 600,
  "bytes": 123456,
  "format": "jpeg",
  "applied": 3
}
```

Opcionalmente el cuerpo puede incluir `format` (`"png"` o `"jpeg"`) y `quality` (`0.0`–`1.0`, por defecto `0.9`). Si `--out` tiene extensión `.png`, `.jpg` o `.jpeg`, esa extensión determina el formato; si no, se usa `format` (PNG por defecto para `/apply`).

## Resumen

| `op` | Campos obligatorios | Campos opcionales | Efecto |
|---|---|---|---|
| `crop` | `x`, `y`, `w`, `h` | — | Recorta un rectángulo en píxeles de la imagen actual. |
| `rotate` | `angle` | — | Gira en grados (positivo = sentido horario). |
| `flip` | `axis` | — | Espeja horizontal o verticalmente. |
| `resize` | `width` y/o `height` | `keepAspect` | Redimensiona en píxeles. |
| `adjust` | — | `brightness`, `contrast`, `saturation`, `hue`, `temperature`, `exposure`, `shadows`, `highlights` | Ajustes de color. |
| `filter` | `name` | — | Aplica un filtro preestablecido. |
| `annotate` | `type` y campos según el tipo | `color`, `size`, `width` | Dibuja texto, flecha, rectángulo, círculo o línea. |
| `watermark` | `text` | `position`, `opacity`, `size`, `color` | Superpone una marca de agua textual. |

Los colores aceptan hexadecimal (`#fff`, `#ffffff`, `#ffffffcc`), nombres CSS habituales (`white`, `red`) o `rgb(...)`. En JavaScript se usa el color tal cual; en el servidor se valida con Pillow.

---

## `crop`

```json
{"op":"crop","x":10,"y":20,"w":300,"h":200}
```

- Coordenadas en píxeles respecto a la imagen que llega a esta operación (no respecto a la original si antes hubo otro `crop`, `rotate` o `resize`).
- `x`, `y`, `w`, `h` deben ser números; se redondean a enteros.
- El rectángulo se ajusta a los límites de la imagen. Si no queda un área de al menos `1×1`, se devuelve error.

## `rotate`

```json
{"op":"rotate","angle":90}
```

- `angle` en grados; positivo gira en sentido horario (igual que Canvas 2D).
- `90`, `180`, `270` (y sus equivalentes negativos) son exactos: `90` intercambia ancho y alto.
- Cualquier otro ángulo expande el lienzo para que no se corte nada; las esquinas nuevas quedan transparentes (en PNG) o blancas (al guardar en JPEG o en `/apply` con salida JPEG).

## `flip`

```json
{"op":"flip","axis":"horizontal"}
```

- `axis`: `"horizontal"` (espejo izquierda-derecha) o `"vertical"` (espejo arriba-abajo).

## `resize`

```json
{"op":"resize","width":800,"height":600,"keepAspect":true}
```

- `width` y `height` son píxeles enteros positivos (máximo `20000`).
- Con `keepAspect: true` y ambos valores, la imagen se escala para **caber dentro** de la caja `width × height` conservando la proporción (puede quedar algo más pequeña en una dimensión).
- Con `keepAspect: false` y ambos valores, se fuerza exactamente ese tamaño (puede deformar).
- Si solo se indica una dimensión, la otra se calcula conservando la proporción.
- `keepAspect` es `true` por defecto.

## `adjust`

```json
{"op":"adjust","brightness":1.1,"contrast":1.2,"saturation":0.8}
```

Todos los campos son opcionales; los omitidos equivalen a su valor neutro:

| Campo | Neutro | Rango admitido | Significado |
|---|---|---|---|
| `brightness` | `1.0` | `0.0`–`5.0` | Multiplicador de brillo (`1.1` = +10 %). |
| `contrast` | `1.0` | `0.0`–`5.0` | Multiplicador de contraste (`1.2` = +20 %). |
| `saturation` | `1.0` | `0.0`–`5.0` | Multiplicador de saturación (`0.8` = −20 %). |
| `hue` | `0` | `-360`–`360` | Rotación de tono en grados. |
| `temperature` | `0` | `-100`–`100` | Cálido (positivo) o frío (negativo). |
| `exposure` | `0` | `-100`–`100` | Exposición en pasos aproximados: factor `2^(exposure/100)`. |
| `shadows` | `0` | `-100`–`100` | Aclara (positivo) u oscurece (negativo) las sombras. |
| `highlights` | `0` | `-100`–`100` | Aclara u oscurece las luces altas. |

Ejemplo con todos los campos:

```json
{"op":"adjust","brightness":1.05,"contrast":1.1,"saturation":1.2,"hue":-10,"temperature":15,"exposure":10,"shadows":20,"highlights":-15}
```

En la UI, los sliders de brillo, contraste y saturación van de `0` a `200` (valor mostrado) y se envían divididos entre 100 (`100 → 1.0`).

## `filter`

```json
{"op":"filter","name":"sepia"}
```

Nombres canónicos:

| `name` | Efecto |
|---|---|
| `grayscale` | Escala de grises. |
| `sepia` | Tono sepia clásico. |
| `invert` | Invierte los colores (conserva transparencia). |
| `vintage` | Sepia suave, contraste reducido, ligera iluminación y viñeta. |
| `highcontrast` | Contraste alto con saturación ligeramente mayor. |
| `blur` | Desenfoque gaussiano de radio 4 px. |
| `sharpen` | Máscara de enfoque 3×3. |
| `vignette` | Oscurecimiento radial de las esquinas. |

Los filtros se pueden encadenar repitiéndolos en `ops`.

## `annotate`

Todas las anotaciones usan coordenadas en píxeles de la imagen en ese punto de la cadena. `color` por defecto es `#ff3b30`.

### Texto

```json
{"op":"annotate","type":"text","text":"Hola","x":50,"y":50,"color":"#fff","size":32}
```

- `x`, `y`: esquina superior izquierda del texto.
- `size`: tamaño de fuente en píxeles (por defecto `32`, rango `4`–`500`).
- El texto es opaco y usa negrita sans-serif.

### Línea

```json
{"op":"annotate","type":"line","x1":20,"y1":30,"x2":320,"y2":180,"color":"#00e5ff","width":6}
```

### Flecha

```json
{"op":"annotate","type":"arrow","x1":20,"y1":30,"x2":320,"y2":180,"color":"#ffcc00","width":8}
```

- La punta se dibuja en `(x2, y2)`; `width` es el grosor del trazo (por defecto `6`, rango `1`–`200`).

### Rectángulo

```json
{"op":"annotate","type":"rect","x":40,"y":60,"w":300,"h":180,"color":"#34c759","width":6}
```

- Contorno (sin relleno) dentro del rectángulo indicado. `w` y `h` deben ser mayores que `0`.

### Círculo / elipse

```json
{"op":"annotate","type":"circle","x":40,"y":60,"w":220,"h":160,"color":"#ff375f","width":6}
```

- Contorno de la elipse inscrita en la caja `x, y, w, h`. Si `w == h` es un círculo.

## `watermark`

```json
{"op":"watermark","text":"© 2026","position":"bottom-right","opacity":0.5}
```

- `text`: cadena no vacía.
- `position`: uno de los 9 anclajes: `top-left`, `top-center`, `top-right`, `middle-left`, `center`, `middle-right`, `bottom-left`, `bottom-center`, `bottom-right` (por defecto `bottom-right`). Se acepta `middle-center` como alias de `center`.
- `opacity`: `0.0`–`1.0` (por defecto `0.5`).
- `size`: tamaño de fuente en píxeles. Si se omite o es `0`, se calcula automáticamente como `max(12, round(min(ancho, alto) * 0.045))`.
- `color`: color del texto (por defecto `#ffffff`).
- El margen es `max(10, round(min(ancho, alto) * 0.025))` y se añade una sombra negra suave para que el texto se lea sobre fondos claros.

## Cadena completa de ejemplo

```json
{
  "ops": [
    {"op": "crop", "x": 100, "y": 50, "w": 1200, "h": 900},
    {"op": "rotate", "angle": 90},
    {"op": "filter", "name": "sepia"},
    {"op": "adjust", "brightness": 1.05, "contrast": 1.1},
    {"op": "resize", "width": 800, "height": 800, "keepAspect": true},
    {"op": "watermark", "text": "© 2026", "position": "bottom-right", "opacity": 0.6}
  ]
}
```

Con `curl`:

```bash
curl -s -X POST http://127.0.0.1:8765/apply \
  -H "Content-Type: application/json" \
  -d '{"ops":[{"op":"crop","x":10,"y":20,"w":300,"h":200},{"op":"rotate","angle":90},{"op":"filter","name":"sepia"}]}'
```

## Notas de fidelidad

- La UI usa `ctx.filter` de Canvas 2D para brillo, contraste, saturación, tono y los filtros que el navegador puede hacer por hardware; `/apply` replica esas fórmulas con Pillow. Los resultados son visualmente equivalentes, no necesariamente idénticos bit a bit.
- El orden de las operaciones importa: por ejemplo, `watermark` antes de `crop` puede recortar parte de la marca; `filter` antes de `adjust` no es lo mismo que al revés.
