#!/usr/bin/env python3
"""Servidor local de la Skill photo-editor.

Sirve el editor HTML generado por build_editor.py en http://127.0.0.1:<puerto>/
y expone:
    GET  /            -> editor HTML
    GET  /image       -> imagen original embebida
    GET  /config      -> configuración de salida para la UI
    POST /save        -> guarda el data URL enviado por la UI
    POST /apply       -> aplica una lista de operaciones con Pillow (sin navegador)
    POST /shutdown    -> detiene el servidor

Solo usa la biblioteca estándar de Python y Pillow. Escucha únicamente en
127.0.0.1 y no realiza ninguna petición de red externa.
"""

from __future__ import annotations

import argparse
import base64
import binascii
import io
import json
import math
import os
import re
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

# ---------------------------------------------------------------------------
# Constantes y errores
# ---------------------------------------------------------------------------
DEFAULT_PORT = 8765
MAX_BODY_BYTES = 160 * 1024 * 1024  # 160 MB (data URLs de imágenes grandes)
MAX_OPS = 200
MAX_DIM = 20000
SUPPORTED_INPUT_FORMATS = {"PNG", "JPEG", "WEBP"}
SUPPORTED_SAVE_FORMATS = {"PNG", "JPEG", "WEBP"}
POSITION_LABELS = [
    "top-left", "top-center", "top-right",
    "middle-left", "center", "middle-right",
    "bottom-left", "bottom-center", "bottom-right",
]
FILTER_NAMES = ["grayscale", "sepia", "invert", "vintage", "highcontrast", "blur", "sharpen", "vignette"]
ANNOTATION_TYPES = ["text", "arrow", "rect", "circle", "line"]
MIME_BY_FORMAT = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}
FORMAT_BY_MIME = {"image/png": "PNG", "image/jpeg": "JPEG", "image/jpg": "JPEG", "image/webp": "WEBP"}
MIME_BY_API_FORMAT = {"png": "image/png", "jpeg": "image/jpeg"}


class ApiError(Exception):
    """Error que se devuelve al cliente como JSON con un código HTTP."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class OpError(Exception):
    """Error de validación o aplicación de una operación de /apply."""


def _import_pillow():
    try:
        from PIL import Image, ImageColor, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps, UnidentifiedImageError
    except ImportError as exc:  # pragma: no cover - depende del entorno
        raise SystemExit(
            "Error: falta la dependencia Pillow. Instálala con: python -m pip install Pillow"
        ) from exc
    return {
        "Image": Image, "ImageColor": ImageColor, "ImageDraw": ImageDraw, "ImageEnhance": ImageEnhance,
        "ImageFilter": ImageFilter, "ImageFont": ImageFont, "ImageOps": ImageOps,
        "UnidentifiedImageError": UnidentifiedImageError,
    }


PIL = _import_pillow()
Image = PIL["Image"]
ImageColor = PIL["ImageColor"]
ImageDraw = PIL["ImageDraw"]
ImageEnhance = PIL["ImageEnhance"]
ImageFilter = PIL["ImageFilter"]
ImageFont = PIL["ImageFont"]
ImageOps = PIL["ImageOps"]
UnidentifiedImageError = PIL["UnidentifiedImageError"]


def _reconfigure_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, OSError):
            pass


def clamp(value: float, lo: float, hi: float) -> float:
    return lo if value < lo else hi if value > hi else value


# ---------------------------------------------------------------------------
# Validación y decodificación de imágenes / data URLs
# ---------------------------------------------------------------------------
def inspect_image_bytes(raw: bytes) -> tuple[str, int, int]:
    """Valida que raw sea una imagen PNG/JPEG/WebP completa y devuelve (formato, ancho, alto)."""
    if not raw:
        raise ValueError("La imagen está vacía o corrupta.")
    try:
        with Image.open(io.BytesIO(raw)) as im:
            fmt = (im.format or "").upper()
            if fmt not in SUPPORTED_INPUT_FORMATS:
                raise ValueError(f"Formato no soportado ({fmt or 'desconocido'}). Usa PNG, JPEG o WebP.")
            size = im.size
            im.verify()
        with Image.open(io.BytesIO(raw)) as im2:
            im2.load()
            if im2.size != size or (im2.format or "").upper() != fmt:
                raise ValueError("La imagen está corrupta o cambió durante la validación.")
            return fmt, int(size[0]), int(size[1])
    except ValueError:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError) as exc:
        raise ValueError(f"La imagen está corrupta o no se puede abrir: {exc}") from exc


def decode_data_url(data_url: Any, allowed_formats: set[str] | None = None) -> tuple[str, bytes]:
    """Decodifica un data URL de imagen base64 y devuelve (formato_real, bytes)."""
    if not isinstance(data_url, str) or not data_url.strip():
        raise ValueError("El campo 'image' debe ser un data URL base64 no vacío.")
    s = data_url.strip()
    if len(s) > MAX_BODY_BYTES * 2:
        raise ValueError("La imagen enviada es demasiado grande.")
    m = re.match(r"^data:(image/[a-zA-Z0-9.+-]+);base64,(.*)$", s, re.S)
    if not m:
        raise ValueError("El campo 'image' debe tener el formato data:image/<tipo>;base64,<datos>.")
    mime = m.group(1).lower()
    payload = re.sub(r"\s+", "", m.group(2))
    try:
        raw = base64.b64decode(payload, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("El data URL contiene base64 no válido.") from exc
    try:
        actual, _, _ = inspect_image_bytes(raw)
    except ValueError as exc:
        raise ValueError(str(exc)) from exc
    allowed = allowed_formats or SUPPORTED_SAVE_FORMATS
    if actual not in allowed:
        raise ValueError(f"Formato de imagen no admitido en esta ruta: {actual}.")
    return actual, raw


def load_rgba(raw: bytes, transpose_exif: bool = False) -> "Image.Image":
    im = Image.open(io.BytesIO(raw))
    im.load()
    if transpose_exif:
        im = ImageOps.exif_transpose(im)
    return im.convert("RGBA")


def encode_for_api(img: "Image.Image", api_format: str, quality: float) -> tuple[bytes, str]:
    """Codifica una imagen RGBA para la API ('png' o 'jpeg'). Devuelve (bytes, formato)."""
    buf = io.BytesIO()
    if api_format == "jpeg":
        rgb = Image.new("RGB", img.size, (255, 255, 255))
        rgba = img if img.mode == "RGBA" else img.convert("RGBA")
        rgb.paste(rgba, mask=rgba.split()[3])
        q = int(round(clamp(quality, 0.05, 1.0) * 100))
        rgb.save(buf, format="JPEG", quality=q)
        return buf.getvalue(), "JPEG"
    rgba = img if img.mode == "RGBA" else img.convert("RGBA")
    rgba.save(buf, format="PNG")
    return buf.getvalue(), "PNG"


# ---------------------------------------------------------------------------
# Utilidades de color, fuentes y texto (Pillow)
# ---------------------------------------------------------------------------
_FONT_CACHE: dict[tuple[int, bool], Any] = {}


def parse_color(value: Any, default: str = "#ff3b30") -> tuple[int, int, int]:
    if value is None:
        value = default
    if not isinstance(value, str) or not value.strip():
        raise OpError(f"Color no válido: {value!r}")
    s = value.strip()
    if s.startswith("#"):
        h = s[1:]
        if len(h) in (3, 4):
            h = "".join(ch * 2 for ch in h)
        if len(h) == 8:
            h = h[:6]
        if len(h) != 6 or any(ch not in "0123456789abcdefABCDEF" for ch in h):
            raise OpError(f"Color hexadecimal no válido: {value!r}")
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16)
    try:
        rgb = ImageColor.getrgb(s)
    except ValueError as exc:
        raise OpError(f"Color no válido: {value!r}") from exc
    if len(rgb) < 3:
        raise OpError(f"Color no válido: {value!r}")
    return int(rgb[0]), int(rgb[1]), int(rgb[2])


def get_font(size: int, bold: bool = True):
    px = max(1, int(round(size)))
    key = (px, bold)
    cached = _FONT_CACHE.get(key)
    if cached is not None:
        return cached
    candidates: list[str] = []
    if bold:
        candidates += [
            "C:/Windows/Fonts/arialbd.ttf",
            "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
            "/Library/Fonts/Arial Bold.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation2/LiberationSans-Bold.ttf",
            "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
            "arialbd.ttf",
            "DejaVuSans-Bold.ttf",
        ]
    else:
        candidates += [
            "C:/Windows/Fonts/arial.ttf",
            "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/Library/Fonts/Arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/liberation2/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
            "arial.ttf",
            "DejaVuSans.ttf",
        ]
    font = None
    for path in candidates:
        try:
            if os.path.isabs(path) and not os.path.exists(path):
                continue
            font = ImageFont.truetype(path, size=px)
            break
        except (OSError, ValueError):
            continue
    if font is None:
        try:
            font = ImageFont.load_default(size=px)
        except TypeError:  # Pillow antiguo sin el parámetro size
            font = ImageFont.load_default()
    _FONT_CACHE[key] = font
    return font


def safe_draw_text(draw, xy, text: str, font, fill, anchor: str) -> None:
    """Dibuja texto con anchor; si la fuente no lo soporta, vuelve a dibujo básico."""
    try:
        draw.text(xy, text, font=font, fill=fill, anchor=anchor)
    except (ValueError, TypeError, AttributeError):
        draw.text(xy, text, font=font, fill=fill)


# ---------------------------------------------------------------------------
# Operaciones de /apply con Pillow (equivalen al pipeline Canvas 2D de la UI)
# ---------------------------------------------------------------------------
def _is_number(v: Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _num(op: dict, key: str, default: float | None = None, *, required: bool = False,
         lo: float | None = None, hi: float | None = None) -> float | None:
    if key not in op or op[key] is None:
        if required:
            raise OpError(f"falta el campo obligatorio '{key}'")
        return default
    v = op[key]
    if not _is_number(v):
        raise OpError(f"el campo '{key}' debe ser un número")
    fv = float(v)
    if lo is not None and fv < lo:
        raise OpError(f"el campo '{key}' debe ser >= {lo} (recibido {v})")
    if hi is not None and fv > hi:
        raise OpError(f"el campo '{key}' debe ser <= {hi} (recibido {v})")
    return fv


def _op_crop(img: "Image.Image", op: dict) -> "Image.Image":
    x = _num(op, "x", required=True)
    y = _num(op, "y", required=True)
    w = _num(op, "w", required=True)
    h = _num(op, "h", required=True)
    if w <= 0 or h <= 0:
        raise OpError("'w' y 'h' deben ser mayores que 0")
    xi, yi, wi, hi = round(x), round(y), round(w), round(h)
    W, H = img.size
    left, top = max(0, min(W, xi)), max(0, min(H, yi))
    right, bottom = max(0, min(W, xi + wi)), max(0, min(H, yi + hi))
    if right <= left or bottom <= top:
        raise OpError("el rectángulo de recorte no intersecta la imagen")
    return img.crop((left, top, right, bottom))


def _op_rotate(img: "Image.Image", op: dict) -> "Image.Image":
    angle = _num(op, "angle", required=True)
    norm = angle % 360.0
    nearest = round(norm / 90.0) * 90
    if abs(norm - nearest) < 1e-9:
        k = int(nearest) % 360
        if k == 0:
            return img.copy()
        if k == 90:  # horario
            return img.transpose(Image.Transpose.ROTATE_270)
        if k == 180:
            return img.transpose(Image.Transpose.ROTATE_180)
        return img.transpose(Image.Transpose.ROTATE_90)
    # Pillow rota en sentido antihorario para ángulos positivos.
    return img.rotate(-angle, resample=Image.Resampling.BICUBIC, expand=True)


def _op_flip(img: "Image.Image", op: dict) -> "Image.Image":
    axis = op.get("axis", "horizontal")
    if not isinstance(axis, str):
        raise OpError("'axis' debe ser 'horizontal' o 'vertical'")
    a = axis.strip().lower()
    if a in ("horizontal", "h"):
        return ImageOps.mirror(img)
    if a in ("vertical", "v"):
        return ImageOps.flip(img)
    raise OpError("'axis' debe ser 'horizontal' o 'vertical'")


def _op_resize(img: "Image.Image", op: dict) -> "Image.Image":
    keep = op.get("keepAspect", True)
    if not isinstance(keep, bool):
        raise OpError("'keepAspect' debe ser booleano")
    raw_w = _num(op, "width", None, lo=0.0001)
    raw_h = _num(op, "height", None, lo=0.0001)
    if raw_w is None and raw_h is None:
        raise OpError("indica 'width' y/o 'height'")
    tw = round(raw_w) if raw_w is not None else None
    th = round(raw_h) if raw_h is not None else None
    if (tw is not None and tw < 1) or (th is not None and th < 1):
        raise OpError("'width' y 'height' deben ser >= 1 px")
    if (tw is not None and tw > MAX_DIM) or (th is not None and th > MAX_DIM):
        raise OpError(f"las dimensiones no pueden superar {MAX_DIM} px")
    W, H = img.size
    if tw is not None and th is not None:
        if keep:
            scale = min(tw / W, th / H)
            tw = max(1, round(W * scale))
            th = max(1, round(H * scale))
    elif tw is not None:
        th = max(1, round(H * tw / W))
    else:
        tw = max(1, round(W * th / H))
    if tw is None or th is None or tw > MAX_DIM or th > MAX_DIM:
        raise OpError(f"las dimensiones resultantes no pueden superar {MAX_DIM} px")
    if (tw, th) == (W, H):
        return img.copy()
    return img.resize((tw, th), Image.Resampling.LANCZOS)


def _map_rgb(img: "Image.Image", fn) -> "Image.Image":
    r, g, b, a = img.split()
    rgb = Image.merge("RGB", (r, g, b))
    rgb = fn(rgb)
    if rgb.mode != "RGB":
        rgb = rgb.convert("RGB")
    nr, ng, nb = rgb.split()
    return Image.merge("RGBA", (nr, ng, nb, a))


def _shift_hue_rgb(rgb: "Image.Image", hue: float) -> "Image.Image":
    if abs(hue) < 1e-9:
        return rgb
    hsv = rgb.convert("HSV")
    h, s, v = hsv.split()
    shift = int(round((hue / 360.0) * 255.0)) % 256
    h = h.point([(i + shift) % 256 for i in range(256)])
    return Image.merge("HSV", (h, s, v)).convert("RGB")


def _apply_temperature_rgb(img: "Image.Image", temperature: float) -> "Image.Image":
    if abs(temperature) < 1e-9:
        return img
    # Mismos desplazamientos que la UI: +-30 niveles en R/B y +-5 en G para +-100.
    sr = 0.30 * temperature
    sg = 0.05 * temperature
    sb = -0.30 * temperature
    lut_r = [max(0, min(255, int(round(i + sr)))) for i in range(256)]
    lut_g = [max(0, min(255, int(round(i + sg)))) for i in range(256)]
    lut_b = [max(0, min(255, int(round(i + sb)))) for i in range(256)]
    r, g, b, a = img.split()
    return Image.merge("RGBA", (r.point(lut_r), g.point(lut_g), b.point(lut_b), a))


def _apply_shadows_highlights(img: "Image.Image", shadows: float, highlights: float) -> "Image.Image":
    if abs(shadows) < 1e-9 and abs(highlights) < 1e-9:
        return img
    r, g, b, a = img.split()
    W, H = img.size
    def _flat(channel):
        fn = getattr(channel, "get_flattened_data", None)
        return list(fn()) if fn is not None else list(channel.getdata())

    rp, gp, bp = _flat(r), _flat(g), _flat(b)
    out_r = bytearray(len(rp))
    out_g = bytearray(len(rp))
    out_b = bytearray(len(rp))
    sh_amt = 0.7 * shadows   # 255 * 0.2745 * (shadows / 100) = 0.699975 * shadows
    hi_amt = 0.7 * highlights
    use_sh, use_hi = abs(sh_amt) > 1e-9, abs(hi_amt) > 1e-9
    for i in range(len(rp)):
        rr, gg, bb = rp[i], gp[i], bp[i]
        lum = (0.299 * rr + 0.587 * gg + 0.114 * bb) / 255.0
        if lum < 0.0:
            lum = 0.0
        elif lum > 1.0:
            lum = 1.0
        delta = 0.0
        if use_sh:
            d = 1.0 - lum
            delta += sh_amt * d * d
        if use_hi:
            delta += hi_amt * lum * lum
        if delta:
            rr = max(0, min(255, int(round(rr + delta))))
            gg = max(0, min(255, int(round(gg + delta))))
            bb = max(0, min(255, int(round(bb + delta))))
        out_r[i] = rr
        out_g[i] = gg
        out_b[i] = bb
    nr = Image.frombytes("L", (W, H), bytes(out_r))
    ng = Image.frombytes("L", (W, H), bytes(out_g))
    nb = Image.frombytes("L", (W, H), bytes(out_b))
    return Image.merge("RGBA", (nr, ng, nb, a))


def _op_adjust(img: "Image.Image", op: dict) -> "Image.Image":
    brightness = _num(op, "brightness", 1.0, lo=0.0, hi=5.0)
    contrast = _num(op, "contrast", 1.0, lo=0.0, hi=5.0)
    saturation = _num(op, "saturation", 1.0, lo=0.0, hi=5.0)
    hue = _num(op, "hue", 0.0, lo=-360.0, hi=360.0)
    temperature = _num(op, "temperature", 0.0, lo=-100.0, hi=100.0)
    exposure = _num(op, "exposure", 0.0, lo=-100.0, hi=100.0)
    shadows = _num(op, "shadows", 0.0, lo=-100.0, hi=100.0)
    highlights = _num(op, "highlights", 0.0, lo=-100.0, hi=100.0)
    assert None not in (brightness, contrast, saturation, hue, temperature, exposure, shadows, highlights)
    bright = brightness * (2.0 ** (exposure / 100.0))

    def enhance(rgb):
        if abs(bright - 1.0) > 1e-9:
            rgb = ImageEnhance.Brightness(rgb).enhance(bright)
        if abs(contrast - 1.0) > 1e-9:
            rgb = ImageEnhance.Contrast(rgb).enhance(contrast)
        if abs(saturation - 1.0) > 1e-9:
            rgb = ImageEnhance.Color(rgb).enhance(saturation)
        if abs(hue) > 1e-9:
            rgb = _shift_hue_rgb(rgb, hue)
        return rgb

    out = _map_rgb(img, enhance)
    out = _apply_temperature_rgb(out, temperature)
    out = _apply_shadows_highlights(out, shadows, highlights)
    return out


# Matrices 3x4 para Image.convert("RGB", matrix): filas R, G, B y columna de offset.
GRAYSCALE_MATRIX = (0.2126, 0.7152, 0.0722, 0.0, 0.2126, 0.7152, 0.0722, 0.0, 0.2126, 0.7152, 0.0722, 0.0)
SEPIA_MATRIX = (0.393, 0.769, 0.189, 0.0, 0.349, 0.686, 0.168, 0.0, 0.272, 0.534, 0.131, 0.0)

_VIGNETTE_BASE = None
_VIGNETTE_SIZE = 256


def _vignette_mask(w: int, h: int, strength: float) -> "Image.Image":
    """Máscara radial: 0 hasta el 55 % del radio a la esquina, luego sube a strength."""
    global _VIGNETTE_BASE
    if _VIGNETTE_BASE is None:
        n = _VIGNETTE_SIZE
        vals = bytearray(n * n)
        inv_sqrt2 = 1.0 / math.sqrt(2.0)
        for y in range(n):
            ny = ((y + 0.5) / n) * 2.0 - 1.0
            row = y * n
            for x in range(n):
                nx = ((x + 0.5) / n) * 2.0 - 1.0
                r = math.hypot(nx, ny) * inv_sqrt2
                t = (r - 0.55) / 0.45
                vals[row + x] = 0 if t <= 0.0 else 255 if t >= 1.0 else int(round(t * 255.0))
        _VIGNETTE_BASE = Image.frombytes("L", (n, n), bytes(vals))
    mask = _VIGNETTE_BASE.resize((max(1, w), max(1, h)), Image.Resampling.BILINEAR)
    if strength < 0.999:
        mask = mask.point([int(round(i * strength)) for i in range(256)])
    return mask


def _overlay_vignette(img: "Image.Image", strength: float) -> "Image.Image":
    w, h = img.size
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    layer.putalpha(_vignette_mask(w, h, strength))
    return Image.alpha_composite(img, layer)


def _blend_matrix_rgb(rgb: "Image.Image", matrix: tuple[float, ...], amount: float) -> "Image.Image":
    converted = rgb.convert("RGB", matrix)
    if amount >= 0.999:
        return converted
    return Image.blend(rgb, converted, clamp(amount, 0.0, 1.0))


def _op_filter(img: "Image.Image", op: dict) -> "Image.Image":
    name_raw = op.get("name")
    if not isinstance(name_raw, str):
        raise OpError("falta el campo 'name' del filtro")
    name = name_raw.strip().lower()
    if name not in FILTER_NAMES:
        raise OpError(f"filtro no soportado: {name_raw!r}. Usa: {', '.join(FILTER_NAMES)}")
    if name == "grayscale":
        return _map_rgb(img, lambda rgb: rgb.convert("RGB", GRAYSCALE_MATRIX))
    if name == "sepia":
        return _map_rgb(img, lambda rgb: rgb.convert("RGB", SEPIA_MATRIX))
    if name == "invert":
        return _map_rgb(img, lambda rgb: ImageOps.invert(rgb))
    if name == "vintage":
        def vintage(rgb):
            rgb = _blend_matrix_rgb(rgb, SEPIA_MATRIX, 0.45)
            rgb = ImageEnhance.Contrast(rgb).enhance(0.88)
            rgb = ImageEnhance.Color(rgb).enhance(0.8)
            rgb = ImageEnhance.Brightness(rgb).enhance(1.06)
            return rgb
        return _overlay_vignette(_map_rgb(img, vintage), 0.55)
    if name == "highcontrast":
        def high(rgb):
            rgb = ImageEnhance.Contrast(rgb).enhance(1.45)
            return ImageEnhance.Color(rgb).enhance(1.15)
        return _map_rgb(img, high)
    if name == "blur":
        return img.filter(ImageFilter.GaussianBlur(radius=4))
    if name == "sharpen":
        kernel = ImageFilter.Kernel((3, 3), (0, -1, 0, -1, 5, -1, 0, -1, 0), scale=1, offset=0)
        return _map_rgb(img, lambda rgb: rgb.filter(kernel))
    if name == "vignette":
        return _overlay_vignette(img, 0.65)
    raise OpError(f"filtro no soportado: {name_raw!r}")


def _draw_round_line(draw, x1: float, y1: float, x2: float, y2: float, width: int, fill) -> None:
    draw.line([(x1, y1), (x2, y2)], fill=fill, width=width)
    if width > 2:
        r = width / 2.0
        for cx, cy in ((x1, y1), (x2, y2)):
            draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=fill)


def _op_annotate(img: "Image.Image", op: dict) -> "Image.Image":
    atype = op.get("type")
    if not isinstance(atype, str) or atype not in ANNOTATION_TYPES:
        raise OpError(f"'type' debe ser uno de: {', '.join(ANNOTATION_TYPES)}")
    color = parse_color(op.get("color"), "#ff3b30")
    fill = color + (255,)
    out = img.copy()
    draw = ImageDraw.Draw(out)
    if atype == "text":
        text = op.get("text")
        if not isinstance(text, str) or not text.strip():
            raise OpError("'text' debe ser una cadena no vacía")
        x = _num(op, "x", required=True)
        y = _num(op, "y", required=True)
        size = _num(op, "size", 32.0, lo=4.0, hi=500.0)
        font = get_font(round(size), True)
        safe_draw_text(draw, (round(x), round(y)), text, font, fill, "la")
        return out
    if atype in ("line", "arrow"):
        x1 = _num(op, "x1", required=True)
        y1 = _num(op, "y1", required=True)
        x2 = _num(op, "x2", required=True)
        y2 = _num(op, "y2", required=True)
        width_f = _num(op, "width", 6.0, lo=1.0, hi=200.0)
        width = max(1, round(width_f))
        _draw_round_line(draw, x1, y1, x2, y2, width, fill)
        if atype == "arrow":
            dx, dy = x2 - x1, y2 - y1
            if math.hypot(dx, dy) > 0.01:
                ang = math.atan2(dy, dx)
                head = max(width_f * 3.2, 11.0)
                spread = math.pi / 7.0
                p1 = (x2 - head * math.cos(ang - spread), y2 - head * math.sin(ang - spread))
                p2 = (x2 - head * math.cos(ang + spread), y2 - head * math.sin(ang + spread))
                draw.polygon([(x2, y2), p1, p2], fill=fill)
        return out
    # rect / circle
    x = _num(op, "x", required=True)
    y = _num(op, "y", required=True)
    w = _num(op, "w", required=True)
    h = _num(op, "h", required=True)
    if w <= 0 or h <= 0:
        raise OpError("'w' y 'h' deben ser mayores que 0")
    width_f = _num(op, "width", 6.0, lo=1.0, hi=200.0)
    width = max(1, round(width_f))
    x1, y1 = round(x), round(y)
    x2, y2 = round(x + w), round(y + h)
    if x2 <= x1:
        x2 = x1 + 1
    if y2 <= y1:
        y2 = y1 + 1
    if atype == "rect":
        draw.rectangle([x1, y1, x2, y2], outline=fill, width=width)
    else:
        draw.ellipse([x1, y1, x2, y2], outline=fill, width=width)
    return out


def _normalize_position(value: Any) -> str:
    if value is None:
        return "bottom-right"
    if not isinstance(value, str):
        raise OpError(f"'position' no válida: {value!r}")
    p = value.strip().lower()
    if p == "middle-center":
        p = "center"
    if p not in POSITION_LABELS:
        raise OpError(f"'position' no válida: {value!r}. Usa una de: {', '.join(POSITION_LABELS)}")
    return p


def _op_watermark(img: "Image.Image", op: dict) -> "Image.Image":
    text = op.get("text")
    if not isinstance(text, str) or not text.strip():
        raise OpError("'text' debe ser una cadena no vacía")
    pos = _normalize_position(op.get("position"))
    opacity = _num(op, "opacity", 0.5, lo=0.0, hi=1.0)
    color = parse_color(op.get("color"), "#ffffff")
    raw_size = _num(op, "size", 0.0, lo=0.0, hi=4000.0)
    W, H = img.size
    if raw_size and raw_size > 0:
        font_px = max(1, round(raw_size))
    else:
        font_px = max(12, round(min(W, H) * 0.045))
    margin = max(10, round(min(W, H) * 0.025))
    font = get_font(font_px, True)
    if pos == "center":
        vert, horiz = "middle", "center"
    else:
        vert, horiz = pos.split("-", 1)
    x = margin if horiz == "left" else W / 2.0 if horiz == "center" else W - margin
    y = margin if vert == "top" else H / 2.0 if vert == "middle" else H - margin
    anchor = {"left": "l", "center": "m", "right": "r"}[horiz] + {"top": "a", "middle": "m", "bottom": "d"}[vert]
    xy = (round(x), round(y))
    alpha = int(round(255 * clamp(opacity, 0.0, 1.0)))

    # Sombra suave (equivalente al shadowBlur de Canvas 2D).
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow)
    offset_y = max(1, round(font_px * 0.05))
    shadow_alpha = int(round(alpha * 0.68))
    safe_draw_text(sdraw, (xy[0], xy[1] + offset_y), text, font, (0, 0, 0, shadow_alpha), anchor)
    try:
        shadow = shadow.filter(ImageFilter.GaussianBlur(radius=max(1.0, font_px * 0.04)))
    except Exception:
        pass
    out = Image.alpha_composite(img, shadow)

    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ldraw = ImageDraw.Draw(layer)
    safe_draw_text(ldraw, xy, text, font, color + (alpha,), anchor)
    return Image.alpha_composite(out, layer)


OP_HANDLERS = {
    "crop": _op_crop,
    "rotate": _op_rotate,
    "flip": _op_flip,
    "resize": _op_resize,
    "adjust": _op_adjust,
    "filter": _op_filter,
    "annotate": _op_annotate,
    "watermark": _op_watermark,
}


def apply_operation(img: "Image.Image", op: Any, index: int) -> "Image.Image":
    if not isinstance(op, dict):
        raise OpError(f"Operación #{index + 1}: debe ser un objeto JSON.")
    name = op.get("op")
    if not isinstance(name, str) or not name:
        raise OpError(f"Operación #{index + 1}: falta el campo 'op'.")
    handler = OP_HANDLERS.get(name)
    if handler is None:
        raise OpError(f"Operación #{index + 1}: operación no soportada: {name!r}. Usa: {', '.join(OP_HANDLERS)}.")
    try:
        return handler(img, op)
    except OpError as exc:
        raise OpError(f"Operación #{index + 1} ({name}): {exc}") from exc


# ---------------------------------------------------------------------------
# Contexto del servidor y salida de archivos
# ---------------------------------------------------------------------------
def extract_config(html_text: str) -> dict:
    m = re.search(
        r"<script[^>]*\bid=[\"']photo-editor-config[\"'][^>]*>(.*?)</script>",
        html_text, re.S | re.I,
    )
    if not m:
        raise ValueError(
            "El HTML no contiene la configuración de photo-editor. "
            "Genéralo de nuevo con scripts/build_editor.py."
        )
    try:
        cfg = json.loads(m.group(1))
    except json.JSONDecodeError as exc:
        raise ValueError(f"La configuración embebida en el HTML no es JSON válido: {exc}") from exc
    if not isinstance(cfg, dict):
        raise ValueError("La configuración embebida en el HTML no es un objeto JSON.")
    return cfg


def normalize_api_format(value: Any) -> str:
    if not isinstance(value, str):
        raise ApiError(400, "El campo 'format' debe ser 'png' o 'jpeg'.")
    v = value.strip().lower()
    if v == "jpg":
        v = "jpeg"
    if v not in ("png", "jpeg"):
        raise ApiError(400, f"Formato no soportado: {value!r}. Usa 'png' o 'jpeg'.")
    return v


def parse_quality(value: Any) -> float:
    if value is None:
        return 0.9
    if not _is_number(value):
        raise ApiError(400, "El campo 'quality' debe ser un número entre 0 y 1.")
    q = float(value)
    if q < 0.0 or q > 1.0:
        raise ApiError(400, "El campo 'quality' debe estar entre 0 y 1 (por ejemplo 0.9).")
    return q


def write_output_atomic(path: Path, data: bytes) -> None:
    """Escribe data en path creando directorios y usando reemplazo atómico."""
    try:
        if path.exists() and path.is_dir():
            raise ApiError(500, f"La ruta de salida es un directorio, no un archivo: {path}")
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(f".{path.name}.{os.getpid()}.{threading.get_ident()}.tmp")
        try:
            tmp.write_bytes(data)
            os.replace(tmp, path)
        finally:
            try:
                if tmp.exists():
                    tmp.unlink()
            except OSError:
                pass
    except ApiError:
        raise
    except PermissionError as exc:
        raise ApiError(500, f"Permiso denegado al escribir la imagen de salida '{path}': {exc}") from exc
    except OSError as exc:
        raise ApiError(500, f"No se pudo escribir el archivo de salida '{path}': {exc}") from exc


class EditorContext:
    def __init__(self, *, html_path: Path, html_bytes: bytes, config: dict,
                 source_bytes: bytes, source_format: str, source_size: tuple[int, int],
                 source_name: str, input_path: Path | None, base_dir: Path, out_arg: Path | None):
        self.html_path = html_path
        self.html_bytes = html_bytes
        self.config = config
        self.source_bytes = source_bytes
        self.source_format = source_format
        self.source_size = source_size
        self.source_name = source_name
        self.input_path = input_path
        self.base_dir = base_dir
        self.out_arg = out_arg
        self.stem = Path(source_name).stem or "imagen"
        self.out_suffix_format = self._suffix_format(out_arg)
        self.lock = threading.RLock()
        self.port = 0

    @staticmethod
    def _suffix_format(path: Path | None) -> str | None:
        if path is None:
            return None
        suffix = path.suffix.lower()
        if suffix == ".png":
            return "png"
        if suffix in (".jpg", ".jpeg"):
            return "jpeg"
        return None

    def default_out_path(self, api_format: str) -> Path:
        ext = "jpg" if api_format == "jpeg" else "png"
        return self.base_dir / f"{self.stem}_edited.{ext}"

    def resolve_output(self, request_format: str) -> tuple[Path, str]:
        """Devuelve (ruta, formato_efectivo). La extensión de --out manda si es .png/.jpg/.jpeg."""
        if self.out_arg is not None:
            target = self.out_suffix_format or request_format
            return self.out_arg, target
        return self.default_out_path(request_format), request_format

    def open_source_rgba(self) -> "Image.Image":
        return load_rgba(self.source_bytes, transpose_exif=True)


def encode_payload_image(img: "Image.Image", api_format: str, quality: float) -> bytes:
    data, _ = encode_for_api(img, api_format, quality)
    return data


def build_save_meta(path: Path, out_bytes: bytes) -> dict:
    fmt_pil, width, height = inspect_image_bytes(out_bytes)
    api_fmt = "jpeg" if fmt_pil == "JPEG" else "png" if fmt_pil == "PNG" else fmt_pil.lower()
    return {
        "path": str(path.resolve()),
        "width": width,
        "height": height,
        "bytes": len(out_bytes),
        "format": api_fmt,
        "mime": MIME_BY_API_FORMAT.get(api_fmt, f"image/{api_fmt}"),
    }


def encode_save_image(raw: bytes, detected_format: str, target_format: str, quality: float) -> bytes:
    """Reutiliza los bytes si ya están en el formato destino; si no, convierte con Pillow."""
    if target_format == "png" and detected_format == "PNG":
        return raw
    if target_format == "jpeg" and detected_format == "JPEG":
        return raw
    img = load_rgba(raw, transpose_exif=False)
    return encode_payload_image(img, target_format, quality)


# ---------------------------------------------------------------------------
# Handler HTTP
# ---------------------------------------------------------------------------
class EditorHandler(BaseHTTPRequestHandler):
    server_version = "PhotoEditor/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        # Salida limpia: el servidor imprime la URL y los errores relevantes.
        pass

    # ---- helpers de respuesta ----
    def _send_bytes(self, status: int, body: bytes, content_type: str, extra_headers: dict[str, str] | None = None) -> None:
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass

    def _json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(status, body, "application/json; charset=utf-8")

    def _read_json(self) -> dict:
        length_header = self.headers.get("Content-Length")
        if length_header is None:
            raise ApiError(411, "Falta la cabecera Content-Length.")
        try:
            length = int(length_header)
        except ValueError as exc:
            raise ApiError(400, "Content-Length no válido.") from exc
        if length < 0:
            raise ApiError(400, "Content-Length no válido.")
        if length > MAX_BODY_BYTES:
            raise ApiError(413, f"El cuerpo de la petición supera el máximo permitido ({MAX_BODY_BYTES // (1024 * 1024)} MB).")
        raw = self.rfile.read(length)
        if len(raw) != length:
            raise ApiError(400, "La petición se cortó antes de recibir todo el cuerpo.")
        try:
            payload = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ApiError(400, f"El cuerpo no es JSON válido: {exc}") from exc
        if not isinstance(payload, dict):
            raise ApiError(400, "El cuerpo JSON debe ser un objeto.")
        return payload

    @property
    def ctx(self) -> EditorContext:
        return self.server.ctx  # type: ignore[attr-defined]

    # ---- GET ----
    def do_GET(self) -> None:
        path = self.path.split("?", 1)[0]
        try:
            if path in ("/", "/index.html", "/editor.html"):
                self._send_bytes(200, self.ctx.html_bytes, "text/html; charset=utf-8")
            elif path == "/image":
                mime = MIME_BY_FORMAT.get(self.ctx.source_format, "application/octet-stream")
                self._send_bytes(200, self.ctx.source_bytes, mime)
            elif path == "/config":
                self._json(200, self._config_payload())
            elif path == "/favicon.ico":
                self._send_bytes(204, b"", "image/x-icon")
            else:
                self._json(404, {"error": f"Ruta no encontrada: {path}"})
        except ApiError as exc:
            self._json(exc.status, {"error": exc.message})
        except Exception as exc:  # pragma: no cover - defensivo
            self._json(500, {"error": f"Error interno del servidor: {exc}"})

    def _config_payload(self) -> dict:
        ctx = self.ctx
        fixed = ctx.out_arg is not None and ctx.out_suffix_format is not None
        default_fmt = ctx.out_suffix_format if fixed else "png"
        return {
            "out": str(ctx.out_arg.resolve()) if ctx.out_arg is not None else None,
            "format": default_fmt,
            "fixedFormat": fixed,
            "inputName": ctx.source_name,
            "width": ctx.source_size[0],
            "height": ctx.source_size[1],
            "sourceFormat": ctx.source_format,
            "port": ctx.port,
            "html": str(ctx.html_path.resolve()),
        }

    # ---- POST ----
    def do_POST(self) -> None:
        path = self.path.split("?", 1)[0]
        try:
            if path == "/save":
                self._handle_save()
            elif path == "/apply":
                self._handle_apply()
            elif path == "/shutdown":
                self._handle_shutdown()
            else:
                raise ApiError(404, f"Ruta no encontrada: {path}")
        except ApiError as exc:
            self._json(exc.status, {"error": exc.message})
        except Exception as exc:  # pragma: no cover - defensivo
            self._json(500, {"error": f"Error interno del servidor: {exc}"})

    def _handle_save(self) -> None:
        payload = self._read_json()
        if "image" not in payload:
            raise ApiError(400, "Falta el campo 'image' (data URL base64).")
        req_fmt: str | None = None
        if payload.get("format") is not None:
            req_fmt = normalize_api_format(payload.get("format"))
        quality = parse_quality(payload.get("quality", 0.9))
        try:
            detected, raw = decode_data_url(payload.get("image"), allowed_formats=SUPPORTED_SAVE_FORMATS)
        except ValueError as exc:
            raise ApiError(400, str(exc)) from exc
        ctx = self.ctx
        with ctx.lock:
            request_fmt = req_fmt or ctx.out_suffix_format or "png"
            out_path, target_fmt = ctx.resolve_output(request_fmt)
            try:
                out_bytes = encode_save_image(raw, detected, target_fmt, quality)
            except Exception as exc:
                raise ApiError(400, f"No se pudo convertir la imagen al formato {target_fmt.upper()}: {exc}") from exc
            write_output_atomic(out_path, out_bytes)
            meta = build_save_meta(out_path, out_bytes)
            if req_fmt is not None and req_fmt != target_fmt:
                meta["requestedFormat"] = req_fmt
                meta["note"] = (
                    f"Se guardó como {target_fmt.upper()} porque --out usa la extensión "
                    f"'{out_path.suffix or '(sin extensión)'}'."
                )
            meta["requestedFormat"] = meta.get("requestedFormat") or req_fmt or meta["format"]
        self._json(200, meta)

    def _handle_apply(self) -> None:
        payload = self._read_json()
        ops = payload.get("ops")
        if not isinstance(ops, list):
            raise ApiError(400, "El campo 'ops' debe ser una lista de operaciones.")
        if len(ops) > MAX_OPS:
            raise ApiError(400, f"Demasiadas operaciones ({len(ops)}); el máximo es {MAX_OPS}.")
        req_fmt: str | None = None
        if payload.get("format") is not None:
            req_fmt = normalize_api_format(payload.get("format"))
        quality = parse_quality(payload.get("quality", 0.9))
        ctx = self.ctx
        with ctx.lock:
            request_fmt = req_fmt or "png"
            out_path, target_fmt = ctx.resolve_output(request_fmt)
            try:
                img = ctx.open_source_rgba()
            except Exception as exc:
                raise ApiError(500, f"No se pudo abrir la imagen original: {exc}") from exc
            for idx, op in enumerate(ops):
                try:
                    img = apply_operation(img, op, idx)
                except OpError as exc:
                    raise ApiError(400, str(exc)) from exc
            try:
                out_bytes = encode_payload_image(img, target_fmt, quality)
            except Exception as exc:
                raise ApiError(500, f"No se pudo codificar la imagen resultante: {exc}") from exc
            write_output_atomic(out_path, out_bytes)
            meta = build_save_meta(out_path, out_bytes)
            meta["applied"] = len(ops)
            meta["requestedFormat"] = req_fmt or target_fmt
            if req_fmt is not None and req_fmt != target_fmt:
                meta["note"] = (
                    f"Se guardó como {target_fmt.upper()} porque --out usa la extensión "
                    f"'{out_path.suffix or '(sin extensión)'}'."
                )
        self._json(200, meta)

    def _handle_shutdown(self) -> None:
        self._json(200, {"ok": True, "message": "Servidor detenido."})
        threading.Thread(target=self.server.shutdown, daemon=True).start()


# ---------------------------------------------------------------------------
# Arranque
# ---------------------------------------------------------------------------
def _fail(message: str) -> "NoReturn":  # type: ignore[name-defined]
    print(f"Error: {message}", file=sys.stderr)
    raise SystemExit(1)


def load_context(html_path: Path, input_override: Path | None, out_arg: Path | None) -> EditorContext:
    if not html_path.exists():
        _fail(f"No existe el HTML del editor: {html_path}")
    if not html_path.is_file():
        _fail(f"La ruta de --html no es un archivo: {html_path}")
    try:
        html_bytes = html_path.read_bytes()
        html_text = html_bytes.decode("utf-8")
    except PermissionError:
        _fail(f"Permiso denegado al leer el HTML: {html_path}")
    except (OSError, UnicodeDecodeError) as exc:
        _fail(f"No se pudo leer el HTML '{html_path}': {exc}")

    try:
        config = extract_config(html_text)
    except ValueError as exc:
        _fail(str(exc))

    if input_override is not None:
        if not input_override.exists() or not input_override.is_file():
            _fail(f"No existe la imagen indicada en --input: {input_override}")
        try:
            raw = input_override.read_bytes()
        except PermissionError:
            _fail(f"Permiso denegado al leer la imagen: {input_override}")
        except OSError as exc:
            _fail(f"No se pudo leer la imagen '{input_override}': {exc}")
        try:
            source_fmt, width, height = inspect_image_bytes(raw)
        except ValueError as exc:
            _fail(f"Imagen de --input no válida: {exc}")
        source_bytes = raw
        source_size = (width, height)
        source_name = input_override.name
        input_meta: Path | None = input_override.resolve()
    else:
        try:
            data_url = config.get("image")
            source_fmt, source_bytes = decode_data_url(data_url, allowed_formats=SUPPORTED_INPUT_FORMATS)
            _, width, height = inspect_image_bytes(source_bytes)
        except ValueError as exc:
            _fail(
                "El HTML no contiene una imagen embebida válida "
                f"({exc}). Genéralo de nuevo con scripts/build_editor.py --input <imagen> --output <html>."
            )
        source_size = (width, height)
        raw_meta_path = config.get("inputPath")
        input_meta = Path(raw_meta_path) if isinstance(raw_meta_path, str) and raw_meta_path.strip() else None
        raw_name = config.get("inputName")
        if isinstance(raw_name, str) and raw_name.strip():
            source_name = Path(raw_name).name
        elif input_meta is not None:
            source_name = input_meta.name
        else:
            source_name = "imagen"

    if input_meta is not None and not input_meta.parent.exists():
        base_dir = html_path.parent
    elif input_meta is not None:
        base_dir = input_meta.parent
    else:
        base_dir = html_path.parent

    return EditorContext(
        html_path=html_path, html_bytes=html_bytes, config=config,
        source_bytes=source_bytes, source_format=source_fmt, source_size=source_size,
        source_name=source_name, input_path=input_meta, base_dir=base_dir, out_arg=out_arg,
    )


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Sirve el editor de fotos en localhost y guarda los resultados en disco."
    )
    parser.add_argument("--html", required=True, help="HTML generado por build_editor.py.")
    parser.add_argument("--out", default=None, help="Ruta del archivo de salida (por defecto <input>_edited.<ext>).")
    parser.add_argument("--input", default=None, help="Imagen original alternativa (opcional; por defecto la embebida en el HTML).")
    parser.add_argument("--port", type=int, default=None, help="Puerto local (por defecto el del HTML o 8765; 0 = libre).")
    parser.add_argument("--no-open", action="store_true", help="No intentar abrir el navegador automáticamente.")
    args = parser.parse_args(argv)
    if args.port is not None and not (0 <= args.port <= 65535):
        parser.error("--port debe estar entre 0 y 65535")
    return args


def main(argv: list[str] | None = None) -> int:
    _reconfigure_stdio()
    args = parse_args(argv)
    html_path = Path(args.html).expanduser()
    out_arg = Path(args.out).expanduser().resolve() if args.out else None
    input_override = Path(args.input).expanduser() if args.input else None
    if out_arg is not None and out_arg.exists() and out_arg.is_dir():
        _fail(f"La ruta de --out es un directorio, no un archivo: {out_arg}")
    ctx = load_context(html_path, input_override, out_arg)

    if args.port is not None:
        port = args.port
    else:
        raw_port = ctx.config.get("port", DEFAULT_PORT)
        try:
            port = int(raw_port)
            if not (0 <= port <= 65535):
                port = DEFAULT_PORT
        except (TypeError, ValueError):
            port = DEFAULT_PORT

    try:
        httpd = ThreadingHTTPServer(("127.0.0.1", port), EditorHandler)
    except OSError as exc:
        _fail(
            f"No se pudo abrir el puerto {port} en 127.0.0.1 ({exc}). "
            "Puede estar ocupado; prueba con --port <otro> o --port 0."
        )
    httpd.ctx = ctx  # type: ignore[attr-defined]
    ctx.port = int(httpd.server_address[1])
    url = f"http://127.0.0.1:{ctx.port}/"

    print(f"Photo Editor disponible en {url}", flush=True)
    print(f"HTML: {ctx.html_path.resolve()}", flush=True)
    if ctx.out_arg is not None:
        if ctx.out_suffix_format:
            print(f"Salida: {ctx.out_arg} ({ctx.out_suffix_format.upper()})", flush=True)
        else:
            print(f"Salida: {ctx.out_arg} (formato según la petición; por defecto PNG)", flush=True)
    else:
        print(f"Salida por defecto: {ctx.default_out_path('png')} o {ctx.default_out_path('jpeg')}", flush=True)
    print(f"Original: {ctx.source_name} ({ctx.source_format}, {ctx.source_size[0]}x{ctx.source_size[1]})", flush=True)
    print("Endpoints: GET /, GET /image, GET /config, POST /save, POST /apply, POST /shutdown", flush=True)

    if not args.no_open:
        def _open_browser() -> None:
            try:
                webbrowser.open(url)
            except Exception:
                pass
        timer = threading.Timer(0.35, _open_browser)
        timer.daemon = True
        timer.start()

    try:
        httpd.serve_forever(poll_interval=0.2)
    except KeyboardInterrupt:
        print("\nServidor detenido (Ctrl+C).", flush=True)
    finally:
        httpd.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

