# Full CraftCode desktop build: CLI -> app -> update installer.
# OPENCODE_CHANNEL=craftcode-rebrand makes app and CLI agree on the service registration
# file, so the app finds its own service however it is launched.

$ErrorActionPreference = "Continue"
$repo = "C:\Users\bddjf\Desktop\CraftCode"
Set-Location $repo

$env:OPENCODE_CHANNEL = "craftcode-rebrand"

Write-Output "=== 1/3 building the CLI (windows-x64-baseline) ==="
$env:OPENCODE_TARGET = "windows-x64-baseline"
& bun run --cwd packages/cli build -- --skip-install 2>&1
if ($LASTEXITCODE -ne 0) { Write-Output "CLI BUILD FAILED"; exit 1 }

Write-Output "=== 2/3 building the desktop app ==="
$env:OPENCODE_TARGET = "windows-x64"
& bun run --cwd packages/desktop build 2>&1
if ($LASTEXITCODE -ne 0) { Write-Output "DESKTOP BUILD FAILED"; exit 1 }

Write-Output "=== 3/3 packaging the update installer ==="
Set-Location (Join-Path $repo "packages\desktop")
& bunx electron-builder --win --x64 --publish never --config electron-builder.config.ts `
    --prepackaged dist/craftcode-account/win-unpacked `
    -c.directories.output=dist/craftcode-account-installer 2>&1
if ($LASTEXITCODE -ne 0) { Write-Output "INSTALLER FAILED"; exit 1 }

Write-Output "=== BUILD COMPLETE ==="
Get-ChildItem dist/craftcode-account-installer | Select-Object Name, @{N='MB';E={[math]::Round($_.Length/1MB,1)}} | Format-Table -AutoSize
Get-Content dist/craftcode-account-installer/latest.yml -ErrorAction SilentlyContinue