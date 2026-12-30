$ErrorActionPreference = 'Stop'
$app = Join-Path $PSScriptRoot '../dist-electron/tauri-portable/Kinyan-Daat.exe'
$test = Join-Path $env:RUNNER_TEMP 'kitvei-tauri-smoke'
$env:APPDATA = Join-Path $test 'roaming'
$env:LOCALAPPDATA = Join-Path $test 'local'
New-Item -ItemType Directory -Force $test, $env:APPDATA, $env:LOCALAPPDATA | Out-Null
$env:KITVEI_TAURI_SMOKE_FILE = Join-Path $test 'window-ready'
# Occupy the default port ranges to exercise the startup fallback on Windows.
$listeners = @()
foreach ($port in (3210..3234) + (39100..39124)) {
  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $port)
  try { $listener.Start(); $listeners += $listener }
  catch [System.Net.Sockets.SocketException] { $listener.Stop() }
}
$process = Start-Process -FilePath $app -PassThru
try {
  $bridgeMarker = "$env:KITVEI_TAURI_SMOKE_FILE.bridge"
  $deadline = [DateTime]::UtcNow.AddMinutes(4)
  while ([DateTime]::UtcNow -lt $deadline -and !$process.HasExited -and (!(Test-Path $env:KITVEI_TAURI_SMOKE_FILE) -or !(Test-Path $bridgeMarker))) {
    Start-Sleep -Milliseconds 500
  }
  if (!(Test-Path $env:KITVEI_TAURI_SMOKE_FILE)) {
    throw 'The Tauri WebView2 window did not load.'
  }
  if (!(Test-Path $bridgeMarker)) { throw 'The application did not initialize the authenticated WebView2 bridge.' }
  if (!(Test-Path "${env:KITVEI_TAURI_SMOKE_FILE}.splash")) {
    throw 'The logo splash did not finish loading before the main window opened.'
  }
  $url = Get-Content -Raw -LiteralPath $env:KITVEI_TAURI_SMOKE_FILE
  if ($url -notmatch '^http://localhost:\d+$') { throw 'Unexpected local application URL.' }
  $response = Invoke-WebRequest -Uri "$url/" -TimeoutSec 15
  if ($response.StatusCode -ne 200) { throw 'Tauri did not render the application.' }
  $pdf = Invoke-WebRequest -UseBasicParsing "$url/$([Uri]::EscapeDataString('הוראות כתיבה.pdf'))" -TimeoutSec 15
  if ($pdf.Headers.'Content-Type' -notmatch 'application/pdf') { throw 'Tauri did not serve the original PDF.' }
  $unauthorized = Invoke-WebRequest -Uri "$url/_kitvei_desktop/scanners" -Method Post -SkipHttpErrorCheck -TimeoutSec 15
  if ($unauthorized.StatusCode -ne 403) { throw 'A request without the desktop token reached the scanner bridge.' }
  Write-Host 'Tauri WebView2 loaded the existing interface, served the original PDF and rejected an unauthorized scanner request.'
} finally {
  $listeners | ForEach-Object { $_.Stop() }
  if (!$process.HasExited) { Stop-Process -Id $process.Id -Force; $process.WaitForExit() }
}
