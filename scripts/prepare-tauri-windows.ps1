$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
$dist = Join-Path $root 'dist-electron/tauri-portable'
$app = Join-Path $dist 'resources/app'
New-Item -ItemType Directory -Force $app, (Join-Path $app 'desktop-tauri'), 'desktop-tauri/icons', 'desktop-tauri/frontend/electron', 'desktop-tauri/frontend/standalone/public' | Out-Null

$logo = (Resolve-Path 'public/kitvei-daat-original.png').Path
Add-Type -AssemblyName System.Drawing
$image = [System.Drawing.Image]::FromFile($logo)
$icon = [System.Drawing.Bitmap]::new(128, 128)
$graphics = [System.Drawing.Graphics]::FromImage($icon)
$memory = [IO.MemoryStream]::new()
try {
  $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $scale = [Math]::Min(128 / $image.Width, 128 / $image.Height)
  $width = [int]($image.Width * $scale)
  $height = [int]($image.Height * $scale)
  $graphics.DrawImage($image, [int]((128 - $width) / 2), [int]((128 - $height) / 2), $width, $height)
  $icon.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
  [byte[]]$png = $memory.ToArray()
  $writer = [IO.BinaryWriter]::new([IO.File]::Create((Join-Path $root 'desktop-tauri/icons/icon.ico')))
  try {
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]1)
    $writer.Write([byte]128)
    $writer.Write([byte]128)
    $writer.Write([byte]0)
    $writer.Write([byte]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]32)
    $writer.Write([uint32]$png.Length)
    $writer.Write([uint32]22)
    $writer.Write($png)
  } finally {
    $writer.Dispose()
  }
} finally {
  $graphics.Dispose()
  $icon.Dispose()
  $image.Dispose()
  $memory.Dispose()
}
Copy-Item $logo 'desktop-tauri/frontend/standalone/public/kitvei-daat-original.png'
$splash = Get-Content 'electron/startup-splash.html' -Raw -Encoding UTF8
$splash = $splash.Replace('img-src file:', "img-src 'self'")
$splash = $splash.Replace('html, body { width:', 'html, body { background: transparent; width:')
$splash = $splash.Replace('.mark:target::before', '.mark::before')
$splash | Set-Content 'desktop-tauri/frontend/electron/startup-splash.html' -Encoding utf8NoBOM

$sourceMetadata = Get-Content 'package.json' -Raw -Encoding UTF8 | ConvertFrom-Json
$tauriConfig = Get-Content 'desktop-tauri/tauri.conf.json' -Raw -Encoding UTF8 | ConvertFrom-Json
$tauriConfig.version = $sourceMetadata.version
$tauriConfig | ConvertTo-Json -Depth 16 | Set-Content 'desktop-tauri/tauri.conf.json' -Encoding utf8NoBOM
@{name = $sourceMetadata.name; version = $sourceMetadata.version; desktop = 'tauri'} |
  ConvertTo-Json | Set-Content (Join-Path $app 'package.json') -Encoding utf8NoBOM

python scripts/archive-desktop-runtime.py standalone (Join-Path $app 'standalone')
if ($LASTEXITCODE -ne 0) { throw 'Tauri runtime archive could not be built.' }
Copy-Item -Recurse 'electron' (Join-Path $app 'electron')
Copy-Item 'desktop-tauri/server.cjs', 'desktop-tauri/windows-script-fetch.cjs' (Join-Path $app 'desktop-tauri')
Copy-Item (Get-Command node.exe).Source (Join-Path $dist 'resources/node.exe')
