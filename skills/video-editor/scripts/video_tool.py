#!/usr/bin/env python3
"""CraftCode · herramienta de edicion de video con sonido, voz y subtitulos.

Todo es local (ffmpeg + faster-whisper opcional + edge-tts opcional). Una sola
pasada de render cuando no hay subtitulos; dos pasadas como maximo cuando se
queman subtitulos. Uso: py -3 video_tool.py <comando> ...

Comandos:
  info <archivo>
  edit <video> [opciones]          Edicion completa (cortes, silencios, aspecto, velocidad, voz, musica, subtitulos)
  silence-cut <video> [opciones]   Quita silencios y junta las partes utiles
  voice <texto> [-o voz.mp3]       Genera voz con edge-tts (voces neuronales de Microsoft)
  subtitles <video> [--burn]       Transcribe con faster-whisper y crea SRT (o lo quema en el video)
  mix <video> --voice voz.mp3 --music bgm.mp3   Solo mezcla audio sobre el video
"""
from __future__ import annotations

import argparse
import itertools
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = shutil.which("ffprobe") or "ffprobe"
ASPECTS = {"9:16": (1080, 1920), "16:9": (1920, 1080), "1:1": (1080, 1080), "4:5": (1080, 1350), "3:4": (1080, 1440)}
QUALITY = {"fast": ("veryfast", 22), "balanced": ("faster", 20), "best": ("medium", 18)}
COUNTER = itertools.count(1)


class ToolError(Exception):
    pass


def uid(prefix: str) -> str:
    return f"[{prefix}{next(COUNTER)}]"


def run(cmd, check=True, quiet=False):
    cmd = [str(part) for part in cmd]
    if not quiet:
        preview = " ".join(cmd[:8]) + (" …" if len(cmd) > 8 else "")
        print("$", preview)
    proc = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and proc.returncode != 0:
        tail = "\n".join((proc.stderr or proc.stdout or "").strip().splitlines()[-14:])
        raise ToolError(f"No se pudo ejecutar {' '.join(cmd[:3])}…\n{tail}")
    return proc


def even(value: float) -> int:
    number = int(round(value))
    return number if number % 2 == 0 else number + 1


def probe(path) -> dict:
    proc = run([FFPROBE, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)], quiet=True)
    data = json.loads(proc.stdout or "{}")
    streams = data.get("streams", [])
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    duration = float(data.get("format", {}).get("duration") or (video or {}).get("duration") or 0)
    fps = 0.0
    if video and video.get("r_frame_rate"):
        try:
            num, den = video["r_frame_rate"].split("/")
            fps = float(num) / float(den or 1)
        except Exception:
            fps = 0.0
    return {
        "path": str(path),
        "duration": duration,
        "has_video": video is not None,
        "has_audio": audio is not None,
        "width": int(video.get("width") or 0) if video else 0,
        "height": int(video.get("height") or 0) if video else 0,
        "fps": round(fps, 3),
        "size": int(data.get("format", {}).get("size") or 0),
        "audio_codec": (audio or {}).get("codec_name"),
    }


def print_info(info: dict) -> None:
    minutes = int(info["duration"] // 60)
    seconds = info["duration"] - minutes * 60
    mb = info["size"] / 1024 / 1024
    print(f"Archivo : {info['path']}")
    print(f"Duracion: {minutes}:{seconds:05.2f}  ({info['duration']:.2f} s)  ·  {mb:.2f} MB")
    if info["has_video"]:
        print(f"Video   : {info['width']}x{info['height']}  ·  {info['fps']} fps")
    if info["has_audio"]:
        print(f"Audio   : {info['audio_codec'] or 'si'}")


# ───────────────────────── silencios ─────────────────────────
def detect_silences(path, db=-35.0, min_silence=0.35):
    proc = run(
        [FFMPEG, "-hide_banner", "-nostats", "-i", str(path), "-vn", "-af", f"silencedetect=noise={db}dB:d={min_silence}", "-f", "null", "-"],
        check=False,
        quiet=True,
    )
    silences = []
    start = None
    for line in (proc.stderr or "").splitlines():
        match = re.search(r"silence_start:\s*(-?[\d.]+)", line)
        if match:
            start = max(0.0, float(match.group(1)))
        match = re.search(r"silence_end:\s*([\d.]+)", line)
        if match and start is not None:
            silences.append((start, float(match.group(1))))
            start = None
    if start is not None:
        silences.append((start, 1e9))
    return silences


def keep_segments(duration, silences, padding=0.08, min_keep=0.2):
    cuts = []
    for start, end in silences:
        cut_start, cut_end = start + padding, end - padding
        if cut_end - cut_start > 0.05:
            cuts.append((cut_start, cut_end))
    cuts.sort()
    merged = []
    for start, end in cuts:
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    keeps = []
    cursor = 0.0
    for start, end in merged:
        if start > cursor:
            keeps.append((cursor, min(start, duration)))
        cursor = max(cursor, end)
    if cursor < duration:
        keeps.append((cursor, duration))
    keeps = [(s, e) for s, e in keeps if e - s >= min_keep]
    return keeps or [(0.0, duration)]


def clip_segments(segments, start=0.0, end=None):
    result = []
    for seg_start, seg_end in segments:
        lo = max(seg_start, start)
        hi = min(seg_end, end if end is not None else seg_end)
        if hi - lo > 0.05:
            result.append((lo, hi))
    return result or segments


# ───────────────────────── voz y subtitulos ─────────────────────────
def generate_voice(text, out, voice="es-ES-AlvaroNeural", rate="+0%", volume="+0%", pitch="+0Hz"):
    text = (text or "").strip()
    if not text:
        raise ToolError("El texto de la voz esta vacio.")
    exe = shutil.which("edge-tts")
    base = [exe] if exe else [sys.executable, "-m", "edge_tts"]
    run(base + ["--voice", voice, "--rate", rate, "--volume", volume, "--pitch", pitch, "--text", text, "--write-media", str(out)])
    if not Path(out).exists() or Path(out).stat().st_size < 200:
        raise ToolError("edge-tts no genero audio. Comprueba la conexion a Internet.")


def fmt_ts(seconds: float) -> str:
    seconds = max(0.0, float(seconds))
    hours = int(seconds // 3600)
    minutes = int((seconds % 3600) // 60)
    secs = seconds % 60
    return f"{hours:02d}:{minutes:02d}:{int(secs):02d},{int(round((secs - int(secs)) * 1000)):03d}"


def transcribe_to_srt(media, srt_path, language=None, model="small", offset=0.0):
    try:
        from faster_whisper import WhisperModel
    except Exception as exc:  # pragma: no cover
        raise ToolError("Falta faster-whisper. Instala con: py -3 -m pip install faster-whisper") from exc
    engine = WhisperModel(str(model), device="cpu", compute_type="int8", cpu_threads=os.cpu_count() or 4)
    segments, _info = engine.transcribe(
        str(media), language=(language or None), vad_filter=False, beam_size=1, condition_on_previous_text=False
    )
    lines = []
    texts = []
    index = 0
    for segment in segments:
        text = (segment.text or "").strip()
        if not text:
            continue
        index += 1
        start = max(0.0, float(segment.start) + offset)
        end = max(start + 0.2, float(segment.end) + offset)
        lines += [str(index), f"{fmt_ts(start)} --> {fmt_ts(end)}", text, ""]
        texts.append(text)
    Path(srt_path).write_text("\n".join(lines), encoding="utf-8")
    return " ".join(texts)


# ───────────────────────── filtros ─────────────────────────
def atempo_chain(speed: float) -> str:
    parts = []
    remaining = speed
    while remaining > 2.0:
        parts.append("atempo=2.0")
        remaining /= 2.0
    while remaining < 0.5:
        parts.append("atempo=0.5")
        remaining /= 0.5
    parts.append(f"atempo={remaining:.4f}")
    return ",".join(parts)


def target_size(aspect, quality, src_w, src_h, max_height):
    if aspect not in ASPECTS:
        return None
    width, height = ASPECTS[aspect]
    if quality == "fast":
        width, height = even(width * 2 / 3), even(height * 2 / 3)
    return width, height


def escape_filter_path(path) -> str:
    return str(path).replace("\\", "/").replace(":", "\\:")


def escape_drawtext(text: str) -> str:
    text = text.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'").replace("%", "\\%")
    return text.replace("\\\n", " ").replace("\n", " ")


def assemble_video(parts, segments, has_audio, *, quality, aspect, fill, max_height, speed, src_w, src_h, title=None, subs=None):
    """Anade al grafo los filtros de video y devuelve (etiqueta_video, etiqueta_audio_original)."""
    labels = []
    for index, (start, end) in enumerate(segments):
        parts.append(f"[0:v]trim=start={start:.4f}:end={end:.4f},setpts=PTS-STARTPTS[v{index}]")
        if has_audio:
            parts.append(f"[0:a]atrim=start={start:.3f}:end={end:.3f},asetpts=PTS-STARTPTS[a{index}]")
        labels.append(f"[v{index}]" + (f"[a{index}]" if has_audio else ""))
    count = len(segments)
    if has_audio:
        out = uid("vcat")
        parts.append(f"{''.join(labels)}concat=n={count}:v=1:a=1{out}[ac0]")
        video, audio = out, "[ac0]"
    else:
        out = uid("vcat")
        parts.append(f"{''.join(labels)}concat=n={count}:v=1:a=0{out}")
        video, audio = out, None

    if abs(speed - 1.0) > 1e-3:
        out = uid("vsp")
        parts.append(f"{video}setpts=PTS/{speed:.4f}{out}")
        video = out
        if audio:
            out = uid("asp")
            parts.append(f"{audio}{atempo_chain(speed)}{out}")
            audio = out

    size = target_size(aspect, quality, src_w, src_h, max_height)
    if size:
        width, height = size
        if fill == "blur":
            bg, fg = uid("vbg"), uid("vfg")
            parts.append(f"{video}split=2{bg}{fg}")
            bgb, fgs, out = uid("vbgb"), uid("vfgs"), uid("vsc")
            parts.append(f"{bg}scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},boxblur=24:2{bgb}")
            parts.append(f"{fg}scale={width}:{height}:force_original_aspect_ratio=decrease{fgs}")
            parts.append(f"{bgb}{fgs}overlay=(W-w)/2:(H-h)/2{out}")
            video = out
        elif fill == "pad":
            out = uid("vsc")
            parts.append(f"{video}scale={width}:{height}:force_original_aspect_ratio=decrease,pad={width}:{height}:(ow-iw)/2:(oh-ih)/2:color=black{out}")
            video = out
        else:
            out = uid("vsc")
            parts.append(f"{video}scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}{out}")
            video = out
    else:
        if max_height and src_h > max_height:
            out = uid("vsc")
            parts.append(f"{video}scale=-2:{max_height}{out}")
            video = out
    # Dimensiones pares para H.264/yuv420p.
    out = uid("veven")
    parts.append(f"{video}scale=trunc(iw/2)*2:trunc(ih/2)*2{out}")
    video = out

    if title:
        font = "C\\:/Windows/Fonts/arialbd.ttf"
        out = uid("vtitle")
        parts.append(
            f"{video}drawtext=fontfile='{font}':text='{escape_drawtext(title)}':fontcolor=white:fontsize=h/12:borderw=4:bordercolor=black@0.85:x=(w-text_w)/2:y=h*0.10:enable='lt(t,3.2)'{out}"
        )
        video = out

    if subs:
        font_size = 16 if (size and size[1] >= 1600) else 18
        out = uid("vsubs")
        style = f"FontName=Arial,FontSize={font_size},Outline=1,Shadow=0,Bold=1,MarginV=36"
        parts.append(f"{video}subtitles=filename='{escape_filter_path(subs)}':force_style='{style}'{out}")
        video = out

    return video, audio


def mix_audio(parts, original_label, original_volume, sources, duration, loudnorm=True):
    """Devuelve la etiqueta final de audio o None. sources: [(etiqueta, volumen, retardo_ms)]."""
    streams = []
    if original_label and original_volume > 0.001:
        if abs(original_volume - 1.0) > 1e-3:
            out = uid("aorig")
            parts.append(f"{original_label}volume={original_volume:.3f}{out}")
            streams.append(out)
        else:
            streams.append(original_label)
    for label, volume, delay_ms in sources:
        out = uid("asrc")
        filters = ["aresample=48000", "aformat=sample_fmts=fltp:channel_layouts=stereo"]
        if delay_ms > 0:
            filters.append(f"adelay={int(delay_ms)}|{int(delay_ms)}")
        filters += [f"apad=whole_dur={duration:.3f}", f"atrim=0:{duration:.3f}", f"volume={volume:.3f}", "asetpts=PTS-STARTPTS"]
        parts.append(f"{label}{','.join(filters)}{out}")
        streams.append(out)
    if not streams:
        return None
    tail = "loudnorm=I=-16:TP=-1.5:LRA=11" if loudnorm else "alimiter=limit=0.95"
    final = uid("aout")
    if len(streams) == 1:
        parts.append(f"{streams[0]}{tail}{final}")
        return final
    mixed = uid("amix")
    parts.append(f"{''.join(streams)}amix=inputs={len(streams)}:duration=longest:dropout_transition=0:normalize=0{mixed}")
    parts.append(f"{mixed}{tail}{final}")
    return final


def ffmpeg_render(parts, video_label, audio_label, inputs, out_path, duration, quality, *, crf=None, preset=None):
    q_preset, q_crf = QUALITY[quality]
    preset = preset or q_preset
    crf = q_crf if crf is None else crf
    cmd = [FFMPEG, "-y", "-hide_banner", "-loglevel", "error"] + list(inputs)
    cmd += ["-filter_complex", ";".join(parts), "-map", video_label]
    if audio_label:
        cmd += ["-map", audio_label, "-c:a", "aac", "-b:a", "192k"]
    else:
        cmd += ["-an"]
    cmd += ["-c:v", "libx264", "-preset", preset, "-crf", str(crf), "-pix_fmt", "yuv420p"]
    if duration and duration > 0:
        cmd += ["-t", f"{duration:.3f}"]
    if str(out_path).lower().endswith(".mp4"):
        cmd += ["-movflags", "+faststart"]
    cmd += [str(out_path)]
    run(cmd, quiet=True)
    if not Path(out_path).exists() or Path(out_path).stat().st_size < 500:
        raise ToolError(f"No se creo la salida: {out_path}")


# ───────────────────────── edicion ─────────────────────────
def default_output(src: Path, suffix: str, output_dir=None, output=None) -> Path:
    if output:
        out = Path(output)
        if out.resolve() == src.resolve():
            out = out.with_name(out.stem + suffix + out.suffix)
    else:
        folder = Path(output_dir) if output_dir else src.parent / "output"
        out = folder / f"{src.stem}{suffix}{src.suffix or '.mp4'}"
    out.parent.mkdir(parents=True, exist_ok=True)
    return out


def voice_text(args) -> str | None:
    if getattr(args, "voiceover", None):
        return args.voiceover
    if getattr(args, "voice_script", None):
        return Path(args.voice_script).read_text(encoding="utf-8", errors="replace").strip()
    return None


def edit_media(args) -> Path:
    started = time.time()
    src = Path(args.input).resolve()
    if not src.exists():
        raise ToolError(f"No existe el archivo: {src}")
    info = probe(src)
    if not info["has_video"]:
        raise ToolError("La entrada no tiene video. Usa la skill audio-editor o video_tool.py voice.")

    duration = info["duration"]
    # 1) segmentos utiles
    silences = []
    if args.remove_silence and info["has_audio"]:
        print(f"· Detectando silencios (db={args.silence_db}, min={args.min_silence}s)…")
        silences = detect_silences(src, args.silence_db, args.min_silence)
        segments = keep_segments(duration, silences, args.silence_padding)
    else:
        segments = [(0.0, duration)]
    if args.trim_start or args.trim_end:
        segments = clip_segments(segments, args.trim_start or 0.0, args.trim_end)
    removed = duration - sum(e - s for s, e in segments)
    speed = max(0.25, min(4.0, float(args.speed or 1.0)))
    out_duration = sum(e - s for s, e in segments) / speed
    if out_duration <= 0.1:
        raise ToolError("Los segmentos utiles duran demasiado poco.")

    quality = args.quality
    aspect = args.aspect
    fill = args.fill
    max_height = 0 if aspect != "original" else args.max_height

    # 2) audio: voz y musica
    tmp = Path(tempfile.mkdtemp(prefix="craftcode-video-"))
    cleanup = True
    try:
        voice_path = None
        if getattr(args, "voice_audio", None):
            voice_path = Path(args.voice_audio)
            if not voice_path.exists():
                raise ToolError(f"No existe el audio de voz: {voice_path}")
        else:
            text = voice_text(args)
            if text:
                voice_path = tmp / "voz.mp3"
                print("· Generando voz con edge-tts…")
                generate_voice(text, voice_path, args.voice_name, args.voice_rate, args.voice_volume)
        music_path = Path(args.music) if getattr(args, "music", None) else None
        if music_path and not music_path.exists():
            raise ToolError(f"No existe la musica: {music_path}")

        # volumen del audio original
        if getattr(args, "no_original_audio", False):
            original_volume = 0.0
        elif args.original_volume is not None:
            original_volume = max(0.0, float(args.original_volume))
        elif voice_path and music_path:
            original_volume = 0.2
        elif voice_path:
            original_volume = 0.25
        elif music_path:
            original_volume = 0.4
        else:
            original_volume = 1.0

        voice_delay_ms = int(max(0.0, float(args.voice_delay or 0.0)) * 1000)
        sources_spec = []
        if voice_path:
            sources_spec.append(("voice", 1.0, voice_delay_ms))
        if music_path:
            sources_spec.append(("music", args.music_volume, 0))

        def build_sources(inputs_list, index_start, skip_voice=False):
            sources = []
            idx = index_start
            for kind, vol, delay in sources_spec:
                if skip_voice and kind == "voice":
                    continue
                path = voice_path if kind == "voice" else music_path
                inputs_list += ["-i", str(path)]
                sources.append((f"[{idx}:a]", vol, delay))
                idx += 1
            return sources

        burn = bool(args.burn_subtitles or getattr(args, "subtitles_only", False))
        srt_path = None
        if burn:
            baked_voice = False
            # Pasada 1: cortar/adaptar el video y conservar su audio original para transcribir.
            parts = []
            video, audio = assemble_video(
                parts, segments, info["has_audio"],
                quality="fast", aspect=aspect, fill=fill, max_height=max_height,
                speed=speed, src_w=info["width"], src_h=info["height"],
            )
            # Para transcribir hace falta audio: si el original se va a reemplazar, se conserva en la base.
            if audio is None and voice_path:
                # Sin audio original: transcribir la propia voz y anadirla a la base.
                baked_voice = True
                inputs = ["-i", str(src), "-i", str(voice_path)]
                a_label = mix_audio(parts, None, 0.0, [("[1:a]", 1.0, voice_delay_ms)], out_duration, loudnorm=False)
            else:
                inputs = ["-i", str(src)]
                a_label = audio
            base_path = tmp / "base.mp4"
            print("· Pasada 1/2: montando video base…")
            ffmpeg_render(parts, video, a_label, inputs, base_path, out_duration, "fast", crf=18, preset="veryfast")
            base_info = probe(base_path)
            # Transcribir
            print("· Transcribiendo audio para subtitulos…")
            srt_path = tmp / "subs.srt"
            if baked_voice:
                transcribe_to_srt(voice_path, srt_path, args.subtitle_lang, args.subtitle_model, offset=voice_delay_ms / 1000)
            else:
                transcribe_to_srt(base_path, srt_path, args.subtitle_lang, args.subtitle_model)
            if getattr(args, "subtitles_only", False) and getattr(args, "srt_output", None):
                target = Path(args.srt_output)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(srt_path, target)
                print(f"SRT: {target}")
                return target
            # Pasada 2: subtitulos quemados + mezcla final de audio.
            parts = []
            video, audio2 = assemble_video(
                parts, [(0.0, base_info["duration"])], base_info["has_audio"],
                quality=quality, aspect="original", fill=fill, max_height=0,
                speed=1.0, src_w=base_info["width"], src_h=base_info["height"],
                title=args.title, subs=srt_path,
            )
            inputs = ["-i", str(base_path)]
            sources = build_sources(inputs, 1, skip_voice=baked_voice)
            base_volume = 1.0 if baked_voice else original_volume
            a_final = mix_audio(parts, audio2, base_volume, sources, base_info["duration"], loudnorm=True)
            out_path = default_output(src, "-editado", getattr(args, "output_dir", None), getattr(args, "output", None))
            print("· Pasada 2/2: subtitulos y audio final…")
            ffmpeg_render(parts, video, a_final, inputs, out_path, base_info["duration"], quality)
        else:
            parts = []
            video, audio = assemble_video(
                parts, segments, info["has_audio"],
                quality=quality, aspect=aspect, fill=fill, max_height=max_height,
                speed=speed, src_w=info["width"], src_h=info["height"], title=args.title,
            )
            inputs = ["-i", str(src)]
            sources = build_sources(inputs, 1)
            if sources or original_volume == 0.0:
                a_final = mix_audio(parts, audio, original_volume, sources, out_duration, loudnorm=True)
            else:
                a_final = audio
            out_path = default_output(src, "-editado", getattr(args, "output_dir", None), getattr(args, "output", None))
            print("· Render en una pasada…")
            ffmpeg_render(parts, video, a_final, inputs, out_path, out_duration, quality)

        result = probe(out_path)
        print(f"Listo: {out_path}")
        print(
            f"  {info['duration']:.2f} s → {result['duration']:.2f} s"
            f" · {result['width']}x{result['height']}"
            f" · {result['size'] / 1024 / 1024:.2f} MB"
            f" · audio={'si' if result['has_audio'] else 'no'}"
            f" · {time.time() - started:.1f} s de proceso"
        )
        if removed > 0.2:
            print(f"  Silencios eliminados: {removed:.2f} s ({max(0.0, removed / duration * 100):.0f} %)")
        return out_path
    finally:
        if cleanup:
            shutil.rmtree(tmp, ignore_errors=True)


# ───────────────────────── comandos ─────────────────────────
def cmd_info(args):
    info = probe(args.input)
    print_info(info)
    return 0


def cmd_voice(args):
    out = Path(args.output) if args.output else Path(f"voz-{int(time.time())}.mp3")
    out.parent.mkdir(parents=True, exist_ok=True)
    text = args.text
    if args.file:
        text = Path(args.file).read_text(encoding="utf-8", errors="replace")
    generate_voice(text, out, args.voice, args.rate, args.volume, args.pitch)
    info = probe(out)
    print(f"Voz generada: {out} · {info['duration']:.2f} s")
    return 0


def cmd_subtitles(args):
    src = Path(args.input).resolve()
    if args.burn:
        ns = argparse.Namespace(
            input=str(src), output=args.output, output_dir=None, remove_silence=False, silence_db=-35.0,
            min_silence=0.35, silence_padding=0.08, quality=args.quality, aspect="original", fill="crop",
            max_height=1080, speed=1.0, trim_start=None, trim_end=None, voiceover=None, voice_script=None,
            voice_audio=None, voice_name="es-ES-AlvaroNeural", voice_rate="+0%", voice_volume="+0%",
            voice_delay=0.0, music=None, music_volume=0.12, original_volume=1.0, no_original_audio=False,
            burn_subtitles=True, subtitles_only=False, srt_output=None, subtitle_lang=args.subtitle_lang,
            subtitle_model=args.subtitle_model, title=None,
        )
        edit_media(ns)
        return 0
    out = Path(args.output) if args.output else src.with_suffix(".srt")
    out.parent.mkdir(parents=True, exist_ok=True)
    print("· Transcribiendo…")
    text = transcribe_to_srt(src, out, args.subtitle_lang, args.subtitle_model)
    print(f"Subtitulos: {out}")
    print(f"Texto: {text[:200]}{'…' if len(text) > 200 else ''}")
    return 0


def cmd_edit(args):
    edit_media(args)
    return 0


def build_parser():
    parser = argparse.ArgumentParser(description="CraftCode · editor de video con voz y sonido")
    sub = parser.add_subparsers(dest="command", required=True)

    p_info = sub.add_parser("info", help="Muestra datos del archivo")
    p_info.add_argument("input")
    p_info.set_defaults(func=cmd_info)

    p_voice = sub.add_parser("voice", help="Genera una voz (TTS) con edge-tts")
    p_voice.add_argument("text", nargs="?", default="")
    p_voice.add_argument("--file", help="Archivo de texto con el guion")
    p_voice.add_argument("-o", "--output", help="Salida (mp3 o wav)")
    p_voice.add_argument("--voice", default="es-ES-AlvaroNeural", help="Voz de edge-tts")
    p_voice.add_argument("--rate", default="+0%")
    p_voice.add_argument("--volume", default="+0%")
    p_voice.add_argument("--pitch", default="+0Hz")
    p_voice.set_defaults(func=cmd_voice)

    p_subs = sub.add_parser("subtitles", help="Transcribe y crea SRT (o quema subtitulos)")
    p_subs.add_argument("input")
    p_subs.add_argument("--burn", action="store_true", help="Quemar subtitulos en el video")
    p_subs.add_argument("--subtitle-lang", default=None, help="Idioma (es, en, …); por defecto autodetecta")
    p_subs.add_argument("--subtitle-model", default="small", help="Modelo de faster-whisper (tiny, base, small…)")
    p_subs.add_argument("--quality", choices=list(QUALITY), default="balanced")
    p_subs.add_argument("-o", "--output", help="Salida")
    p_subs.set_defaults(func=cmd_subtitles)

    def add_edit_args(p, silence_default=False):
        p.add_argument("input")
        p.add_argument("-o", "--output")
        p.add_argument("--output-dir")
        p.add_argument("--remove-silence", action="store_true", default=silence_default, help="Quitar silencios largos")
        p.add_argument("--silence-db", type=float, default=-35.0)
        p.add_argument("--min-silence", type=float, default=0.35)
        p.add_argument("--silence-padding", type=float, default=0.08)
        p.add_argument("--quality", choices=list(QUALITY), default="balanced")
        p.add_argument("--aspect", choices=["original", "9:16", "16:9", "1:1", "4:5", "3:4"], default="original")
        p.add_argument("--fill", choices=["crop", "blur", "pad"], default="crop")
        p.add_argument("--max-height", type=int, default=1080, help="Altura maxima con --aspect original (0 = no tocar)")
        p.add_argument("--speed", type=float, default=1.0)
        p.add_argument("--trim-start", type=float, default=None)
        p.add_argument("--trim-end", type=float, default=None)
        p.add_argument("--title", help="Texto en pantalla durante los primeros 3 s")
        p.add_argument("--voiceover", help="Texto para generar voz con edge-tts")
        p.add_argument("--voice-script", help="Archivo de texto para la voz")
        p.add_argument("--voice-audio", help="Audio de voz ya generado (mp3/wav)")
        p.add_argument("--voice-name", default="es-ES-AlvaroNeural")
        p.add_argument("--voice-rate", default="+0%")
        p.add_argument("--voice-volume", default="+0%")
        p.add_argument("--voice-delay", type=float, default=0.0)
        p.add_argument("--music", help="Musica de fondo (mp3/wav/m4a)")
        p.add_argument("--music-volume", type=float, default=0.12)
        p.add_argument("--original-volume", type=float, default=None)
        p.add_argument("--no-original-audio", action="store_true", help="Quitar el audio original")
        p.add_argument("--burn-subtitles", action="store_true")
        p.add_argument("--subtitle-lang", default=None)
        p.add_argument("--subtitle-model", default="small")
        p.set_defaults(func=cmd_edit)

    p_edit = sub.add_parser("edit", help="Edicion completa en una o dos pasadas")
    add_edit_args(p_edit)

    p_cut = sub.add_parser("silence-cut", help="Quitar silencios y apretar el video")
    add_edit_args(p_cut, silence_default=True)

    p_mix = sub.add_parser("mix", help="Mezclar voz y musica sobre un video sin cambiar imagen")
    p_mix.add_argument("input")
    p_mix.add_argument("-o", "--output")
    p_mix.add_argument("--voice-audio", help="Audio de voz (mp3/wav)")
    p_mix.add_argument("--voiceover", help="Texto para generar la voz")
    p_mix.add_argument("--voice-name", default="es-ES-AlvaroNeural")
    p_mix.add_argument("--voice-rate", default="+0%")
    p_mix.add_argument("--voice-volume", default="+0%")
    p_mix.add_argument("--voice-delay", type=float, default=0.0)
    p_mix.add_argument("--music", help="Musica de fondo")
    p_mix.add_argument("--music-volume", type=float, default=0.12)
    p_mix.add_argument("--original-volume", type=float, default=None)
    p_mix.add_argument("--no-original-audio", action="store_true")
    p_mix.add_argument("--quality", choices=list(QUALITY), default="balanced")
    p_mix.set_defaults(func=lambda a: cmd_edit(argparse.Namespace(
        input=a.input, output=a.output, output_dir=None, remove_silence=False, silence_db=-35.0, min_silence=0.35,
        silence_padding=0.08, quality=a.quality, aspect="original", fill="crop", max_height=0, speed=1.0,
        trim_start=None, trim_end=None, title=None, voiceover=a.voiceover, voice_script=None, voice_audio=a.voice_audio,
        voice_name=a.voice_name, voice_rate=a.voice_rate, voice_volume=a.voice_volume, voice_delay=a.voice_delay,
        music=a.music, music_volume=a.music_volume, original_volume=a.original_volume,
        no_original_audio=a.no_original_audio, burn_subtitles=False, subtitle_lang=None, subtitle_model="small",
    )))

    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        return args.func(args) or 0
    except ToolError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("Cancelado.", file=sys.stderr)
        return 130


if __name__ == "__main__":
    raise SystemExit(main())
