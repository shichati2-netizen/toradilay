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
  $info = $null
  foreach ($candidate in $manager.DeviceInfos) { if ([string]$candidate.DeviceID -eq $DeviceId) { $info = $candidate; break } }
  if ($null -eq $info) { throw "הסורק שנבחר אינו מחובר או אינו זמין." }
  $device = $info.Connect()
  if ($device.Items.Count -lt 1) { throw "הסורק לא הציג מקור סריקה זמין." }
  Add-Type -AssemblyName System.Drawing
  Add-Type -Path (Join-Path $PSScriptRoot "ScanDeskew.cs") -ReferencedAssemblies System.Drawing.dll
  $duplexRequested = ($Duplex -eq "true")
  $feeder = Find-WiaFeeder $device.Items
  $item = $device.Items.Item(1)
  if ($null -ne $feeder) { $item = $feeder }
  $props = $item.Properties
  $handling = Get-WiaProperty $props 3088
  $itemHandling = $null -ne $handling
  if (-not $itemHandling) { $handling = Get-WiaProperty $device.Properties 3088 }
  $feederEnabled = $null -ne $feeder
  if ($null -ne $handling) {
    # WIA 2 feeder item: FRONT_ONLY or DUPLEX. Legacy device: FEEDER, optionally with DUPLEX.
    $desired = if ($itemHandling) { 32 } else { 1 }
    if ($duplexRequested) { $desired = if ($itemHandling) { 4 } else { 5 } }
    try {
      $handling.Value = $desired
      if ($duplexRequested -and (([int]$handling.Value -band 4) -eq 0)) { throw "הדרייבר לא אישר סריקה דו-צדדית." }
      $feederEnabled = $true
    } catch {
      if ($duplexRequested) { throw ("לא ניתן להפעיל סריקה דו-צדדית דרך WIA: " + $_.Exception.Message) }
      if (([int]$handling.Value -band 4) -ne 0) { throw "הדרייבר לא עבר למצב סריקה חד-צדדית." }
    }
  } elseif ($duplexRequested) {
    throw "הסורק אינו מדווח על תמיכה בהגדרת דו-צדדי דרך WIA."
  }

  $bmp = "{B96B3CAB-0728-11D3-9D7B-0000F81EF32E}"
  $tiff = "{B96B3CB1-0728-11D3-9D7B-0000F81EF32E}"
  $format = "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}"
  if ($duplexRequested) {
    # Preserve the driver's default scan geometry. Request both sides of each sheet.
    $pageProps = if ($itemHandling) { $props } else { $device.Properties }
    if (-not (Set-WiaProperty $pageProps 3096 2)) {
      [void](Set-WiaProperty $pageProps 3096 0)
    }
    $format = $bmp
    try {
      if (@($item.Formats) -contains $tiff) { $format = $tiff }
    } catch {}
  } else {
    [void](Set-WiaProperty $props 6147 300)
    [void](Set-WiaProperty $props 6148 300)
  }
  $files = @()
  $maxPages = 200
  while ($files.Count -lt $maxPages) {
    $page = $files.Count + 1
    try {
      try {
        $image = $item.Transfer($format)
      } catch {
        $cause = $_.Exception
        while ($cause.InnerException) { $cause = $cause.InnerException }
        # E_INVALIDARG can occur when a driver advertises TIFF but rejects the format.
        if ($duplexRequested -and $page -eq 1 -and $format -eq $tiff -and $cause.HResult -eq [int]0x80070057) {
          $format = $bmp
          $image = $item.Transfer($format)
        } else {
          throw
        }
      }
    } catch {
      $cause = $_.Exception
      while ($cause.InnerException) { $cause = $cause.InnerException }
      if ($feederEnabled -and $files.Count -gt 0 -and $cause.HResult -eq [int]0x80210003) { break }
      throw ("הסריקה נעצרה בעמוד {0} (WIA 0x{1:X8}): {2}" -f $page, $cause.HResult, $cause.Message)
    }

    $rawPath = Join-Path $OutputDirectory ("raw-{0:D3}.img" -f $page)
    try {
      [void]$image.SaveFile($rawPath)
    } catch {
      throw ("לא ניתן לשמור את עמוד הסריקה {0}: {1}" -f $page, $_.Exception.Message)
    }
    try {
      $frameCount = 1
      if ($duplexRequested) {
        $capture = [System.Drawing.Image]::FromFile($rawPath)
        try {
          $pageDimension = [System.Drawing.Imaging.FrameDimension]::Page
          if ($capture.FrameDimensionsList -contains $pageDimension.Guid) {
            $frameCount = $capture.GetFrameCount($pageDimension)
          }
        } finally { $capture.Dispose() }
      }
      if ($files.Count + $frameCount -gt $maxPages) { throw "הסריקה כוללת יותר מ־200 עמודים." }
      for ($frame = 0; $frame -lt $frameCount; $frame++) {
        $name = "scan-{0:D3}.jpg" -f ($files.Count + 1)
        $path = Join-Path $OutputDirectory $name
        Save-ScanJpeg $rawPath $path $Scale $frame
        $files += @{ name = $name }
      }
    } catch {
      throw ("לא ניתן להמיר את עמוד הסריקה {0} ל-JPEG: {1}" -f $page, $_.Exception.Message)
    } finally {
      Remove-Item -LiteralPath $rawPath -ErrorAction SilentlyContinue
    }
    if (-not $feederEnabled) { break }
  }
  if ($files.Count -eq 0) { throw "לא התקבלו עמודים מהסורק." }
  if ($duplexRequested -and $files.Count % 2 -ne 0) {
    throw ("מנהל ההתקן החזיר {0} צדדים בלבד בסריקה דו-צדדית. ודא שבמנהל ההתקן לא מופעל דילוג על דפים ריקים." -f $files.Count)
  }
  @{ ok = $true; files = $files; duplex = $duplexRequested; scaleApplied = ($Scale -ne 100); scale = $Scale } | ConvertTo-Json -Depth 5 -Compress
} catch {
  @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Depth 4 -Compress
  exit 0
}
