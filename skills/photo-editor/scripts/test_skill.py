#!/usr/bin/env python3
"""Prueba de extremo a extremo de la Skill photo-editor.

Genera una imagen de prueba, construye el editor autocontenido con
build_editor.py, arranca el servidor local con serve_editor.py y ejercita:

    GET  /          (HTML del editor)
    GET  /image     (imagen original)
    GET  /config    (configuración de salida)
    POST /apply     (crop + rotate + sepia, sin navegador)
    POST /save      (data URL enviado por la UI)
    POST /apply     (caso de error -> 400)
    POST /shutdown  (detiene el servidor)

Verifica que los archivos de salida existen, se abren con Pillow y tienen las
dimensiones esperadas. Solo usa la biblioteca estándar y Pillow, por lo que se
ejecuta igual en Windows, macOS y Linux.

Uso:
    python scripts/test_skill.py [--keep] [--workdir DIR]

Códigos de salida: 0 si todo pasa, 1 si algo falla.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

SKILL_DIR = Path(__file__).resolve().parent.parent
BUILD_SCRIPT = SKILL_DIR / "scripts" / "build_editor.py"
SERVE_SCRIPT = SKILL_DIR / "scripts" / "serve_editor.py"

_results: list[tuple[bool, str, str]] = []


def check(name: str, ok: bool, detail: str = "") -> bool:
    _results.append((bool(ok), name, detail))
    tag = "PASS" if ok else "FAIL"
    line = f"[{tag}] {name}"
    if detail:
        line += f"  ->  {detail}"
    print(line, flush=True)
    return bool(ok)


def section(title: str) -> None:
    print(f"\n=== {title} ===", flush=True)


def free_port() -> int:
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])
    finally:
        s.close()


def http_get(port: int, path: str) -> tuple[int, str, bytes]:
    req = urllib.request.Request(f"http://127.0.0.1:{port}{path}")
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read()


def http_post(port: int, path: str, obj: dict, timeout: float = 60.0) -> tuple[int, bytes]:
    data = json.dumps(obj).encode("utf-8")
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}{path}",
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def wait_ready(port: int, proc: subprocess.Popen, timeout: float = 20.0) -> bool:
    deadline = time.time() + timeout
    while time.time() < deadline:
        if proc.poll() is not None:
            return False
        try:
            status, _, _ = http_get(port, "/config")
            if status == 200:
                return True
        except Exception:
            time.sleep(0.2)
    return False


def make_test_image(path: Path) -> tuple[int, int]:
    from PIL import Image, ImageDraw

    w, h = 640, 480
    im = Image.new("RGB", (w, h), (30, 90, 160))
    d = ImageDraw.Draw(im)
    d.rectangle([40, 40, 260, 200], fill=(240, 80, 60))
    d.ellipse([380, 260, 620, 460], fill=(250, 200, 40))
    d.line([(0, 0), (w - 1, h - 1)], fill=(255, 255, 255), width=6)
    d.text((60, 230), "PHOTO EDITOR TEST", fill=(255, 255, 255))
    im.save(path, format="PNG")
    return w, h


def make_data_url(size=(100, 80), color=(10, 200, 90)) -> str:
    import base64
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def image_dims(path: Path) -> tuple[str, int, int] | None:
    from PIL import Image

    try:
        with Image.open(path) as im:
            im.verify()
        with Image.open(path) as im:
            im.load()
            return (im.format or "").upper(), im.size[0], im.size[1]
    except Exception:
        return None


def assert_no_external_urls(html: str) -> tuple[bool, str]:
    """Comprueba que no hay URLs http(s) apuntando fuera de 127.0.0.1/localhost."""
    urls = re.findall(r"https?://[^\"'\s)<>]+", html)
    bad = []
    for u in urls:
        host = re.match(r"https?://([^/:?#]+)", u)
        host = host.group(1).lower() if host else ""
        if host not in ("127.0.0.1", "localhost", "[::1]"):
            bad.append(u)
    if bad:
        return False, "URLs externas: " + ", ".join(bad[:5])
    return True, f"{len(urls)} URL(s) locales/inline"


def run(workdir: Path, keep: bool, delete_workdir: bool = False) -> int:
    section("Preparación")
    input_png = workdir / "input.png"
    html_path = workdir / "editor.html"
    out_path = workdir / "edited.png"
    w, h = make_test_image(input_png)
    check("imagen de prueba generada", input_png.exists(), f"{w}x{h} en {input_png}")

    section("build_editor.py")
    if not check("build_editor.py existe", BUILD_SCRIPT.is_file(), str(BUILD_SCRIPT)):
        return 1
    proc = subprocess.run(
        [sys.executable, str(BUILD_SCRIPT), "--input", str(input_png), "--output", str(html_path)],
        capture_output=True, text=True, cwd=str(SKILL_DIR),
    )
    check("build_editor.py termina con código 0", proc.returncode == 0,
          (proc.stdout + proc.stderr).strip().splitlines()[-1] if (proc.stdout or proc.stderr) else "")
    check("HTML generado existe", html_path.is_file(), str(html_path))
    if not html_path.is_file():
        return 1
    html_text = html_path.read_text(encoding="utf-8")
    ok, detail = assert_no_external_urls(html_text)
    check("sin URLs de red externas en el HTML", ok, detail)
    check("HTML contiene la configuración inyectada",
          'id="photo-editor-config"' in html_text and "__PHOTO_EDITOR_CONFIG__" not in html_text)
    template_kb = (SKILL_DIR / "templates" / "editor.html").stat().st_size / 1024
    check("plantilla < 200 KB (sin imagen)", template_kb < 200, f"{template_kb:.1f} KB")

    section("serve_editor.py")
    if not check("serve_editor.py existe", SERVE_SCRIPT.is_file(), str(SERVE_SCRIPT)):
        return 1
    port = free_port()
    log_file = workdir / "server.log"
    with open(log_file, "w+", encoding="utf-8") as lf:
        server = subprocess.Popen(
            [sys.executable, str(SERVE_SCRIPT), "--html", str(html_path),
             "--out", str(out_path), "--port", str(port), "--no-open"],
            stdout=lf, stderr=subprocess.STDOUT, cwd=str(SKILL_DIR),
        )
    try:
        ready = wait_ready(port, server)
        if not check("servidor arranca y responde", ready,
                     f"puerto {port}; log: {log_file}" if not ready else f"puerto {port}"):
            if server.poll() is None:
                server.terminate()
            return 1

        section("GET endpoints")
        status, ctype, body = http_get(port, "/")
        check("GET / -> 200 text/html", status == 200 and "text/html" in ctype,
              f"status={status} ctype={ctype}")
        check("GET / devuelve el editor", b"<canvas" in body or b"photo-editor-config" in body)

        status, ctype, body = http_get(port, "/image")
        check("GET /image -> 200 image/png", status == 200 and "image/png" in ctype,
              f"status={status} ctype={ctype}")

        status, _, body = http_get(port, "/config")
        cfg = json.loads(body.decode("utf-8")) if status == 200 else {}
        check("GET /config -> 200 JSON", status == 200 and isinstance(cfg, dict),
              f"status={status}")
        check("/config informa la salida", cfg.get("out") == str(out_path.resolve()),
              f"out={cfg.get('out')}")

        section("POST /apply (crop + rotate + sepia)")
        ops = {
            "ops": [
                {"op": "crop", "x": 10, "y": 20, "w": 300, "h": 200},
                {"op": "rotate", "angle": 90},
                {"op": "filter", "name": "sepia"},
            ],
            "format": "png",
        }
        status, body = http_post(port, "/apply", ops)
        payload = json.loads(body.decode("utf-8")) if status == 200 else {}
        check("POST /apply -> 200", status == 200,
              f"status={status} {payload.get('error', '')}")
        if status == 200:
            check("/apply devuelve metadatos",
                  all(k in payload for k in ("path", "width", "height", "bytes")),
                  json.dumps({k: payload.get(k) for k in ("path", "width", "height", "bytes")}))
            # crop 300x200 -> rotate 90 intercambia dimensiones -> 200x300
            check("/apply dimensiones esperadas (200x300)",
                  payload.get("width") == 200 and payload.get("height") == 300,
                  f"width={payload.get('width')} height={payload.get('height')}")
            check("/apply applied == 3", payload.get("applied") == 3)
        check("archivo de salida /apply existe", out_path.exists(), str(out_path))
        dims = image_dims(out_path) if out_path.exists() else None
        check("salida /apply es PNG válida 200x300",
              dims is not None and dims[0] == "PNG" and dims[1] == 200 and dims[2] == 300,
              str(dims))

        section("POST /apply (caso de error)")
        status, body = http_post(port, "/apply", {"ops": [{"op": "no_existe"}]})
        check("POST /apply op inválida -> 400", status == 400, f"status={status}")
        status, body = http_post(port, "/apply",
                                {"ops": [{"op": "crop", "x": 0, "y": 0, "w": 0, "h": 0}]})
        check("POST /apply crop w/h=0 -> 400", status == 400, f"status={status}")

        section("POST /save (data URL de la UI)")
        data_url = make_data_url((100, 80))
        status, body = http_post(port, "/save",
                                 {"image": data_url, "format": "png", "quality": 0.9})
        spayload = json.loads(body.decode("utf-8")) if status == 200 else {}
        check("POST /save -> 200", status == 200,
              f"status={status} {spayload.get('error', '')}")
        if status == 200:
            check("/save devuelve metadatos",
                  all(k in spayload for k in ("path", "width", "height", "bytes")))
            check("/save dimensiones 100x80",
                  spayload.get("width") == 100 and spayload.get("height") == 80,
                  f"width={spayload.get('width')} height={spayload.get('height')}")
        sdims = image_dims(out_path) if out_path.exists() else None
        check("archivo de salida /save existe 100x80",
              sdims is not None and sdims[1] == 100 and sdims[2] == 80, str(sdims))

        section("POST /shutdown")
        status, body = http_post(port, "/shutdown", {})
        check("POST /shutdown -> 200", status == 200, f"status={status}")
        try:
            server.wait(timeout=8)
            check("servidor termina tras shutdown", server.poll() is not None,
                  f"exit={server.returncode}")
        except subprocess.TimeoutExpired:
            check("servidor termina tras shutdown", False, "timeout esperando el proceso")
            server.terminate()
    finally:
        if server.poll() is None:
            try:
                server.terminate()
                server.wait(timeout=5)
            except Exception:
                server.kill()

    section("Resumen")
    passed = sum(1 for ok, _, _ in _results if ok)
    failed = sum(1 for ok, _, _ in _results if not ok)
    print(f"\n{passed} OK, {failed} fallido(s).", flush=True)
    if failed:
        print("Pruebas fallidas:", flush=True)
        for ok, name, detail in _results:
            if not ok:
                print(f"  - {name}  {detail}", flush=True)
    result = 0 if failed == 0 else 1
    if delete_workdir and not keep:
        try:
            shutil.rmtree(workdir, ignore_errors=True)
            print(f"Workdir temporal eliminado: {workdir}", flush=True)
        except Exception:
            print(f"Workdir temporal conservado (no se pudo borrar): {workdir}", flush=True)
    else:
        print(f"\nWorkdir de prueba: {workdir}", flush=True)
    return result


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Prueba end-to-end de la Skill photo-editor.")
    parser.add_argument("--keep", action="store_true",
                        help="Conserva el directorio de trabajo tras la prueba.")
    parser.add_argument("--workdir", default=None,
                        help="Directorio de trabajo (por defecto uno temporal).")
    args = parser.parse_args(argv)

    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except (AttributeError, OSError):
            pass

    if args.workdir:
        workdir = Path(args.workdir).expanduser().resolve()
        workdir.mkdir(parents=True, exist_ok=True)
    else:
        workdir = Path(tempfile.mkdtemp(prefix="photo_editor_test_"))

    try:
        from PIL import Image  # noqa: F401
    except ImportError:
        print("Error: falta Pillow. Instálalo con: python -m pip install Pillow", file=sys.stderr)
        return 1

    delete_workdir = not bool(args.workdir)
    return run(workdir, args.keep, delete_workdir)


if __name__ == "__main__":
    raise SystemExit(main())