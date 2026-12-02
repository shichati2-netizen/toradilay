param(
  [Parameter(Mandatory=$true)][ValidateSet("list","scan")][string]$Action,
  [string]$DeviceId = "",
  [string]$OutputDirectory = "",
  [string]$Duplex = "false",
  [int]$Scale = 100
)
$ErrorActionPreference = "Stop"
# The Electron process reads the scanner JSON as UTF-8.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
function Get-WiaProperty($bag, [int]$id) {
  foreach ($property in $bag) { if ([int]$property.PropertyID -eq $id) { return $property } }
  return $null
}
function Set-WiaProperty($bag, [int]$id, $value) {
  $property = Get-WiaProperty $bag $id
  if ($null -ne $property) { try { $property.Value = $value; return $true } catch {} }
  return $false
}
function Write-NoPaperResult {
  @{ ok = $false; code = "no-paper"; error = "אין דפים לסריקה במזין. הכנס דפים ונסה שוב." } | ConvertTo-Json -Compress
}

function Save-ScanJpeg([string]$Source, [string]$Target, [int]$ScalePercent = 100, [int]$FrameIndex = 0) {
  $bitmap = [System.Drawing.Image]::FromFile($Source)
  try {
    if ($FrameIndex -gt 0) {
      [void]$bitmap.SelectActiveFrame([System.Drawing.Imaging.FrameDimension]::Page, $FrameIndex)
    }
    $angle = [ScanDeskew]::EstimateAngle($bitmap)
    if ($ScalePercent -eq 100 -and $angle -eq 0) {
      if ($bitmap.RawFormat.Guid -eq [System.Drawing.Imaging.ImageFormat]::Jpeg.Guid) {
        Copy-Item -LiteralPath $Source -Destination $Target
      } else {
        $bitmap.Save($Target, [System.Drawing.Imaging.ImageFormat]::Jpeg)
      }
      return
    }
    $canvas = [System.Drawing.Bitmap]::new($bitmap.Width, $bitmap.Height)
    try {
      $graphics = [System.Drawing.Graphics]::FromImage($canvas)
      try {
        $graphics.Clear([System.Drawing.Color]::White)
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $factor = $ScalePercent / 100.0
        if ($angle -ne 0) {
          $radians = [Math]::Abs($angle) * [Math]::PI / 180
          $rotatedWidth = $bitmap.Width * [Math]::Cos($radians) + $bitmap.Height * [Math]::Sin($radians)
          $rotatedHeight = $bitmap.Height * [Math]::Cos($radians) + $bitmap.Width * [Math]::Sin($radians)
          $factor *= [Math]::Min($bitmap.Width / $rotatedWidth, $bitmap.Height / $rotatedHeight)
        }
        $width = [single]($bitmap.Width * $factor)
        $height = [single]($bitmap.Height * $factor)
        $graphics.TranslateTransform($bitmap.Width / 2.0, $bitmap.Height / 2.0)
        $graphics.RotateTransform(-$angle)
        $graphics.DrawImage($bitmap, [System.Drawing.RectangleF]::new(-$width / 2, -$height / 2, $width, $height))
      } finally { $graphics.Dispose() }
      $canvas.Save($Target, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    } finally { $canvas.Dispose() }
  } finally {
    $bitmap.Dispose()
  }
}
function Import-NativeDuplexScan([string]$LibraryDirectory, [string]$WorkingDirectory) {
  $bundledLibrary = Join-Path $LibraryDirectory "NAPS2.Wia.dll"
  if (-not (Test-Path -LiteralPath $bundledLibrary -PathType Leaf)) { throw "רכיב הסריקה הדו־צדדית חסר בהתקנה." }
  $bytes = [IO.File]::ReadAllBytes($bundledLibrary)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $digest = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace("-", "")
  } finally { $sha.Dispose() }
  if ($digest -ne "20af77830237a2d7e8945b3c541c2fc7207e98e657f0d9e975b91127dda7a690") {
    throw "רכיב הסריקה הדו־צדדית לא עבר אימות. יש להוריד מחדש את הגרסה הרשמית."
  }

  # Stage only the verified assembly bytes. A downloaded ZIP can mark the
  # original DLL as a remote file, which .NET Framework refuses to load.
  $localLibrary = Join-Path $WorkingDirectory "NAPS2.Wia.dll"
  $stream = [IO.File]::Open($localLibrary, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
  try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
  Add-Type -Path $localLibrary
  Add-Type -Path (Join-Path $LibraryDirectory "NativeDuplexScan.cs") -ReferencedAssemblies $localLibrary
}
function Find-WiaFeeder($items) {
  $feederCategory = "{FE131934-F84C-42AD-8DA4-6129CDDD7288}"
  foreach ($candidate in $items) {
    try {
      $category = Get-WiaProperty $candidate.Properties 4125
      if ($null -ne $category -and [string]$category.Value -eq $feederCategory) {
        return $candidate
      }
    } catch {
      # Legacy automation drivers may not marshal the WIA 2 item category.
    }
  }
  return $null
}
try {
  $manager = New-Object -ComObject WIA.DeviceManager
  if ($Action -eq "list") {
    $devices = @()
    foreach ($info in $manager.DeviceInfos) {
      if ([int]$info.Type -eq 1) {
        $name = ""
        foreach ($property in $info.Properties) { if ([int]$property.PropertyID -eq 7) { $name = [string]$property.Value } }
        $devices += @{ id = [string]$info.DeviceID; name = $name }
      }
    }
    @{ ok = $true; devices = $devices } | ConvertTo-Json -Depth 5 -Compress
    exit 0
  }
  if ($Scale -lt 50 -or $Scale -gt 200) { throw "אחוז ההגדלה אינו תקין." }
  if (-not (Test-Path -LiteralPath $OutputDirectory)) { New-Item -ItemType Directory -Path $OutputDirectory -Force | Out-Null }
  Add-Type -AssemblyName System.Drawing
  Add-Type -Path (Join-Path $PSScriptRoot "ScanDeskew.cs") -ReferencedAssemblies System.Drawing.dll
  $duplexRequested = ($Duplex -eq "true")
  $files = @()
  $maxPages = 200
  if ($duplexRequested) {
    Import-NativeDuplexScan $PSScriptRoot $OutputDirectory
    try {
      $paths = @([NativeDuplexScan]::Capture($DeviceId, $OutputDirectory, $maxPages))
    } catch {
      $cause = $_.Exception
      while ($cause.InnerException) { $cause = $cause.InnerException }
      if ($cause -is [NAPS2.Wia.WiaException] -and $cause.ErrorCode -eq [NAPS2.Wia.WiaErrorCodes]::PAPER_EMPTY) {
        Write-NoPaperResult
        exit 0
      }
      throw ("סריקה דו־צדדית דרך WIA 2.0 נכשלה: " + $cause.Message)
    }
    foreach ($rawPath in $paths) {
      $capture = [System.Drawing.Image]::FromFile($rawPath)
      try {
        $pageDimension = [System.Drawing.Imaging.FrameDimension]::Page
        $frameCount = if ($capture.FrameDimensionsList -contains $pageDimension.Guid) { $capture.GetFrameCount($pageDimension) } else { 1 }
      } finally { $capture.Dispose() }
      if ($files.Count + $frameCount -gt $maxPages) { throw "הסריקה כוללת יותר מ־200 עמודים." }
      for ($frame = 0; $frame -lt $frameCount; $frame++) {
        $name = "scan-{0:D3}.jpg" -f ($files.Count + 1)
        Save-ScanJpeg $rawPath (Join-Path $OutputDirectory $name) $Scale $frame
        $files += @{ name = $name }
      }
      Remove-Item -LiteralPath $rawPath
    }
  } else {
    $info = $null
    foreach ($candidate in $manager.DeviceInfos) {
      if ([string]$candidate.DeviceID -eq $DeviceId) { $info = $candidate; break }
    }
    if ($null -eq $info) { throw "הסורק שנבחר אינו מחובר או אינו זמין." }
    $device = $info.Connect()
    if ($device.Items.Count -lt 1) { throw "הסורק לא הציג מקור סריקה זמין." }
    $feeder = Find-WiaFeeder $device.Items
    $item = $device.Items.Item(1)
    if ($null -ne $feeder) { $item = $feeder }
    $props = $item.Properties
    $handling = Get-WiaProperty $props 3088
    $itemHandling = $null -ne $handling
    if (-not $itemHandling) { $handling = Get-WiaProperty $device.Properties 3088 }
    $feederEnabled = $null -ne $feeder
    if ($null -ne $handling) {
      try {
        $handling.Value = if ($itemHandling) { 32 } else { 1 } # FRONT_ONLY or legacy FEEDER.
        $feederEnabled = $true
      } catch {
        if (([int]$handling.Value -band 4) -ne 0) { throw "הדרייבר לא עבר למצב סריקה חד-צדדית." }
      }
    }
    [void](Set-WiaProperty $props 6147 300)
    [void](Set-WiaProperty $props 6148 300)
    $format = "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}"
    while ($files.Count -lt $maxPages) {
      $page = $files.Count + 1
      try {
        $image = $item.Transfer($format)
      } catch {
        $cause = $_.Exception
        while ($cause.InnerException) { $cause = $cause.InnerException }
        if ($cause.HResult -eq [int]0x80210003) {
          if ($files.Count -gt 0) { break }
          Write-NoPaperResult
          exit 0
        }
        throw ("הסריקה נעצרה בעמוד {0} (WIA 0x{1:X8}): {2}" -f $page, $cause.HResult, $cause.Message)
      }
      $rawPath = Join-Path $OutputDirectory ("raw-{0:D3}.img" -f $page)
      try {
        [void]$image.SaveFile($rawPath)
        $name = "scan-{0:D3}.jpg" -f $page
        Save-ScanJpeg $rawPath (Join-Path $OutputDirectory $name) $Scale
        $files += @{ name = $name }
      } finally {
        Remove-Item -LiteralPath $rawPath -ErrorAction SilentlyContinue
      }
      if (-not $feederEnabled) { break }
    }
  }
  if ($files.Count -eq 0) {
    Write-NoPaperResult
    exit 0
  }
  if ($duplexRequested -and $files.Count % 2 -ne 0) {
    throw ("מנהל ההתקן החזיר {0} צדדים בלבד בסריקה דו-צדדית. ודא שבמנהל ההתקן לא מופעל דילוג על דפים ריקים." -f $files.Count)
  }
  @{ ok = $true; files = $files; duplex = $duplexRequested; scaleApplied = ($Scale -ne 100); scale = $Scale } | ConvertTo-Json -Depth 5 -Compress
} catch {
  @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Depth 4 -Compress
  exit 0
}
