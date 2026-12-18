param(
  [string]$CliPath,
  [switch]$Uninstall
)

$ErrorActionPreference = "Stop"
$taskName = "CraftCode Gateway Watchdog"

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Output "Removed the CraftCode gateway watchdog task."
  exit 0
}

$watchdog = Join-Path $PSScriptRoot "CraftCode-GatewayWatchdog.ps1"
if (-not (Test-Path -LiteralPath $watchdog -PathType Leaf)) {
  throw "Watchdog script not found: $watchdog"
}

if (-not $CliPath) {
  $fromPath = Get-Command opencode -ErrorAction SilentlyContinue
  if ($fromPath -and (Test-Path -LiteralPath $fromPath.Source -PathType Leaf)) {
    $CliPath = $fromPath.Source
  } else {
    $candidate = Join-Path $env:LOCALAPPDATA "Programs\CraftCode\resources\opencode-cli.exe"
    if (Test-Path -LiteralPath $candidate -PathType Leaf) {
      $CliPath = $candidate
    } else {
      throw "Could not find opencode-cli.exe. Rerun with -CliPath <path-to-opencode-cli.exe>."
    }
  }
}

if (-not (Test-Path -LiteralPath $CliPath -PathType Leaf)) {
  throw "CLI executable not found: $CliPath"
}

$CliPath = (Resolve-Path -LiteralPath $CliPath).Path
$powerShell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
$arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$watchdog`" -CliPath `"$CliPath`""
$action = New-ScheduledTaskAction -Execute $powerShell -Argument $arguments
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description "Keeps the CraftCode background gateway available for the signed-in user's mobile sessions." -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Output "Installed and started the watchdog for the current Windows user."
Write-Output "It runs at logon, checks the local API and remote pairing address, and retries failed recovery up to 3 times per check."
Write-Output "It uses existing CraftCode provider credentials; it does not enable remote access."
Write-Output "Logs: $env:LOCALAPPDATA\CraftCode\logs\gateway-watchdog.log"
Write-Output "Remove with: .\Install-CraftCodeWatchdog.ps1 -Uninstall"
