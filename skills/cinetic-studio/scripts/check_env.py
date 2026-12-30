#!/usr/bin/env python3
"""Comprueba el entorno local de Cinetic Studio (Python, ffmpeg y librerías).

Uso:
    py -3 scripts/check_env.py
    py -3 scripts/check_env.py --json

Salida 0 si están las dependencias necesarias para una película gráfica
(Python 3.10+, ffmpeg/ffprobe con libx264, numpy, scipy, skia, uharfbuzz y cv2).
Las dependencias opcionales (Pillow, Playwright) solo generan avisos.
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import shutil
import subprocess
import sys


PYTHON_MIN = (3, 10)


def _run(args):
    try:
        out = subprocess.run(
            args,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=20,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if out.returncode != 0:
        return None
    return out.stdout


def _exe(name):
    path = shutil.which(name)
    if not path:
        return {"name": name, "ok": False, "path": None, "detail": "no está en PATH"}
    text = _run([path, "-version"]) or ""
    first = text.splitlines()[0].strip() if text else "versión desconocida"
    item = {"name": name, "ok": True, "path": path, "detail": first}
    if name == "ffmpeg":
        encoders = _run([path, "-hide_banner", "-encoders"]) or ""
        item["libx264"] = " libx264 " in encoders or "libx264" in encoders
        if not item["libx264"]:
            item["ok"] = False
            item["detail"] += " (falta el codificador libx264)"
    return item


def _module(name):
    spec = importlib.util.find_spec(name)
    if spec is None:
        return {"name": name, "ok": False, "detail": "no instalado"}
    version = "instalado"
    try:
        mod = __import__(name)
        version = str(getattr(mod, "__version__", "") or "instalado")
    except Exception as exc:  # pragma: no cover - diagnóstico
        return {"name": name, "ok": False, "detail": f"error al importar: {exc}"}
    return {"name": name, "ok": True, "detail": version}


def collect():
    py_ok = sys.version_info[:2] >= PYTHON_MIN
    report = {
        "python": {
            "version": ".".join(map(str, sys.version_info[:3])),
            "executable": sys.executable,
            "ok": py_ok,
            "detail": "ok" if py_ok else f"se necesita Python {PYTHON_MIN[0]}.{PYTHON_MIN[1]}+",
        },
        "tools": [_exe("ffmpeg"), _exe("ffprobe")],
        "required_modules": [_module(n) for n in ("numpy", "scipy", "skia", "uharfbuzz", "cv2")],
        "optional_modules": [_module(n) for n in ("PIL", "playwright")],
    }
    report["ok"] = bool(
        report["python"]["ok"]
        and all(t["ok"] for t in report["tools"])
        and all(m["ok"] for m in report["required_modules"])
    )
    report["missing"] = [
        item["name"]
        for item in [*report["tools"], *report["required_modules"]]
        if not item["ok"]
    ]
    if not report["python"]["ok"]:
        report["missing"].insert(0, "python")
    return report


def main(argv=None):
    parser = argparse.ArgumentParser(description="Comprueba el entorno de Cinetic Studio.")
    parser.add_argument("--json", action="store_true", help="imprime el informe en JSON")
    args = parser.parse_args(argv)

    report = collect()
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
        return 0 if report["ok"] else 1

    print("Cinetic Studio · comprobación del entorno")
    py = report["python"]
    print(f"  [{'ok' if py['ok'] else 'FALTA'}] python {py['version']} ({py['executable']})")
    for item in report["tools"]:
        print(f"  [{'ok' if item['ok'] else 'FALTA'}] {item['name']}: {item['detail']}")
    for item in report["required_modules"]:
        print(f"  [{'ok' if item['ok'] else 'FALTA'}] {item['name']}: {item['detail']}")
    for item in report["optional_modules"]:
        mark = "ok" if item["ok"] else "opcional"
        print(f"  [{mark}] {item['name']}: {item['detail']}")

    if report["ok"]:
        print("\nEntorno listo para renderizar películas gráficas.")
        if not all(m["ok"] for m in report["optional_modules"]):
            print("Opcionales ausentes: solo afectan a exportar Canvas (playwright) o usar Pillow.")
        return 0

    print("\nFaltan dependencias necesarias: " + ", ".join(report["missing"]))
    print("Instálalas con:")
    print("  py -3 -m pip install numpy scipy skia-python uharfbuzz opencv-python-headless Pillow")
    print("Y asegúrate de tener ffmpeg y ffprobe (con libx264) en el PATH.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
