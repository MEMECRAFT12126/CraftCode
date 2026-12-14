@echo off
setlocal EnableDelayedExpansion
chcp 65001 >nul

echo ============================================================
echo   REPARAR CRAFTCODE - modelos no aparecen
echo ============================================================
echo.
echo Este script arregla 3 cosas:
echo   1. El proveedor "craftcode" usa un paquete npm que no existe
echo      (@ai-sdk/openai-compatible) -> lo cambia al correcto
echo   2. Escribe tu clave en la config de CraftCode
echo   3. Te dice exactamente que hacer despues
echo.

set "CFG=%USERPROFILE%\.config\opencode\opencode.json"
set "CFGC=%USERPROFILE%\.config\opencode\opencode.jsonc"

REM ------------------------------------------------------------
REM 1. Elegir que fichero de config existe
REM ------------------------------------------------------------
set "TARGET="
if exist "%CFG%" set "TARGET=%CFG%"
if exist "%CFGC%" set "TARGET=%CFGC%"

if "%TARGET%"=="" (
  echo [1/3] No existe config de CraftCode. Creando una nueva...
  if not exist "%USERPROFILE%\.config\opencode" mkdir "%USERPROFILE%\.config\opencode"
  set "TARGET=%CFG%"
) else (
  echo [1/3] Config encontrada: %TARGET%
)

REM ------------------------------------------------------------
REM 2. Corregir el paquete npm del proveedor craftcode
REM ------------------------------------------------------------
echo [2/3] Corrigiendo el paquete npm del proveedor craftcode...

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$p = '%TARGET%'; if (Test-Path $p) { $c = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8) } else { $c = '{}' }; $c = $c -replace '@ai-sdk/openai-compatible', '@opencode/ai/providers/openai-compatible'; [System.IO.File]::WriteAllText($p, $c, (New-Object System.Text.UTF8Encoding($false))); Write-Output ('    paquete corregido: ' + (([regex]::Matches($c, '@opencode/ai/providers/openai-compatible')).Count) + ' proveedor(es)')"

REM ------------------------------------------------------------
REM 3. Poner la clave del servidor en la config
REM ------------------------------------------------------------
echo [3/3] Escribiendo tu clave en la config...

if not defined CRAFTCODE_KEY (
  REM Intentar leer la clave que dejo el .bat en el .env del servidor
  for /f "tokens=2 delims==" %%K in ('findstr /B /C:"CRAFTCODE_API_KEY=" "%~dp0Config\.env" 2^>nul') do set "CRAFTCODE_KEY=%%K"
)

if not defined CRAFTCODE_KEY (
  echo.
  echo    No encontre la clave automaticamente.
  set /p CRAFTCODE_KEY="    Pegala aqui (la que te dio el .bat o Discord): "
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$p = '%TARGET%'; $key = '%CRAFTCODE_KEY%'; $c = [System.IO.File]::ReadAllText($p, [System.Text.Encoding]::UTF8); $j = $c | ConvertFrom-Json; if (-not $j.provider) { $j | Add-Member -NotePropertyName provider -NotePropertyValue @{} }; if (-not $j.provider.craftcode) { $j.provider | Add-Member -NotePropertyName craftcode -NotePropertyValue @{} }; $j.provider.craftcode.npm = '@opencode/ai/providers/openai-compatible'; $j.provider.craftcode.name = 'CraftCode'; $j.provider.craftcode.options = @{ baseURL = 'http://127.0.0.1:8080/v1'; apiKey = $key }; if (-not $j.provider.craftcode.models) { $j.provider.craftcode | Add-Member -NotePropertyName models -NotePropertyValue @{} }; $j.provider.craftcode.models.'meme-flash-v1' = @{ name = 'Meme Flash V1.0' }; $j.provider.craftcode.models.'noryx-small' = @{ name = 'Noryx Small' }; $j.provider.craftcode.models.'pollo-frito' = @{ name = 'Pollo Frito' }; $j.provider.craftcode.models.'wifi-openrouter' = @{ name = 'WiFi OpenRouter' }; $j.provider.craftcode.models.'wifi-groq' = @{ name = 'WiFi Groq' }; $j.provider.craftcode.models.'wifi-nvidia' = @{ name = 'WiFi NVIDIA' }; $out = $j | ConvertTo-Json -Depth 10; [System.IO.File]::WriteAllText($p, $out, (New-Object System.Text.UTF8Encoding($false))); Write-Output '    clave y modelos escritos en la config'"

echo.
echo ============================================================
echo   LISTO. AHORA:
echo ============================================================
echo   1. CIERRA CraftCode completamente.
echo   2. Abre CraftCode de nuevo.
echo   3. En el selector de modelos busca:
echo        "Meme Flash"  /  "Noryx"  /  "Pollo Frito"
echo.
echo   Si el servidor no esta corriendo, ejecuta antes:
echo      CraftCode.bat
echo ============================================================
pause