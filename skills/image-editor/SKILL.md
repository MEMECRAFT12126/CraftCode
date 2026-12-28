---
name: image-editor
description: Editar imágenes localmente: recortar, redimensionar, rotar, cambiar de formato, comprimir, quitar fondos, unir en collage, aplicar marcas de agua y ajustar color. Usa ImageMagick o Python con Pillow.
---

# Image Editor (ImageMagick + Pillow)

Comprueba siempre la imagen de entrada y la de salida. Trabaja sobre copias y
mantén el original intacto.

## Con ImageMagick (`magick`)

```bash
# Inspeccionar
magick identify in.png

# Redimensionar manteniendo proporción (ancho máximo 1280)
magick in.png -resize "1280x1280>" out.png

# Recorte cuadrado desde el centro
magick in.png -gravity center -crop 800x800+0+0 +repage out.png

# Convertir de formato y comprimir JPG
magick in.png -quality 85 out.jpg

# Rotar 90 grados
magick in.png -rotate 90 out.png

# Quitar fondo (si rembg está instalado)
rembg i in.png out.png

# Fondo transparente por color clave (blanco)
magick in.png -fuzz 12% -transparent white out.png

# Unir dos imágenes en horizontal
magick a.png b.png +append out.png

# Marca de agua
magick in.jpg -gravity southeast -pointsize 28 -fill "rgba(255,255,255,0.7)" -annotate +20+20 "CraftCode" out.jpg

# Ajustar brillo y contraste
magick in.jpg -brightness-contrast 8x10 out.jpg
```

## Con Python (Pillow)

Usa un script en archivo (no `python -c` con comillas complejas) cuando el
trabajo tenga varios pasos:

```python
from PIL import Image, ImageEnhance, ImageOps

im = Image.open(r"in.jpg")
im = ImageOps.exif_transpose(im)
im.thumbnail((1280, 1280))
im = ImageEnhance.Contrast(im).enhance(1.1)
im.save(r"out.jpg", quality=85, optimize=True)
print(im.size)
```

Si Pillow no está instalado, prueba `python -m pip install --user pillow` o usa
ImageMagick. Si no hay ninguna herramienta, dilo con claridad.

## Verificación

```bash
magick identify out.png
```

Comprueba resolución, formato y que el archivo no esté vacío. Si el usuario
pidió PNG transparente, confirma que tiene canal alfa. Entrega la ruta final.
