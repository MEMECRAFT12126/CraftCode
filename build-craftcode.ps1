param(
  [string]$Version = "2.5.1",
  [switch]$Publish
)

$ErrorActionPreference = "Stop"
$repo = $PSScriptRoot
Set-Location $repo

$env:OPENCODE_CHANNEL = "craftcode-rebrand"
$env:OPENCODE_VERSION = $Version
$env:CRAFTCODE_APP_VERSION = $Version

Write-Output "=== 1/4 building the CLI ($Version, windows-x64-baseline) ==="
$env:OPENCODE_TARGET = "windows-x64-baseline"
& bun run --cwd packages/cli build -- --skip-install
if ($LASTEXITCODE -ne 0) { throw "CLI build failed with exit code $LASTEXITCODE" }

Write-Output "=== 2/4 building the desktop app ==="
$env:OPENCODE_TARGET = "windows-x64"
& bun run --cwd packages/desktop build
if ($LASTEXITCODE -ne 0) { throw "Desktop build failed with exit code $LASTEXITCODE" }

Write-Output "=== 3/4 packaging the unpacked app and NSIS installer ==="
& bun run --cwd packages/desktop pack
if ($LASTEXITCODE -ne 0) { throw "Desktop packaging failed with exit code $LASTEXITCODE" }

Set-Location (Join-Path $repo "packages\desktop")
& bunx electron-builder --win --x64 --publish never --config electron-builder.config.ts --prepackaged dist/win-unpacked '--config.directories.output=dist/craftcode-account-installer'
if ($LASTEXITCODE -ne 0) { throw "NSIS installer build failed with exit code $LASTEXITCODE" }

$unpacked = Join-Path (Get-Location) "dist\win-unpacked"
$release = Join-Path (Get-Location) "dist\craftcode-account-installer"
$portable = Join-Path $release "craftcode-desktop-win-x64-portable.zip"
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory($unpacked, $portable, [System.IO.Compression.CompressionLevel]::Optimal, $false)

Write-Output "=== 4/4 artifacts ready ==="
Get-ChildItem -LiteralPath $release | Select-Object Name, @{Name = "MiB"; Expression = { [math]::Round($_.Length / 1MB, 1) } } | Format-Table -AutoSize
Get-Content (Join-Path $release "latest.yml") -TotalCount 8

if (-not $Publish) {
  Write-Output "Artifacts are local only. Rerun with -Publish after setting a fresh CRAFTCODE_GITHUB_TOKEN to publish them."
  exit 0
}

if (-not $env:CRAFTCODE_GITHUB_TOKEN) {
  throw "Set a fresh CRAFTCODE_GITHUB_TOKEN after rotating the previously exposed GitHub credential."
}

$env:CRAFTCODE_UPDATE_BUILD_DIR = "dist/craftcode-account-installer"
& bun run release:update
if ($LASTEXITCODE -ne 0) { throw "Publishing the update release failed with exit code $LASTEXITCODE" }
