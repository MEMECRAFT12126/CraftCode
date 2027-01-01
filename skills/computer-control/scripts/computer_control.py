#!/usr/bin/env python3
"""Computer Control de CraftCode: raton, teclado, capturas y puente con CraftCoder Web.

Uso rapido:
  python computer_control.py screenshot [ruta.png]
  python computer_control.py screen
  python computer_control.py move 640 360 [--duration 0.3]
  python computer_control.py click 640 360 [--button left|right] [--double]
  python computer_control.py type "texto"
  python computer_control.py key ctrl+l
  python computer_control.py scroll -5
  python computer_control.py open https://www.youtube.com
  python computer_control.py wait 1.5
  python computer_control.py web open planes
"""

from __future__ import annotations

import argparse
import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
import webbrowser
from datetime import datetime

IS_WINDOWS = os.name == "nt"

if IS_WINDOWS:
    import ctypes

    user32 = ctypes.windll.user32

MOUSEEVENTF_LEFTDOWN = 0x0002
MOUSEEVENTF_LEFTUP = 0x0004
MOUSEEVENTF_RIGHTDOWN = 0x0008
MOUSEEVENTF_RIGHTUP = 0x0010
MOUSEEVENTF_WHEEL = 0x0800
KEYEVENTF_KEYUP = 0x0002

VK = {
    "backspace": 0x08,
    "tab": 0x09,
    "enter": 0x0D,
    "return": 0x0D,
    "shift": 0x10,
    "ctrl": 0x11,
    "control": 0x11,
    "alt": 0x12,
    "pause": 0x13,
    "capslock": 0x14,
    "esc": 0x1B,
    "escape": 0x1B,
    "space": 0x20,
    "pageup": 0x21,
    "pagedown": 0x22,
    "end": 0x23,
    "home": 0x24,
    "left": 0x25,
    "up": 0x26,
    "right": 0x27,
    "down": 0x28,
    "insert": 0x2D,
    "delete": 0x2E,
    "win": 0x5B,
    "f1": 0x70,
    "f2": 0x71,
    "f3": 0x72,
    "f4": 0x73,
    "f5": 0x74,
    "f6": 0x75,
    "f11": 0x7A,
    "f12": 0x7B,
}

BRIDGE_URL = os.environ.get("CRAFTCODER_BRIDGE_URL", "http://127.0.0.1:8788")


class ControlError(RuntimeError):
    pass


def require_windows() -> None:
    if not IS_WINDOWS:
        raise ControlError("El control de raton y teclado solo esta disponible en Windows.")


def screen_size() -> tuple[int, int]:
    require_windows()
    return int(user32.GetSystemMetrics(0)), int(user32.GetSystemMetrics(1))


def cursor_pos() -> tuple[int, int]:
    require_windows()

    class POINT(ctypes.Structure):
        _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

    point = POINT()
    user32.GetCursorPos(ctypes.byref(point))
    return int(point.x), int(point.y)


def move_to(x: int, y: int, duration: float = 0.25) -> tuple[int, int]:
    require_windows()
    width, height = screen_size()
    x = max(0, min(width - 1, int(x)))
    y = max(0, min(height - 1, int(y)))
    start_x, start_y = cursor_pos()
    duration = max(0.0, min(3.0, float(duration)))
    steps = 1 if duration <= 0 else max(1, int(duration * 60))
    for step in range(1, steps + 1):
        t = step / steps
        eased = t * t * (3 - 2 * t)
        cx = int(round(start_x + (x - start_x) * eased))
        cy = int(round(start_y + (y - start_y) * eased))
        user32.SetCursorPos(cx, cy)
        if duration > 0:
            time.sleep(duration / steps)
    user32.SetCursorPos(x, y)
    return x, y


def click(x: int | None, y: int | None, button: str = "left", double: bool = False, duration: float = 0.25) -> tuple[int, int]:
    require_windows()
    if x is not None and y is not None:
        move_to(x, y, duration)
    else:
        x, y = cursor_pos()
    down = MOUSEEVENTF_RIGHTDOWN if button == "right" else MOUSEEVENTF_LEFTDOWN
    up = MOUSEEVENTF_RIGHTUP if button == "right" else MOUSEEVENTF_LEFTUP
    times = 2 if double else 1
    for _ in range(times):
        user32.mouse_event(down, 0, 0, 0, 0)
        time.sleep(0.04)
        user32.mouse_event(up, 0, 0, 0, 0)
        if times > 1:
            time.sleep(0.07)
    return int(x), int(y)


def scroll(amount: int) -> None:
    require_windows()
    user32.mouse_event(MOUSEEVENTF_WHEEL, 0, 0, int(amount) * 120, 0)


def _vk_for(key: str) -> int:
    name = key.strip().lower()
    if not name:
        raise ControlError("Tecla vacia.")
    if name in VK:
        return VK[name]
    if len(name) == 1:
        char = name.upper()
        if "A" <= char <= "Z" or "0" <= char <= "9":
            return ord(char)
    if len(name) > 1 and name.startswith("f") and name[1:].isdigit():
        number = int(name[1:])
        if 1 <= number <= 24:
            return 0x70 + number - 1
    raise ControlError(f"Tecla no reconocida: {key}")


def press_keys(combo: str, repeat: int = 1) -> None:
    require_windows()
    keys = [part for part in combo.replace(" ", "").split("+") if part]
    if not keys:
        raise ControlError("Combinacion de teclas vacia.")
    codes = [_vk_for(key) for key in keys]
    for _ in range(max(1, int(repeat))):
        for code in codes:
            user32.keybd_event(code, 0, 0, 0)
            time.sleep(0.02)
        for code in reversed(codes):
            user32.keybd_event(code, 0, KEYEVENTF_KEYUP, 0)
            time.sleep(0.02)


class _KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", ctypes.c_ushort),
        ("wScan", ctypes.c_ushort),
        ("dwFlags", ctypes.c_uint),
        ("time", ctypes.c_uint),
        ("dwExtraInfo", ctypes.c_void_p),
    ]


class _MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", ctypes.c_long),
        ("dy", ctypes.c_long),
        ("mouseData", ctypes.c_uint),
        ("dwFlags", ctypes.c_uint),
        ("time", ctypes.c_uint),
        ("dwExtraInfo", ctypes.c_void_p),
    ]


class _INPUTUNION(ctypes.Union):
    _fields_ = [("mi", _MOUSEINPUT), ("ki", _KEYBDINPUT)]


class _INPUT(ctypes.Structure):
    _fields_ = [("type", ctypes.c_uint), ("u", _INPUTUNION)]


def _send_inputs(inputs: list[_INPUT]) -> None:
    require_windows()
    array = (_INPUT * len(inputs))(*inputs)
    user32.SendInput(len(inputs), array, ctypes.sizeof(_INPUT))


def _type_key(vk: int) -> None:
    down = _INPUT(u=_INPUTUNION(ki=_KEYBDINPUT(wVk=vk, wScan=0, dwFlags=0, time=0, dwExtraInfo=None)), type=1)
    up = _INPUT(u=_INPUTUNION(ki=_KEYBDINPUT(wVk=vk, wScan=0, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=None)), type=1)
    _send_inputs([down, up])


def type_text(text: str, interval: float = 0.004) -> None:
    """Escribe el texto con SendInput Unicode en lotes, sin tocar el portapapeles."""
    require_windows()
    if text == "":
        return
    batch: list[_INPUT] = []
    for char in text:
        if char == "\r":
            continue
        if char == "\n":
            vk, flags = 0x0D, 0
        elif char == "\t":
            vk, flags = 0x09, 0
        else:
            vk, flags = 0, 0x0004
        scan = 0 if vk else ord(char)
        batch.append(_INPUT(u=_INPUTUNION(ki=_KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=flags, time=0, dwExtraInfo=None)), type=1))
        batch.append(_INPUT(u=_INPUTUNION(ki=_KEYBDINPUT(wVk=vk, wScan=scan, dwFlags=flags | KEYEVENTF_KEYUP, time=0, dwExtraInfo=None)), type=1))
        if len(batch) >= 64:
            _send_inputs(batch)
            batch = []
            if interval > 0:
                time.sleep(interval)
    if batch:
        _send_inputs(batch)


def screenshot(path: str | None = None) -> str:
    if not path:
        path = f"craftcode-screen-{datetime.now().strftime('%Y%m%d-%H%M%S')}.png"
    path = os.path.abspath(path)
    directory = os.path.dirname(path)
    if directory:
        os.makedirs(directory, exist_ok=True)
    try:
        from PIL import ImageGrab  # type: ignore

        image = ImageGrab.grab()
        image.save(path)
        return path
    except Exception:
        pass
    if IS_WINDOWS:
        script = (
            "Add-Type -AssemblyName System.Windows.Forms,System.Drawing; "
            "$b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; "
            "$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height; "
            "$g=[System.Drawing.Graphics]::FromImage($bmp); "
            "$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); "
            f"$bmp.Save('{path.replace(chr(39), chr(39) * 2)}',[System.Drawing.Imaging.ImageFormat]::Png)"
        )
        subprocess.run(
            ["powershell", "-NoProfile", "-STA", "-Command", script],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return path
    raise ControlError("No se pudo tomar la captura: instala Pillow (pip install pillow).")


def normalize_web_open(value: str) -> str:
    """Recupera la pagina si Git Bash convierte '/planes' en 'C:/.../Git/planes'."""
    text = value.strip()
    if not text:
        return text
    if re.match(r"^/?[A-Za-z]:[\\/]", text):
        parts = text.replace("\\", "/").rstrip("/").split("/")
        tail = parts[-1] if parts else ""
        if not tail or tail.lower() in ("git", "usr", "bin"):
            return "inicio"
        return tail
    return text


def web_action(action: str, args: list[str]) -> dict:
    payload = {"action": action}
    value = " ".join(args).strip()
    if action == "open":
        value = normalize_web_open(value)
    if value:
        payload["value"] = value
    request = urllib.request.Request(
        f"{BRIDGE_URL.rstrip('/')}/action",
        data=json.dumps(payload).encode("utf-8"),
        headers={"content-type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            body = response.read().decode("utf-8", errors="replace")
            try:
                return json.loads(body)
            except json.JSONDecodeError:
                return {"ok": True, "raw": body}
    except urllib.error.HTTPError as error:
        body = error.read().decode("utf-8", errors="replace")
        raise ControlError(f"El puente respondio {error.code}: {body}") from error
    except Exception as error:
        raise ControlError(
            "No se pudo conectar con el puente de CraftCoder Web. "
            "Arranca 'bun services/craftcode-website/scripts/craftcoder-bridge.mjs' "
            "y abre http://127.0.0.1:4173/craftcoder en el navegador."
        ) from error


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Computer Control de CraftCode")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("screenshot")
    p.add_argument("path", nargs="?")

    sub.add_parser("screen")

    p = sub.add_parser("move")
    p.add_argument("x", type=int)
    p.add_argument("y", type=int)
    p.add_argument("--duration", type=float, default=0.25)

    p = sub.add_parser("click")
    p.add_argument("x", type=int, nargs="?")
    p.add_argument("y", type=int, nargs="?")
    p.add_argument("--button", choices=["left", "right"], default="left")
    p.add_argument("--double", action="store_true")
    p.add_argument("--duration", type=float, default=0.25)

    p = sub.add_parser("type")
    p.add_argument("text", nargs="+")
    p.add_argument("--interval", type=float, default=0.001)

    p = sub.add_parser("key")
    p.add_argument("combo")
    p.add_argument("--repeat", type=int, default=1)

    p = sub.add_parser("scroll")
    p.add_argument("amount", type=int)

    p = sub.add_parser("open")
    p.add_argument("url")

    p = sub.add_parser("wait")
    p.add_argument("seconds", type=float)

    p = sub.add_parser("web")
    p.add_argument("action", choices=["open", "search", "click", "read", "type", "scroll", "back", "home", "wait"])
    p.add_argument("value", nargs="*")

    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    try:
        if args.command == "screenshot":
            path = screenshot(args.path)
            print(json.dumps({"ok": True, "path": path}, ensure_ascii=False))
        elif args.command == "screen":
            width, height = screen_size()
            print(json.dumps({"ok": True, "width": width, "height": height, "cursor": list(cursor_pos())}))
        elif args.command == "move":
            x, y = move_to(args.x, args.y, args.duration)
            print(json.dumps({"ok": True, "x": x, "y": y}))
        elif args.command == "click":
            x, y = click(args.x, args.y, args.button, args.double, args.duration)
            print(json.dumps({"ok": True, "x": x, "y": y}))
        elif args.command == "type":
            type_text(" ".join(args.text), args.interval)
            print(json.dumps({"ok": True}))
        elif args.command == "key":
            press_keys(args.combo, args.repeat)
            print(json.dumps({"ok": True}))
        elif args.command == "scroll":
            scroll(args.amount)
            print(json.dumps({"ok": True}))
        elif args.command == "open":
            webbrowser.open(args.url)
            print(json.dumps({"ok": True, "url": args.url}))
        elif args.command == "wait":
            time.sleep(max(0.0, args.seconds))
            print(json.dumps({"ok": True}))
        elif args.command == "web":
            if args.action == "wait":
                time.sleep(max(0.0, float(args.value[0]) if args.value else 0.5))
                print(json.dumps({"ok": True}))
            else:
                result = web_action(args.action, args.value)
                print(json.dumps(result, ensure_ascii=False))
                if result.get("ok") is False:
                    return 1
        return 0
    except ControlError as error:
        print(json.dumps({"ok": False, "error": str(error)}, ensure_ascii=False))
        return 1
    except Exception as error:  # noqa: BLE001 - el agente necesita leer el fallo real
        print(json.dumps({"ok": False, "error": f"{type(error).__name__}: {error}"}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    sys.exit(main())
