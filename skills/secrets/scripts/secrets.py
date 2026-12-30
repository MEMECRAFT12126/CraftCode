#!/usr/bin/env python3
"""Secretos de CraftCode: usa los secretos guardados por proyecto sin mostrar su valor.

Uso rapido:
  python secrets.py list
  python secrets.py has GITHUB_TOKEN
  python secrets.py run -- gh api user
  python secrets.py run --only GITHUB_TOKEN -- gh api user
  python secrets.py run --shell 'curl -s -H "Authorization: Bearer $GITHUB_TOKEN" https://api.github.com/user'

Los secretos viven en <proyecto>/.craftcode/secrets.json (ignorado por git).
"""

from __future__ import annotations

import argparse
import json
import locale
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
from pathlib import Path

SECRETS_RELATIVE = Path(".craftcode") / "secrets.json"
ENV_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
REDACTED = "[REDACTED]"


def configure_output() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(errors="replace")
        except Exception:
            pass


def find_root() -> Path | None:
    candidates: list[Path] = []
    configured = os.environ.get("CRAFTCODE_PROJECT_DIR")
    if configured:
        candidates.append(Path(configured).expanduser())
    cwd = Path.cwd()
    candidates.append(cwd)
    candidates.extend(cwd.parents)
    seen: set[Path] = set()
    for candidate in candidates:
        try:
            base = candidate.resolve()
        except OSError:
            continue
        if base in seen:
            continue
        seen.add(base)
        if (base / SECRETS_RELATIVE).is_file():
            return base
    return None


def load_secrets(root: Path) -> dict[str, str]:
    raw = (root / SECRETS_RELATIVE).read_text(encoding="utf-8")
    data = json.loads(raw)
    secrets = data.get("secrets") if isinstance(data, dict) else None
    if not isinstance(secrets, dict):
        return {}

    result: dict[str, str] = {}
    for key, value in secrets.items():
        if not isinstance(key, str) or not ENV_NAME.match(key):
            continue
        if not isinstance(value, str) or value == "":
            continue
        result[key] = value
    return result


def redact(text: str, secrets: dict[str, str]) -> str:
    if not text or not secrets:
        return text

    variants: set[str] = set()
    for value in secrets.values():
        if not value:
            continue
        variants.add(value)
        quoted = urllib.parse.quote(value, safe="")
        if quoted and quoted != value:
            variants.add(quoted)

    for value in sorted(variants, key=len, reverse=True):
        text = text.replace(value, REDACTED)
    return text


def fail(message: str, code: int = 1) -> int:
    print(f"error: {message}", file=sys.stderr)
    return code


def no_secrets_message() -> str:
    return (
        "No se encontro .craftcode/secrets.json en este proyecto ni en sus carpetas padre. "
        "Pide al usuario que guarde el secreto en Configuracion -> Secretos para este proyecto "
        "o define CRAFTCODE_PROJECT_DIR con la carpeta del proyecto."
    )


def decode_output(data: bytes) -> str:
    if not data:
        return ""
    for encoding in ("utf-8", locale.getpreferredencoding(False) or "utf-8"):
        try:
            return data.decode(encoding)
        except (LookupError, UnicodeDecodeError):
            continue
    return data.decode("utf-8", errors="replace")


def shell_command(shell: str) -> list[str] | None:
    if os.name != "nt":
        located = shutil.which("bash") or shutil.which("sh")
        return [located, "-c", shell] if located else ["sh", "-c", shell]

    bash = shutil.which("bash")
    if bash:
        return [bash, "-c", shell]
    sh = shutil.which("sh")
    if sh:
        return [sh, "-c", shell]
    comspec = os.environ.get("COMSPEC", "cmd.exe")
    return [comspec, "/d", "/s", "/c", shell]


def select_secrets(secrets: dict[str, str], only: str | None) -> tuple[dict[str, str], list[str]]:
    if not only:
        return dict(secrets), []

    wanted = [part.strip() for part in only.split(",") if part.strip()]
    chosen: dict[str, str] = {}
    missing: list[str] = []
    for name in wanted:
        if name in secrets:
            chosen[name] = secrets[name]
        else:
            missing.append(name)
    return chosen, missing


def cmd_list(root: Path, secrets: dict[str, str]) -> int:
    print(
        json.dumps(
            {"project": str(root), "secrets": sorted(secrets), "count": len(secrets)},
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


def cmd_has(root: Path, secrets: dict[str, str], name: str) -> int:
    present = name in secrets
    print(json.dumps({"name": name, "present": present}, ensure_ascii=False))
    return 0 if present else 1


def cmd_run(root: Path, secrets: dict[str, str], options: argparse.Namespace) -> int:
    chosen, missing = select_secrets(secrets, options.only)
    if missing:
        available = ", ".join(sorted(secrets)) or "(ninguno)"
        return fail(f"Secretos no encontrados: {', '.join(missing)}. Disponibles: {available}")

    if options.shell:
        command = shell_command(options.shell)
        if not command:
            return fail("No se encontro un shell (bash, sh o cmd) para --shell.")
        display = options.shell
    else:
        argv = list(options.command or [])
        if argv and argv[0] == "--":
            argv = argv[1:]
        if not argv:
            return fail("Falta el comando. Ejemplo: secrets.py run -- gh api user")
        command = argv
        display = " ".join(argv)

    env = os.environ.copy()
    env.update(chosen)
    env["CRAFTCODE_PROJECT_DIR"] = str(root)

    try:
        completed = subprocess.run(command, cwd=str(root), env=env, capture_output=True)
    except FileNotFoundError:
        return fail(f"No se encontro el comando: {display}", 127)
    except OSError as error:
        return fail(f"No se pudo ejecutar el comando: {error}")

    stdout = redact(decode_output(completed.stdout), chosen)
    stderr = redact(decode_output(completed.stderr), chosen)
    if stdout:
        sys.stdout.write(stdout)
        if not stdout.endswith("\n"):
            sys.stdout.write("\n")
    if stderr:
        sys.stderr.write(stderr)
        if not stderr.endswith("\n"):
            sys.stderr.write("\n")

    return completed.returncode if completed.returncode >= 0 else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Usa los secretos guardados por proyecto en CraftCode.")
    sub = parser.add_subparsers(dest="action")

    sub.add_parser("list", help="Muestra los nombres de los secretos (nunca los valores).")
    has = sub.add_parser("has", help="Comprueba si existe un secreto por nombre.")
    has.add_argument("name")

    run = sub.add_parser("run", help="Ejecuta un comando con los secretos como variables de entorno.")
    run.add_argument("--only", help="Solo estos secretos, separados por coma (por ejemplo GITHUB_TOKEN,OPENAI_API_KEY).")
    run.add_argument("--shell", metavar="CMD", help="Ejecuta CMD en bash (o el shell disponible) con los secretos en el entorno.")
    run.add_argument("command", nargs=argparse.REMAINDER, help="Comando y argumentos; usa -- antes del comando.")
    return parser


def main() -> int:
    configure_output()
    parser = build_parser()
    args = parser.parse_args()

    if not args.action:
        parser.print_help()
        return 2

    root = find_root()
    if root is None:
        return fail(no_secrets_message())

    try:
        secrets = load_secrets(root)
    except (OSError, ValueError) as error:
        return fail(f"No se pudo leer .craftcode/secrets.json: {error}")

    if args.action == "list":
        return cmd_list(root, secrets)
    if args.action == "has":
        return cmd_has(root, secrets, args.name)
    if args.action == "run":
        return cmd_run(root, secrets, args)
    return 2


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except KeyboardInterrupt:
        raise SystemExit(130)
