param(
  [string]$CliPath,
  [ValidateRange(5, 3600)]
  [int]$IntervalSeconds = 30
)

$ErrorActionPreference = "Stop"

function Test-ListeningUrl([string]$Value) {
  $uri = $null
  if (-not [Uri]::TryCreate($Value, [UriKind]::Absolute, [ref]$uri)) {
    return $false
  }

  return $uri.Scheme -in @("http", "https") -and $uri.Port -gt 0
}

function Test-RemoteUrl([string]$Value) {
  if (-not (Test-ListeningUrl $Value)) {
    return $false
  }

  $hostname = ([Uri]$Value).Host.Trim("[", "]")
  $address = $null
  $isIpAddress = [System.Net.IPAddress]::TryParse($hostname, [ref]$address)

  return $hostname -ne "localhost" -and -not $hostname.EndsWith(".local") -and -not $isIpAddress
}

function Invoke-Cli([string[]]$Arguments) {
  $output = & $script:CliPath @Arguments 2>$null
  $exitCode = $LASTEXITCODE
  return [pscustomobject]@{ stdout = ($output -join "`n"); exitCode = $exitCode }
}

function Test-Gateway {
  $status = Invoke-Cli @("service", "status")
  if ($status.exitCode -ne 0 -or $status.stdout.Trim() -eq "stopped") {
    return [pscustomobject]@{ ready = $false }
  }

  $remote = Invoke-Cli @("service", "get", "remote")
  $infoResult = Invoke-Cli @("api", "get", "/api/info")
  if ($remote.exitCode -ne 0 -or $infoResult.exitCode -ne 0) {
    return [pscustomobject]@{ ready = $false }
  }

  try {
    $info = $infoResult.stdout | ConvertFrom-Json -ErrorAction Stop
  } catch {
    return [pscustomobject]@{ ready = $false }
  }

  $urls = @($info.urls | Where-Object { Test-ListeningUrl $_ })
  if ($urls.Count -eq 0) {
    return [pscustomobject]@{ ready = $false }
  }

  if ($remote.stdout.Trim() -eq "true" -and -not ($urls | Where-Object { Test-RemoteUrl $_ })) {
    return [pscustomobject]@{ ready = $false }
  }

  return [pscustomobject]@{ ready = $true }
}

function Resolve-CliPath([string]$Value) {
  if ($Value) {
    if (Test-Path -LiteralPath $Value -PathType Leaf) {
      return (Resolve-Path -LiteralPath $Value).Path
    }

    throw "CLI executable not found: $Value"
  }

  $fromPath = Get-Command opencode -ErrorAction SilentlyContinue
  if ($fromPath -and (Test-Path -LiteralPath $fromPath.Source -PathType Leaf)) {
    return $fromPath.Source
  }

  $candidates = @(
    (Join-Path $env:LOCALAPPDATA "Programs\CraftCode\resources\opencode-cli.exe"),
    (Join-Path $PSScriptRoot "..\..\packages\desktop\dist\craftcode-account\win-unpacked\resources\opencode-cli.exe"),
    (Join-Path $PSScriptRoot "..\..\packages\desktop\dist\win-unpacked\resources\opencode-cli.exe")
  )
  $found = $candidates | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
  if ($found) {
    return (Resolve-Path -LiteralPath $found).Path
  }

  throw "Could not find opencode-cli.exe. Pass its path with -CliPath."
}

function Write-Log([string]$Message) {
  $timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"
  Add-Content -LiteralPath $script:LogPath -Value "$timestamp $Message" -Encoding UTF8
}

$script:CliPath = Resolve-CliPath $CliPath
$script:LogPath = Join-Path $env:LOCALAPPDATA "CraftCode\logs\gateway-watchdog.log"
$null = New-Item -ItemType Directory -Path (Split-Path $script:LogPath) -Force
$lastHealthy = $null

Write-Log "watchdog started"

while ($true) {
  $health = Test-Gateway

  if ($health.ready) {
    if ($lastHealthy -ne $true) {
      Write-Log "gateway is listening and pairing endpoint is reachable"
    }

    $lastHealthy = $true
    Start-Sleep -Seconds $IntervalSeconds
    continue
  }

  if ($lastHealthy -ne $false) {
    Write-Log "gateway is not healthy; starting recovery"
  }
  $lastHealthy = $false

  foreach ($attempt in 1..3) {
    Write-Log "gateway recovery attempt $attempt of 3"
    $started = Invoke-Cli @("service", "start")

    if ($started.exitCode -eq 0 -and (Test-Gateway).ready) {
      Write-Log "gateway recovered and pairing endpoint is reachable"
      $lastHealthy = $true
      break
    }

    Write-Log "gateway recovery attempt $attempt failed"
    if ($attempt -lt 3) {
      Start-Sleep -Seconds 2
    }
  }

  if (-not $lastHealthy) {
    Write-Log "gateway recovery failed; will retry on the next watchdog check"
  }
  Start-Sleep -Seconds $IntervalSeconds
}
