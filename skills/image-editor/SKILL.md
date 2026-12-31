---
name: image-editor
description: "Editar imágenes localmente: recortar, redimensionar, rotar, cambiar de formato (PNG/JPG/WebP/AVIF), comprimir, quitar fondos, unir en collage, aplicar marcas de agua, anotar y ajustar color. Usa ImageMagick o Python con Pillow y trabaja por lotes cuando haga falta."
---

# Image Editor (ImageMagick + Pillow)

Comprueba siempre la imagen de entrada y la de salida. Trabaja sobre copias y mantén el original intacto. Usa esta skill para trabajos por línea de comandos o por lotes; si el usuario quiere editar a mano con interfaz visual, usa `photo-editor`.

## 1. Inspeccionar

```bash
magick identify in.png
magick identify -verbose in.jpg | head -40
```

```python
from PIL import Image, ImageOps
im = Image.open(r"in.jpg")
im = ImageOps.exif_transpose(im)   # respeta la orientación de la cámara
print(im.format, im.size, im.mode)
```

## 2. Recetas con ImageMagick (`magick`)

```bash
# Redimensionar manteniendo proporción (ancho máximo 1280)
magick in.png -resize "1280x1280>" out.png

# Rellenar un cuadrado exacto (recorta lo que sobra)
magick in.png -resize "1080x1080^" -gravity center -extent 1080x1080 out.png

# Recorte desde el centro
magick in.png -gravity center -crop 800x800+0+0 +repage out.png

# Recorte desde un punto concreto
magick in.png -crop 640x360+120+80 +repage out.png

# Convertir formato y comprimir JPG
magick in.png -quality 85 -strip out.jpg
magick in.webp -quality 82 out.webp

# Rotar / voltear / auto-orientar por EXIF
magick in.jpg -auto-orient out.jpg
magick in.png -rotate 90 out.png
magick in.png -flop out.png   # espejo horizontal; -flip es vertical

# Quitar fondo (si rembg está instalado)
rembg i in.png out.png

# Fondo transparente por color clave (blanco)
magick in.png -fuzz 12% -transparent white out.png

# Unir dos imágenes en horizontal / vertical
magick a.png b.png +append out.png
magick a.png b.png -append out.png

# Collage en cuadrícula 3x2 con separación
magick montage *.jpg -tile 3x2 -geometry 600x600+12+12 -background "#0a0e17" collage.jpg

# Marca de agua de texto
magick in.jpg -gravity southeast -pointsize 28 -fill "rgba(255,255,255,0.7)" -annotate +20+20 "CraftCode" out.jpg

# Marca de agua con imagen (esquina inferior derecha, 18 % de ancho)
magick in.jpg logo.png -gravity southeast -geometry "+20+20" -composite -resize "18%" ... 2>/dev/null || true
magick in.jpg \( logo.png -resize 160x \) -gravity southeast -geometry +20+20 -composite out.jpg

# Ajustar brillo, contraste, saturación y gamma
magick in.jpg -modulate 100,115,100 -brightness-contrast 6x8 out.jpg
magick in.jpg -auto-level -gamma 1.05 out.jpg

# Anotar
magick in.jpg -gravity north -pointsize 32 -fill white -stroke black -strokewidth 1 -annotate +0+24 "Título" out.jpg

# Generar tamaños de favicon desde un PNG cuadrado
magick logo.png -resize 16x16 favicon-16.png
magick logo.png -resize 32x32 favicon-32.png
magick logo.png -resize 180x180 apple-touch-icon.png

# Lote: reducir todas las fotos a 1920 px de ancho y convertirlas a WebP
mkdir -p output
for f in *.jpg *.jpeg *.png; do magick "$f" -auto-orient -resize "1920x1920>" -strip -quality 82 "output/${f%.*}.webp"; done
```

## 3. Recetas con Python (Pillow)

Escribe un script en archivo cuando el trabajo tenga varios pasos:

```python
from PIL import Image, ImageEnhance, ImageOps

im = Image.open(r"in.jpg")
im = ImageOps.exif_transpose(im)
im.thumbnail((1280, 1280))
im = ImageEnhance.Contrast(im).enhance(1.1)
im = ImageEnhance.Color(im).enhance(1.05)
im.save(r"out.jpg", quality=85, optimize=True)
print(im.size)
```

- **PNG transparente:** `im.save("out.png", optimize=True)`; si partes de JPEG y quitas fondo, primero pasa a `RGBA`.
- **JPEG:** aplana el alfa antes de guardar (`im.convert("RGB")`); si no, Pillow lanza error.
- **Máscara suave para quitar fondo por color:** usa `rembg` si está instalado o `Image.composite` con una máscara generada por umbral de color.
- **Metadatos:** `ImageOps.exif_transpose` corrige la orientación; `-strip`/`exif=b""` elimina EXIF si se pide privacidad.

## 4. Elegir herramienta

| Situación | Herramienta |
| --- | --- |
| Lotes, recortes, conversión, collage, marca de agua | `magick` (ImageMagick) |
| Ajustes finos por píxel, máscaras, pipelines propios | Python + Pillow |
| Quitar fondos de personas/productos | `rembg` si está instalado; si no, máscara por color o aviso |
| Edición manual/interactiva de una foto | skill `photo-editor` |

Si no hay ninguna herramienta instalada, dilo con claridad y propón la alternativa local posible.

## 5. Verificación obligatoria

```bash
magick identify out.png
```

Comprueba resolución, formato, modo (RGB/RGBA) y que el archivo no esté vacío. Si el usuario pidió PNG transparente, confirma que tiene canal alfa (`Type: TrueColorAlpha` o `im.mode == "RGBA"`). Para lotes, verifica el recuento de archivos y abre una muestra mentalmente (tamaño y dimensiones).

## Problemas frecuentes

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| `magick: command not found` | ImageMagick no está en el PATH. | Usa Pillow (`py -3`) o llama al ejecutable completo. |
| `rembg` no existe | Paquete no instalado. | `py -3 -m pip install rembg` (pide permiso si es instalación global) o usa máscara por color. |
| El JPG sale con fondo negro | Se guardó un PNG transparente como JPEG sin aplanar. | `im.convert("RGB").save("out.jpg")` o `magick in.png -background white -alpha remove out.jpg`. |
| `DecompressionBombError` | Imagen enorme. | Usa `Image.MAX_IMAGE_PIXELS = None` con cuidado o redimensiona con ImageMagick. |
| La orientación sale girada | EXIF no aplicado. | Usa `-auto-orient` o `ImageOps.exif_transpose`. |
| El fondo no queda limpio con fuzz | Bordes suaves o sombras. | Sube/baja `-fuzz` (5–20 %), añade desenfoque a la máscara o usa `rembg`. |
| El archivo pesa demasiado | PNG fotografiable o calidad alta. | Convierte a WebP/JPG con calidad 80–85 y `-strip`. |

## Lista de verificación

- [ ] Original intacto; salida en ruta nueva.
- [ ] Formato, dimensiones y modo comprobados con `identify`.
- [ ] Transparencia real si se pidió.
- [ ] Lote completo: todos los archivos esperados existen.
- [ ] Ruta final entregada en la respuesta.

## Mejoras CraftCode 2026

- Inspecciona tamaño, formato y canales de la imagen antes de tocarla.
- Trabaja por lotes con un script claro; evita abrir y guardar decenas de veces.
- Conserva el original salvo que el usuario pida sobrescribir; escribe el resultado en un archivo nuevo.
- Verifica dimensiones, formato y peso final, y revisa visualmente una muestra.
- Entrega los archivos y un resumen de los cambios.
