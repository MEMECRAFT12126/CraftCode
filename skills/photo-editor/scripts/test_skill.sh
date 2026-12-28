#!/usr/bin/env bash
# -----------------------------------------------------------------------------
# Prueba de extremo a extremo de la Skill photo-editor
# -----------------------------------------------------------------------------
# Genera una imagen de prueba, construye y sirve el editor, aplica
# crop + rotate + sepia vía POST /apply y verifica el archivo de salida.
# El trabajo pesado lo hace scripts/test_skill.py (stdlib + Pillow), por lo que
# este envoltorio funciona en Linux, macOS, WSL y Git Bash (Windows).
#
# Uso:
#   ./test_skill.sh [--keep] [--workdir DIR]
#
#   --keep       Conserva el directorio de trabajo tras la prueba.
#   --workdir DIR  Usa DIR como directorio de trabajo (por defecto uno temporal).
#
# Requisitos: Python 3.9+ y Pillow (python -m pip install Pillow).
# -----------------------------------------------------------------------------
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="$(cd -- "$SCRIPT_DIR/.." && pwd)"

if command -v python3 >/dev/null 2>&1; then
  PYTHON="python3"
elif command -v python >/dev/null 2>&1; then
  PYTHON="python"
else
  echo "Error: no se encontró 'python3' ni 'python' en el PATH." >&2
  echo "Instala Python 3.9+ y Pillow, o añádelos al PATH." >&2
  exit 1
fi

exec "$PYTHON" "$SKILL_DIR/scripts/test_skill.py" "$@"
