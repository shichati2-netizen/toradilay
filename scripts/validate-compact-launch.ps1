$ErrorActionPreference = 'Stop'
$smoke = Join-Path $env:RUNNER_TEMP 'kitvei-compact-launch'
$env:APPDATA = Join-Path $smoke 'roaming'
$env:LOCALAPPDATA = Join-Path $smoke 'local'
New-Item -ItemType Directory -Force $env:APPDATA, $env:LOCALAPPDATA | Out-Null
$exe = Join-Path $PSScriptRoot '..\dist-electron\win-unpacked\Kinyan-Daat.exe'
if (!(Test-Path (Join-Path (Split-Path $exe) 'resources/app/standalone/public/kitvei-daat-original.png'))) {
  throw 'The startup splash logo is missing from the physical package.'
}
$logs = @($env:APPDATA, [Environment]::GetFolderPath('ApplicationData')) | Select-Object -Unique |
  ForEach-Object { Join-Path $_ 'ToraDeliaKiosk\data\logs\toradelia-diagnostics.jsonl' }
$markerTimes = @()
foreach ($attempt in 1, 2) {
  foreach ($log in $logs) { if (Test-Path $log) { Remove-Item -LiteralPath $log } }
  $process = Start-Process -FilePath $exe -ArgumentList '--headless','--disable-gpu' -PassThru
  $found = $null
  try {
    $deadline = [DateTime]::UtcNow.AddMinutes(4)
    while ([DateTime]::UtcNow -lt $deadline -and !$process.HasExited) {
      $log = $logs | Where-Object { Test-Path $_ } | Select-Object -First 1
      if ($log) {
        $found = Get-Content -LiteralPath $log | ForEach-Object { try { $_ | ConvertFrom-Json } catch {} } |
          Where-Object { $_.event -eq 'server.ready' } | Select-Object -Last 1
        if ($found) { break }
      }
      Start-Sleep -Milliseconds 500
    }
    if (!$found) {
      if ($log) { Get-Content -LiteralPath $log -Tail 12 }
      throw "Packaged Windows server did not start during launch $attempt."
    }
    $root = $found.details.url
    $response = Invoke-WebRequest -UseBasicParsing "$root/" -TimeoutSec 20
    if ($response.StatusCode -ne 200) { throw 'The packaged application did not render the home page.' }
    $pdf = Invoke-WebRequest -UseBasicParsing "$root/$([Uri]::EscapeDataString('הוראות כתיבה.pdf'))" -TimeoutSec 20
    if ($pdf.Headers.'Content-Type' -notmatch 'application/pdf') { throw 'The packaged PDF asset is missing.' }
    $marker = @(Get-ChildItem (Join-Path $env:LOCALAPPDATA 'KitveiDaat\runtime') -Recurse -Force -Filter '.ready')
    if ($marker.Count -ne 1) { throw 'Exactly one verified runtime should be cached.' }
    $markerTimes += $marker[0].LastWriteTimeUtc
  } finally {
    if (!$process.HasExited) { Stop-Process -Id $process.Id -Force; $process.WaitForExit() }
  }
}
if ($markerTimes[0] -ne $markerTimes[1]) { throw 'The second launch unnecessarily re-extracted the runtime.' }
Write-Host 'The packaged Windows app served its home page and PDF and reused the runtime on its second launch.'
