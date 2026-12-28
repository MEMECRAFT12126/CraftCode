# -----------------------------------------------------------------------------
# Prueba de extremo a extremo de la Skill photo-editor (Windows / PowerShell)
# -----------------------------------------------------------------------------
# Equivalente a test_skill.sh: genera una imagen de prueba, construye y sirve
# el editor, aplica crop + rotate + sepia vía POST /apply y verifica la salida.
# El trabajo pesado lo hace scripts/test_skill.py (stdlib + Pillow).
#
# Uso:
#   powershell -ExecutionPolicy Bypass -File .\scripts\test_skill.ps1 [-Keep] [-Workdir DIR]
#
# Requisitos: Python 3.9+ y Pillow (python -m pip install Pillow).
# -----------------------------------------------------------------------------
[CmdletBinding()]
param(
  [switch]$Keep,
  [string]$Workdir
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$SkillDir = (Resolve-Path (Join-Path $ScriptDir "..")).Path

$python = $null
foreach ($cmd in @("python", "py", "python3")) {
  if (Get-Command $cmd -ErrorAction SilentlyContinue) { $python = $cmd; break }
}
if (-not $python) {
  Write-Error "No se encontró 'python' ni 'py' ni 'python3' en el PATH. Instala Python 3.9+ y Pillow."
  exit 1
}

$argv = @("scripts/test_skill.py")
if ($Workdir) { $argv += @("--workdir", $Workdir) }
if ($Keep)     { $argv += "--keep" }

Push-Location $SkillDir
try {
  & $python @argv
  exit $LASTEXITCODE
} finally {
  Pop-Location
}
