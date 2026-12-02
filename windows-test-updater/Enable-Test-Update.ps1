param([string]$InstallDirectory)
$ErrorActionPreference = 'Stop'

if (-not $InstallDirectory) {
  Add-Type -AssemblyName System.Windows.Forms
  $dialog = New-Object System.Windows.Forms.FolderBrowserDialog
  $dialog.Description = 'בחר את התיקייה שמכילה את Kinyan-Daat.exe בגרסה 1.0.563-1'
  $dialog.ShowNewFolderButton = $false
  try {
    if ($dialog.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) { exit 0 }
    $InstallDirectory = $dialog.SelectedPath
  } finally {
    $dialog.Dispose()
  }
}

$root = [IO.Path]::GetFullPath($InstallDirectory)
$exe = Join-Path $root 'Kinyan-Daat.exe'
$package = Join-Path $root 'resources/app/package.json'
if (-not [IO.File]::Exists($exe) -or -not [IO.File]::Exists($package)) {
  throw 'לא נמצאה תיקיית ההתקנה. בחר את התיקייה שבה נמצא Kinyan-Daat.exe.'
}
if ((Get-Content -LiteralPath $package -Raw -Encoding UTF8 | ConvertFrom-Json).version -ne '1.0.563-1') {
  throw 'קובץ זה מיועד לגרסה 1.0.563-1 בלבד.'
}
if (Get-Process -Name 'Kinyan-Daat' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe }) {
  throw 'סגור את התוכנה והפעל שוב את הקובץ.'
}

$electron = Join-Path $root 'resources/app/electron'
$staging = Join-Path $electron ('.test-update-seed-' + [Guid]::NewGuid().ToString('N'))
$files = @('portable-update.cjs', 'portable-update.ps1')
$applied = New-Object 'System.Collections.Generic.List[string]'
[void][IO.Directory]::CreateDirectory($staging)
$restored = $true
try {
  foreach ($file in $files) {
    [IO.File]::Copy((Join-Path $PSScriptRoot $file), (Join-Path $staging $file))
  }
  foreach ($file in $files) {
    [IO.File]::Replace((Join-Path $staging $file), (Join-Path $electron $file), (Join-Path $staging "$file.bak"))
    $applied.Add($file)
  }
} catch {
  foreach ($file in $applied) {
    try {
      [IO.File]::Replace((Join-Path $staging "$file.bak"), (Join-Path $electron $file), (Join-Path $staging "$file.failed"))
    } catch {
      $restored = $false
      Write-Warning "גיבוי רכיב העדכון נשמר בתיקייה $staging"
    }
  }
  throw
} finally {
  if ($restored) { Remove-Item -LiteralPath $staging -Recurse -Force }
}
Write-Host 'רכיב העדכון מוכן. פתח את התוכנה ולחץ על עדכון במסך ההגדרות.'
