#!/usr/bin/env python3
"""Title Card · animación de título a MP4 (y GIF opcional) con Pillow + ffmpeg.

Solo necesita Pillow y ffmpeg en el PATH. No usa navegador ni Playwright.

Ejemplos:
  py -3 title_card.py --text ">> CraftCode Project" --out intro.mp4
  py -3 title_card.py --text "Lanzamiento 2.0" --style fade --subtitle "CraftCode" --out lanzamiento.mp4
  py -3 title_card.py --text "Novedades" --style slide --width 1280 --height 720 --fps 30 --out prueba.mp4
  py -3 title_card.py --text ">> CraftCode Project" --out intro.mp4 --gif intro.gif

Estilos: terminal (máquina de escribir + cursor + subrayado), fade (fundido) y slide (deslizar).
"""

from __future__ import annotations

import argparse
import math
import os
import random
import shutil
import subprocess
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
except ImportError as exc:  # pragma: no cover
    print("Falta Pillow. Instálalo con: py -3 -m pip install Pillow", file=sys.stderr)
    raise SystemExit(1) from exc


# --------------------------------------------------------------------------- #
# Utilidades de color y fuentes
# --------------------------------------------------------------------------- #

def hex_rgb(value: str) -> tuple[int, int, int]:
    v = value.strip().lstrip("#")
    if len(v) == 3:
        v = "".join(c * 2 for c in v)
    if len(v) != 6:
        raise argparse.ArgumentTypeError(f"color no válido: {value!r} (usa #rrggbb)")
    try:
        return tuple(int(v[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"color no válido: {value!r}") from exc


def mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return (
        int(round(a[0] + (b[0] - a[0]) * t)),
        int(round(a[1] + (b[1] - a[1]) * t)),
        int(round(a[2] + (b[2] - a[2]) * t)),
    )


def scale_color(c: tuple[int, int, int], k: float) -> tuple[int, int, int]:
    return tuple(max(0, min(255, int(round(v * k)))) for v in c)  # type: ignore[return-value]


def gradient_strip(colors: list[tuple[int, int, int]], width: int) -> Image.Image:
    """Franja horizontal RGB interpolando entre las paradas de color."""
    width = max(1, width)
    strip = Image.new("RGB", (width, 1))
    px = strip.load()
    stops = len(colors) - 1
    for x in range(width):
        pos = (x / max(1, width - 1)) * stops
        i = min(stops - 1, int(pos))
        t = pos - i
        px[x, 0] = mix(colors[i], colors[i + 1], t)
    return strip


def clamp01(v: float) -> float:
    return 0.0 if v < 0 else 1.0 if v > 1 else v


def ease_out(p: float) -> float:
    p = clamp01(p)
    return 1 - (1 - p) ** 3


def find_font(font_path: str | None, size: int) -> ImageFont.FreeTypeFont:
    candidates: list[Path] = []
    if font_path:
        candidates.append(Path(font_path))
    windir = Path(os.environ.get("WINDIR", r"C:\Windows")) / "Fonts"
    for name in (
        "consolab.ttf",
        "CascadiaMono-Bold.ttf",
        "segoeuib.ttf",
        "arialbd.ttf",
        "DejaVuSans-Bold.ttf",
    ):
        candidates.append(windir / name)
    for name in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
    ):
        candidates.append(Path(name))
    for cand in candidates:
        if cand.is_file():
            try:
                return ImageFont.truetype(str(cand), size)
            except OSError:
                continue
    raise SystemExit(
        "No se encontró una fuente TrueType. Pasa --font \"C:\\Windows\\Fonts\\segoeuib.ttf\"."
    )


def check_ffmpeg() -> str:
    exe = shutil.which("ffmpeg")
    if not exe:
        raise SystemExit("ffmpeg no está en el PATH. Instálalo o añádelo antes de continuar.")
    return exe


# --------------------------------------------------------------------------- #
# Fondo y partículas
# --------------------------------------------------------------------------- #

def make_background(w: int, h: int, bg: tuple[int, int, int], bg2: tuple[int, int, int]) -> Image.Image:
    sw, sh = 160, max(1, round(160 * h / w))
    small = Image.new("RGB", (sw, sh))
    px = small.load()
    cx, cy = sw / 2, sh * 0.42
    max_d = math.hypot(cx, cy * 1.25)
    for y in range(sh):
        for x in range(sw):
            d = clamp01(math.hypot(x - cx, y - cy) / max_d)
            px[x, y] = mix(bg2, bg, d ** 0.85)
    return small.resize((w, h), Image.Resampling.BICUBIC).convert("RGBA")


def make_particles(w: int, h: int, seed: int, colors: list[tuple[int, int, int]]):
    rng = random.Random(seed)
    k = w / 1920.0
    parts = []
    for i in range(26):
        parts.append(
            {
                "x": rng.random() * w,
                "y": h * (0.42 + rng.random() * 0.55),
                "r": (1.2 + rng.random() * 2.2) * k,
                "speed": (0.035 + rng.random() * 0.055) * h,
                "life": 4.5 + rng.random() * 5.0,
                "phase": rng.random() * 9.0,
                "color": colors[i % len(colors)],
            }
        )
    return parts


def draw_particles(frame: Image.Image, parts, t: float):
    layer = Image.new("RGBA", frame.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for p in parts:
        u = ((t + p["phase"]) / p["life"]) % 1.0
        y = p["y"] - p["speed"] * u * p["life"]
        alpha = int(190 * math.sin(math.pi * u) ** 1.2)
        if alpha <= 2:
            continue
        r = p["r"] * (0.75 + 0.45 * u)
        c = p["color"]
        d.ellipse((p["x"] - r, y - r, p["x"] + r, y + r), fill=(c[0], c[1], c[2], alpha))
    frame.paste(layer, (0, 0), layer)


# --------------------------------------------------------------------------- #
# Render de un fotograma
# --------------------------------------------------------------------------- #

class Scene:
    def __init__(self, args):
        self.args = args
        self.w, self.h = args.width, args.height
        self.fps = args.fps
        self.duration = args.duration
        self.bg = make_background(self.w, self.h, args.bg, args.bg2)
        self.accent = args.accent
        self.accent2 = args.accent2
        self.accent3 = args.accent3
        self.subtitle_color = args.subtitle_color
        self.parts = make_particles(self.w, self.h, args.seed, [self.accent2, self.accent3, self.accent])

        raw = args.text.strip()
        if raw.startswith(">>"):
            self.prompt = ">>"
            self.rest = raw[2:].strip()
        else:
            self.prompt = ""
            self.rest = raw
        if not self.rest:
            raise SystemExit("--text necesita algo de texto después de '>>'.")

        # Tamaño de fuente que quepa en el 90 % del ancho.
        size = args.font_size or max(28, int(self.h * 0.068))
        probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
        while size > 16:
            font = find_font(args.font, size)
            gap = probe.textlength(" ", font=font) if self.prompt else 0.0
            pw = self._ink_width(probe, self.prompt, font) if self.prompt else 0.0
            rw = self._ink_width(probe, self.rest, font)
            if pw + gap + rw <= self.w * 0.90:
                break
            size -= 3
        self.font_size = size
        self.font = find_font(args.font, size)
        self.probe = probe
        self.gap = probe.textlength(" ", font=self.font) if self.prompt else 0.0
        self.p_left = self._bbox_left(probe, self.prompt, self.font) if self.prompt else 0.0
        self.p_w = self._ink_width(probe, self.prompt, self.font) if self.prompt else 0.0
        self.r_left = self._bbox_left(probe, self.rest, self.font)
        self.r_w = self._ink_width(probe, self.rest, self.font)
        self.total_w = self.p_w + self.gap + self.r_w
        self.start_x = (self.w - self.total_w) / 2
        self.prompt_x = self.start_x - self.p_left
        self.rest_x = self.start_x + self.p_w + self.gap - self.r_left
        self.baseline = int(self.h * 0.50 + size * 0.34)

        # Tiempos
        self.t0 = 0.35
        if args.style == "terminal":
            self.type_dur = max(0.5, min(2.4, self.duration * 0.45))
            self.type_end = self.t0 + self.type_dur
            self.line_start = self.type_end + 0.08
        elif args.style == "fade":
            self.type_dur = 0.0
            self.type_end = 0.55
            self.line_start = 0.45
        else:  # slide
            self.type_dur = 0.0
            self.type_end = 0.65
            self.line_start = 0.55
        self.line_dur = max(0.25, min(0.9, self.duration * 0.2))
        self.line_w = int(min(self.w * 0.30, self.w - 2 * self.start_x + 40))
        self.full_line = gradient_strip([self.accent2, self.accent3, self.accent], max(1, self.line_w))
        self.line_x = (self.w - self.line_w) / 2
        self.line_y = int(self.baseline + size * 0.46)
        self.thick = max(3, int(size * 0.06))
        self.full_grad = gradient_strip([self.accent2, self.accent3, self.accent], max(1, int(round(self.r_w))))

    @staticmethod
    def _bbox(draw, text, font):
        return draw.textbbox((0, 0), text, font=font, anchor="ls")

    @classmethod
    def _bbox_left(cls, draw, text, font):
        return cls._bbox(draw, text, font)[0]

    @classmethod
    def _ink_width(cls, draw, text, font):
        b = cls._bbox(draw, text, font)
        return b[2] - b[0]

    # -- helpers de dibujo -------------------------------------------------- #

    def _region(self, pad_extra=0):
        pad = int(self.font_size * 1.15) + pad_extra
        return (
            max(0, int(self.start_x) - pad),
            max(0, self.baseline - int(self.font_size * 1.9) - pad),
            min(self.w, int(self.start_x + self.total_w) + pad),
            min(self.h, self.baseline + int(self.font_size * 1.5) + pad),
        )

    def _draw_glow(self, frame, region, visible_rest):
        rx0, ry0, rx1, ry1 = region
        layer = Image.new("RGBA", (rx1 - rx0, ry1 - ry0), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        if self.prompt:
            d.text(
                (self.prompt_x - rx0, self.baseline - ry0),
                self.prompt,
                font=self.font,
                fill=(*self.accent, 130),
                anchor="ls",
            )
        if visible_rest:
            d.text(
                (self.rest_x - rx0, self.baseline - ry0),
                visible_rest,
                font=self.font,
                fill=(*self.accent3, 105),
                anchor="ls",
            )
        layer = layer.filter(ImageFilter.GaussianBlur(max(2, self.font_size * 0.24)))
        frame.paste(layer, (rx0, ry0), layer)

    def _draw_typed_gradient(self, frame, region, visible_rest):
        if not visible_rest:
            return
        rx0, ry0, rx1, ry1 = region
        size = (rx1 - rx0, ry1 - ry0)
        mask = Image.new("L", size, 0)
        ImageDraw.Draw(mask).text(
            (self.rest_x - rx0, self.baseline - ry0),
            visible_rest,
            font=self.font,
            fill=255,
            anchor="ls",
        )
        # Gradiente de región: columnas desde el inicio de la tinta de `rest`.
        grad = Image.new("RGB", size, self.accent3)
        ox = int(round(self.rest_x + self.r_left - rx0))
        gw = self.full_grad.width
        gw_clamped = max(0, min(gw, rx1 - rx0 - ox))
        if gw_clamped > 0:
            strip = self.full_grad.crop((0, 0, gw_clamped, 1)).resize((gw_clamped, size[1]), Image.Resampling.NEAREST)
            grad.paste(strip, (max(0, ox), 0))
        frame.paste(grad, (rx0, ry0), mask)

    def _draw_underline(self, frame, t):
        p = ease_out((t - self.line_start) / self.line_dur)
        if p <= 0:
            return
        w = max(1, int(round(self.line_w * p)))
        strip = self.full_line.crop((0, 0, w, self.thick)).convert("RGBA")
        x = int(round(self.line_x))
        y = int(round(self.line_y))
        # resplandor
        pad = self.thick * 8
        glow = Image.new("RGBA", (w + 2 * pad, self.thick + 2 * pad), (0, 0, 0, 0))
        glow.paste(strip, (pad, pad))
        glow = glow.filter(ImageFilter.GaussianBlur(self.thick * 2.2))
        r, g, b, a = glow.split()
        a = a.point(lambda v: int(v * 0.55))
        glow = Image.merge("RGBA", (r, g, b, a))
        gx, gy = x - pad, y - pad
        clip = (max(0, gx), max(0, gy), min(self.w, gx + glow.width), min(self.h, gy + glow.height))
        if clip[2] > clip[0] and clip[3] > clip[1]:
            frame.paste(glow.crop((clip[0] - gx, clip[1] - gy, clip[2] - gx, clip[3] - gy)),
                        (clip[0], clip[1]), glow.crop((clip[0] - gx, clip[1] - gy, clip[2] - gx, clip[3] - gy)))
        frame.paste(strip, (x, y), strip)

    def _draw_subtitle(self, frame, t):
        if not self.args.subtitle:
            return
        t_sub = self.line_start + self.line_dur * 0.4
        p = ease_out((t - t_sub) / 0.5)
        if p <= 0:
            return
        sub_size = max(14, int(self.font_size * 0.40))
        sub_font = find_font(self.args.font, sub_size)
        layer = Image.new("RGBA", (self.w, sub_size * 3), (0, 0, 0, 0))
        d = ImageDraw.Draw(layer)
        alpha = int(235 * p)
        d.text(
            (self.w / 2, sub_size * 1.5),
            self.args.subtitle,
            font=sub_font,
            fill=(*self.subtitle_color, alpha),
            anchor="ms",
        )
        y = int(self.baseline + self.font_size * 1.15)
        frame.paste(layer, (0, y), layer)

    # -- fotograma ---------------------------------------------------------- #

    def frame(self, t: float) -> Image.Image:
        frame = self.bg.copy()
        draw_particles(frame, self.parts, t)

        style = self.args.style
        offset_y = 0
        title_alpha = 1.0
        visible_rest = self.rest
        if style == "terminal":
            p = clamp01((t - self.t0) / self.type_dur) if self.type_dur > 0 else 1.0
            k = int(math.ceil(len(self.rest) * p)) if t > self.t0 else (len(self.rest) if t >= self.type_end else 0)
            k = max(0, min(len(self.rest), k))
            visible_rest = self.rest[:k]
            title_alpha = 1.0 if t >= self.t0 else clamp01(t / max(0.01, self.t0))
        elif style == "fade":
            p = clamp01(t / 0.55)
            title_alpha = p
            offset_y = -int(round((1 - ease_out(p)) * self.font_size * 0.45))
        else:  # slide
            p = ease_out(clamp01(t / 0.65))
            offset_y = int(round((1 - p) * self.font_size * 0.95))
            title_alpha = clamp01(t / 0.22)

        base_baseline = self.baseline
        self.baseline += offset_y
        region = self._region(pad_extra=abs(offset_y) + 4)

        # Fondo del texto con alfa (fade/slide): capa temporal para poder atenuar.
        if title_alpha < 0.999:
            tmp = Image.new("RGBA", frame.size, (0, 0, 0, 0))
            tmp.paste(self.bg, (0, 0))
            target = tmp
            draw_particles(target, self.parts, t)
            self._render_text_layers(target, region, visible_rest, t, style)
            r, g, b, a = tmp.split()
            a = a.point(lambda v: int(v * title_alpha))
            tmp = Image.merge("RGBA", (r, g, b, a))
            frame = Image.alpha_composite(frame, tmp)
        else:
            self._render_text_layers(frame, region, visible_rest, t, style)

        self._draw_subtitle(frame, t)
        self.baseline = base_baseline
        return frame.convert("RGB")

    def _render_text_layers(self, frame, region, visible_rest, t, style):
        self._draw_glow(frame, region, visible_rest)
        draw = ImageDraw.Draw(frame)
        if self.prompt:
            pulse = 0.82 + 0.18 * math.cos(2 * math.pi * (t / 2.4))
            draw.text(
                (self.prompt_x, self.baseline),
                self.prompt,
                font=self.font,
                fill=scale_color(self.accent, pulse),
                anchor="ls",
            )
        self._draw_typed_gradient(frame, region, visible_rest)

        # Cursor
        if style == "terminal":
            typing = self.t0 <= t < self.type_end
            after = t >= self.type_end
            blink_on = ((t - self.type_end) % 0.9) < 0.5 if after else True
            show_cursor = (typing or after) and blink_on
            advance = self.probe.textlength(visible_rest, font=self.font)
            cx = self.rest_x + advance + self.font_size * 0.08
        else:
            show_cursor = t > 0.3 and ((t - 0.3) % 0.9) < 0.5
            cx = self.rest_x + self.probe.textlength(self.rest, font=self.font) + self.font_size * 0.08
        if show_cursor:
            cw = max(4, int(self.font_size * 0.52))
            top = int(self.baseline - self.font_size * 0.82)
            bottom = int(self.baseline + self.font_size * 0.16)
            draw.rectangle((cx, top, cx + cw, bottom), fill=self.accent)
            # halo del cursor
            pad = cw * 2
            gl = Image.new("RGBA", (cw + 2 * pad, (bottom - top) + 2 * pad), (0, 0, 0, 0))
            ImageDraw.Draw(gl).rectangle((pad, pad, pad + cw, pad + bottom - top), fill=(*self.accent, 170))
            gl = gl.filter(ImageFilter.GaussianBlur(max(2, cw * 0.6)))
            frame.paste(gl, (int(cx) - pad, top - pad), gl)
            draw = ImageDraw.Draw(frame)
            draw.rectangle((cx, top, cx + cw, bottom), fill=self.accent)

        self._draw_underline(frame, t)


# --------------------------------------------------------------------------- #
# Codificación
# --------------------------------------------------------------------------- #

def encode_mp4(ffmpeg: str, out: Path, scene: Scene, crf: int, preset: str):
    out.parent.mkdir(parents=True, exist_ok=True)
    total = int(round(scene.duration * scene.fps))
    cmd = [
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-s", f"{scene.w}x{scene.h}", "-r", str(scene.fps), "-i", "-",
        "-an", "-c:v", "libx264", "-preset", preset, "-crf", str(crf),
        "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    assert proc.stdin is not None
    try:
        for i in range(total):
            img = scene.frame(i / scene.fps)
            proc.stdin.write(img.tobytes())
            if (i + 1) % max(1, total // 10) == 0 or i + 1 == total:
                print(f"  fotograma {i + 1}/{total}", flush=True)
    finally:
        proc.stdin.close()
    code = proc.wait()
    if code != 0:
        raise SystemExit(f"ffmpeg falló al codificar el MP4 (código {code}).")
    return total


def encode_gif(ffmpeg: str, mp4: Path, gif: Path, width: int = 480, fps: int = 15):
    cmd = [
        ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", str(mp4),
        "-vf", f"fps={fps},scale={width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse",
        str(gif),
    ]
    if subprocess.run(cmd).returncode != 0:
        raise SystemExit("ffmpeg falló al crear el GIF.")


# --------------------------------------------------------------------------- #
# CLI
# --------------------------------------------------------------------------- #

def parse_args(argv=None):
    p = argparse.ArgumentParser(
        description="Renderiza una animación de título a MP4 con Pillow + ffmpeg.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    p.add_argument("--text", required=True, help='Texto del título. Si empieza por ">>" se pinta como prompt.')
    p.add_argument("--out", required=True, type=Path, help="MP4 de salida")
    p.add_argument("--style", choices=("terminal", "fade", "slide"), default="terminal")
    p.add_argument("--subtitle", default="", help="Línea secundaria opcional")
    p.add_argument("--width", type=int, default=1920)
    p.add_argument("--height", type=int, default=1080)
    p.add_argument("--fps", type=int, default=30)
    p.add_argument("--duration", type=float, default=4.0)
    p.add_argument("--crf", type=int, default=18)
    p.add_argument("--preset", default="medium")
    p.add_argument("--font", default=None, help="Ruta a un TTF/OTF; si se omite se usa una sans del sistema")
    p.add_argument("--font-size", type=int, default=0, help="Tamaño en px (0 = automático)")
    p.add_argument("--bg", type=hex_rgb, default=hex_rgb("#0a0e17"))
    p.add_argument("--bg2", type=hex_rgb, default=hex_rgb("#101828"))
    p.add_argument("--accent", type=hex_rgb, default=hex_rgb("#4ade80"))
    p.add_argument("--accent2", type=hex_rgb, default=hex_rgb("#22d3ee"))
    p.add_argument("--accent3", type=hex_rgb, default=hex_rgb("#a78bfa"))
    p.add_argument("--subtitle-color", type=hex_rgb, default=hex_rgb("#cbd5e1"))
    p.add_argument("--seed", type=int, default=7)
    p.add_argument("--gif", type=Path, default=None, help="Crea también un GIF a partir del MP4")
    args = p.parse_args(argv)
    if args.width < 64 or args.height < 64 or args.width % 2 or args.height % 2:
        p.error("--width y --height deben ser pares y >= 64")
    if not (1 <= args.fps <= 120):
        p.error("--fps debe estar entre 1 y 120")
    if args.duration < 0.6:
        p.error("--duration debe ser al menos 0.6 s")
    return args


def main(argv=None):
    args = parse_args(argv)
    ffmpeg = check_ffmpeg()
    scene = Scene(args)
    print(f"Title Card · {args.style} · {args.width}x{args.height} @ {args.fps} fps · {args.duration:g} s")
    total = encode_mp4(ffmpeg, args.out, scene, args.crf, args.preset)
    print(f"MP4 listo: {args.out}  ({args.out.stat().st_size / 1024:.1f} KB, {total} fotogramas)")
    if args.gif:
        encode_gif(ffmpeg, args.out, args.gif)
        print(f"GIF listo: {args.gif}  ({args.gif.stat().st_size / 1024:.1f} KB)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
