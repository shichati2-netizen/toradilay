param(
  [Parameter(Mandatory=$true)][string]$Baseline,
  [Parameter(Mandatory=$true)][string]$Update,
  [Parameter(Mandatory=$true)][string]$Version
)
$ErrorActionPreference = 'Stop'
$fixture = Join-Path $env:RUNNER_TEMP ("kitvei-update-" + [Guid]::NewGuid().ToString('N'))
$root = Join-Path $fixture 'app'
$stage = Join-Path $root '.kinyan-daat-update-smoke'
$env:APPDATA = Join-Path $fixture 'roaming'
$env:LOCALAPPDATA = Join-Path $fixture 'local'
$env:KITVEI_TAURI_SMOKE_FILE = Join-Path $fixture 'window-ready'
New-Item -ItemType Directory -Force $root, $env:APPDATA, $env:LOCALAPPDATA | Out-Null
Expand-Archive -LiteralPath $Baseline -DestinationPath $root
New-Item -ItemType Directory $stage | Out-Null
Copy-Item -LiteralPath $Update -Destination (Join-Path $stage 'package.zip')
$script = Join-Path $stage 'portable-update.ps1'
Copy-Item -LiteralPath (Join-Path $root 'resources/app/electron/portable-update.ps1') -Destination $script
[IO.File]::WriteAllText((Join-Path $stage 'approved'), $Version)
$log = Join-Path $fixture 'update.log'
$launcher = (Resolve-Path (Join-Path $root 'Kinyan-Daat.exe')).Path

try {
  $previousProcess = Start-Process -FilePath $env:ComSpec -ArgumentList '/c', 'exit' -PassThru -WindowStyle Hidden
  $previousProcess.WaitForExit()
  $windowsPowerShell = Join-Path $env:SystemRoot 'System32/WindowsPowerShell/v1.0/powershell.exe'
  & $windowsPowerShell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $script -Action install -Stage $stage -InstallDirectory $root -Version $Version -OldPid $previousProcess.Id -LogPath $log
  if ($LASTEXITCODE -ne 0) {
    if (Test-Path -LiteralPath $log) { Get-Content -LiteralPath $log }
    throw 'The Tauri update did not complete and confirm startup.'
  }
  $installed = Get-Content -LiteralPath (Join-Path $root 'resources/app/package.json') -Raw | ConvertFrom-Json
  if ($installed.version -ne $Version -or !(Test-Path -LiteralPath "${env:KITVEI_TAURI_SMOKE_FILE}.bridge")) {
    throw 'The Tauri update did not start the target version with its desktop bridge.'
  }
  Write-Host "The published Tauri baseline updated in place to $Version and confirmed startup."
} finally {
  Get-Process -Name 'Kinyan-Daat' -ErrorAction SilentlyContinue | Where-Object Path -eq $launcher | Stop-Process -Force
}
