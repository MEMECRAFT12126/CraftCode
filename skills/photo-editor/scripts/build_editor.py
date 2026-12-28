#!/usr/bin/env python3
"""Genera el editor HTML autocontenido de la Skill photo-editor.

Uso:
    python build_editor.py --input foto.jpg --output editor.html [--port 8765]

La imagen se valida con Pillow y se inyecta como data URL base64 dentro de la
plantilla templates/editor.html. El HTML resultante no necesita red externa.
"""

from __future__ import annotations

import argparse
import base64
import json
import sys
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
TEMPLATE_PATH = SKILL_DIR / "templates" / "editor.html"
PLACEHOLDER = "__PHOTO_EDITOR_CONFIG__"
SUPPORTED_FORMATS = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}
DEFAULT_PORT = 8765


def _reconfigure_stdio() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, OSError):
            pass


def fail(message: str) -> "NoReturn":  # type: ignore[name-defined]
    print(f"Error: {message}", file=sys.stderr)
    raise SystemExit(1)


def validate_image(input_path: Path) -> tuple[str, str, int, int, bytes]:
    """Devuelve (mime, formato, ancho, alto, bytes) o termina con error claro."""
    if not input_path.exists():
        fail(f"No existe la imagen de entrada: {input_path}")
    if not input_path.is_file():
        fail(f"La ruta de entrada no es un archivo: {input_path}")

    try:
        from PIL import Image, UnidentifiedImageError
    except ImportError:
        fail("Falta la dependencia Pillow. Instálala con: python -m pip install Pillow")

    try:
        raw = input_path.read_bytes()
    except PermissionError:
        fail(f"Permiso denegado al leer la imagen: {input_path}")
    except OSError as exc:
        fail(f"No se pudo leer la imagen '{input_path}': {exc}")

    if not raw:
        fail(f"La imagen está vacía o corrupta: {input_path}")

    try:
        with Image.open(input_path) as im:
            fmt = (im.format or "").upper()
            if fmt not in SUPPORTED_FORMATS:
                fail(
                    f"Formato no soportado ({fmt or 'desconocido'}) en '{input_path}'. "
                    "Usa PNG, JPEG o WebP."
                )
            size = im.size
            im.verify()
        # verify() invalida la imagen; reabrir para comprobar que se decodifica.
        with Image.open(input_path) as im2:
            im2.load()
            if im2.size != size or (im2.format or "").upper() != fmt:
                fail(f"La imagen está corrupta o cambió durante la validación: {input_path}")
    except SystemExit:
        raise
    except UnidentifiedImageError:
        fail(f"La imagen está corrupta o no se puede abrir: {input_path}")
    except PermissionError:
        fail(f"Permiso denegado al leer la imagen: {input_path}")
    except (OSError, ValueError, SyntaxError) as exc:
        fail(f"La imagen está corrupta o no se puede abrir ('{input_path}'): {exc}")

    return SUPPORTED_FORMATS[fmt], fmt, size[0], size[1], raw


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Genera un editor de fotos HTML autocontenido con la imagen embebida."
    )
    parser.add_argument("--input", required=True, help="Ruta de la imagen (PNG, JPEG o WebP).")
    parser.add_argument("--output", required=True, help="Ruta del HTML de salida.")
    parser.add_argument(
        "--port",
        type=int,
        default=DEFAULT_PORT,
        help=f"Puerto local que usará serve_editor.py por defecto (por defecto {DEFAULT_PORT}).",
    )
    args = parser.parse_args(argv)
    if not (0 <= args.port <= 65535):
        parser.error("--port debe estar entre 0 y 65535")
    return args


def main(argv: list[str] | None = None) -> int:
    _reconfigure_stdio()
    args = parse_args(argv)
    input_path = Path(args.input).expanduser()
    output_path = Path(args.output).expanduser()

    mime, fmt, width, height, raw = validate_image(input_path)

    if not TEMPLATE_PATH.is_file():
        fail(f"No se encuentra la plantilla del editor: {TEMPLATE_PATH}")
    try:
        template = TEMPLATE_PATH.read_text(encoding="utf-8")
    except OSError as exc:
        fail(f"No se pudo leer la plantilla '{TEMPLATE_PATH}': {exc}")

    occurrences = template.count(PLACEHOLDER)
    if occurrences != 1:
        fail(
            f"La plantilla '{TEMPLATE_PATH}' debe contener el marcador {PLACEHOLDER} "
            f"exactamente una vez (encontrado: {occurrences})."
        )

    data_url = f"data:{mime};base64," + base64.b64encode(raw).decode("ascii")
    config = {
        "version": "1.0.0",
        "image": data_url,
        "mime": mime,
        "inputName": input_path.name,
        "inputPath": str(input_path.resolve()),
        "width": width,
        "height": height,
        "port": args.port,
    }
    # json.dumps con ensure_ascii evita problemas de codificación; escapar '<'
    # impide que una ruta con "</script>" cierre la etiqueta antes de tiempo.
    config_json = json.dumps(config, ensure_ascii=True, separators=(",", ":")).replace("<", "\\u003c")
    html = template.replace(PLACEHOLDER, config_json)

    if output_path.exists() and output_path.is_dir():
        fail(f"La ruta de salida es un directorio, no un archivo: {output_path}")
    try:
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_text(html, encoding="utf-8", newline="\n")
    except PermissionError:
        fail(f"Permiso denegado al escribir el HTML de salida: {output_path}")
    except OSError as exc:
        fail(f"No se pudo escribir el HTML de salida '{output_path}': {exc}")

    size_kb = output_path.stat().st_size / 1024
    print(f"HTML generado: {output_path.resolve()}")
    print(f"Imagen embebida: {input_path.name} ({fmt}, {width}x{height}) | HTML: {size_kb:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
