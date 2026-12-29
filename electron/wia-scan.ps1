param(
  [Parameter(Mandatory=$true)][ValidateSet("list","scan")][string]$Action,
  [string]$DeviceId = "",
  [string]$OutputDirectory = "",
  [string]$Duplex = "false",
  [ValidateSet("auto","feeder","flatbed")][string]$Source = "auto",
  [int]$Scale = 100,
  [ValidateSet("true","false")][string]$CompatibilityMode = "false",
  [ValidateSet("true","false")][string]$FastMode = "false"
)
$ErrorActionPreference = "Stop"
# The Electron process reads the scanner JSON as UTF-8.
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
function Get-WiaProperty($bag, [int]$id) {
  foreach ($property in $bag) { if ([int]$property.PropertyID -eq $id) { return $property } }
  return $null
}
function Write-NoPaperResult {
  @{ ok = $false; code = "no-paper"; error = "אין דפים לסריקה במזין. הכנס דפים ונסה שוב." } | ConvertTo-Json -Compress
}

function Get-ScanFrameCount([string]$Path) {
  $capture = [System.Drawing.Image]::FromFile($Path)
  try {
    $dimension = [System.Drawing.Imaging.FrameDimension]::Page
    if ($capture.FrameDimensionsList -contains $dimension.Guid) { return $capture.GetFrameCount($dimension) }
    return 1
  } finally { $capture.Dispose() }
}

function Save-ScanJpeg([string]$Source, [string]$Target, [int]$ScalePercent = 100, [int]$FrameIndex = 0) {
  $bitmap = [System.Drawing.Image]::FromFile($Source)
  try {
    if ($FrameIndex -gt 0) {
      [void]$bitmap.SelectActiveFrame([System.Drawing.Imaging.FrameDimension]::Page, $FrameIndex)
    }
    $angle = [ScanDeskew]::EstimateAngle($bitmap)
    if ($ScalePercent -eq 100 -and $angle -ne 0 -and -not [ScanDeskew]::CanRotateAtFullSize($bitmap, $angle)) {
      $angle = 0
    }
    $resize = if ($FastMode -eq "true") {
      [Math]::Min(1.0, 1800.0 / [Math]::Max($bitmap.Width, $bitmap.Height))
    } else { 1.0 }
    if ($ScalePercent -eq 100 -and $angle -eq 0 -and $resize -eq 1) {
      if ($bitmap.RawFormat.Guid -eq [System.Drawing.Imaging.ImageFormat]::Jpeg.Guid) {
        Copy-Item -LiteralPath $Source -Destination $Target
      } else {
        $bitmap.Save($Target, [System.Drawing.Imaging.ImageFormat]::Jpeg)
      }
      return
    }
    $canvasWidth = [Math]::Max(1, [int][Math]::Round($bitmap.Width * $resize))
    $canvasHeight = [Math]::Max(1, [int][Math]::Round($bitmap.Height * $resize))
    $canvas = [System.Drawing.Bitmap]::new($canvasWidth, $canvasHeight)
    try {
      if ($bitmap.HorizontalResolution -gt 0 -and $bitmap.VerticalResolution -gt 0) {
        $canvas.SetResolution($bitmap.HorizontalResolution * $resize, $bitmap.VerticalResolution * $resize)
      }
      $graphics = [System.Drawing.Graphics]::FromImage($canvas)
      try {
        $graphics.Clear([System.Drawing.Color]::White)
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $factor = $ScalePercent / 100.0
        $width = [single]($canvasWidth * $factor)
        $height = [single]($canvasHeight * $factor)
        $graphics.TranslateTransform($canvasWidth / 2.0, $canvasHeight / 2.0)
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
  if (-not (Test-Path -LiteralPath $bundledLibrary -PathType Leaf)) { throw "רכיב הסריקה חסר בהתקנה." }
  $bytes = [IO.File]::ReadAllBytes($bundledLibrary)
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    $digest = [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace("-", "")
  } finally { $sha.Dispose() }
  if ($digest -ne "20af77830237a2d7e8945b3c541c2fc7207e98e657f0d9e975b91127dda7a690") {
    throw "רכיב הסריקה לא עבר אימות. יש להוריד מחדש את הגרסה הרשמית."
  }

  # Stage only the verified assembly bytes. A downloaded ZIP can mark the
  # original DLL as a remote file, which .NET Framework refuses to load.
  $localLibrary = Join-Path $WorkingDirectory "NAPS2.Wia.dll"
  $stream = [IO.File]::Open($localLibrary, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
  try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Dispose() }
  Add-Type -Path $localLibrary
  Add-Type -Path (Join-Path $LibraryDirectory "NativeDuplexScan.cs") -ReferencedAssemblies $localLibrary
}
function Find-WiaSource($items, [string]$ExpectedCategory) {
  foreach ($candidate in $items) {
    try {
      $category = Get-WiaProperty $candidate.Properties 4125
      if ($null -ne $category -and [string]$category.Value -eq $ExpectedCategory) {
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
  $flatbedRequested = ($Source -eq "flatbed")
  $duplexRequested = (-not $flatbedRequested -and $Duplex -eq "true")
  $files = @()
  $maxPages = 200
  $compatibilityRequested = ($CompatibilityMode -eq "true")
  $useAutomation = $false
  Import-NativeDuplexScan $PSScriptRoot $OutputDirectory
  try {
    # Assign directly so an empty result array still distinguishes an empty feeder from a fallback.
    if ($flatbedRequested) {
      $paths = [NativeDuplexScan]::CaptureFlatbed($DeviceId, $OutputDirectory)
    } else {
      $paths = [NativeDuplexScan]::Capture($DeviceId, $OutputDirectory, $maxPages, $compatibilityRequested, $duplexRequested)
    }
    $useAutomation = $null -eq $paths -and -not $duplexRequested -and (-not $compatibilityRequested -or $flatbedRequested)
    if ($flatbedRequested) { $maxPages = 1 }
  } catch {
    $cause = $_.Exception
    while (($cause -is [System.Management.Automation.MethodInvocationException] -or
            $cause -is [System.Reflection.TargetInvocationException]) -and $cause.InnerException) {
      $cause = $cause.InnerException
    }
    $mode = if ($compatibilityRequested) { "מצב תאימות WIA 1.0" } else { "WIA 2.0" }
    throw ("הסריקה דרך {0} נכשלה: {1}" -f $mode, $cause.Message)
  }
  foreach ($rawPath in $paths) {
    $frameCount = Get-ScanFrameCount $rawPath
    if ($files.Count + $frameCount -gt $maxPages) {
      if ($flatbedRequested) { throw "משטח הסריקה החזיר יותר מעמוד אחד." }
      throw "הסריקה כוללת יותר מ־200 עמודים."
    }
    for ($frame = 0; $frame -lt $frameCount; $frame++) {
      $name = "scan-{0:D3}.jpg" -f ($files.Count + 1)
      Save-ScanJpeg $rawPath (Join-Path $OutputDirectory $name) $Scale $frame
      $files += @{ name = $name }
    }
    Remove-Item -LiteralPath $rawPath
  }
  if ($useAutomation) {
    $info = $null
    foreach ($candidate in $manager.DeviceInfos) {
      if ([string]$candidate.DeviceID -eq $DeviceId) { $info = $candidate; break }
    }
    if ($null -eq $info) { throw "הסורק שנבחר אינו מחובר או אינו זמין." }
    $device = $info.Connect()
    if ($device.Items.Count -lt 1) { throw "הסורק לא הציג מקור סריקה זמין." }
    $feederEnabled = $false
    if ($flatbedRequested) {
      $item = Find-WiaSource $device.Items "{FB607B1F-43F3-488B-855B-FB703EC342A6}"
      if ($null -eq $item) {
        # WIA 1.0 selects the physical source on the device before transferring from its first item.
        $handling = Get-WiaProperty $device.Properties 3088
        if ($null -eq $handling) { throw "הדרייבר לא הציג משטח סריקה זמין." }
        if (([int]$handling.Value -band 7) -ne 2) { $handling.Value = 2 }
        if (([int]$handling.Value -band 7) -ne 2) { throw "הדרייבר לא אישר סריקה מהמשטח." }
        $item = $device.Items.Item(1)
      }
    } else {
      $feeder = Find-WiaSource $device.Items "{FE131934-F84C-42AD-8DA4-6129CDDD7288}"
      $item = if ($null -ne $feeder) { $feeder } else { $device.Items.Item(1) }
      $props = $item.Properties
      $handling = $null
      if ($Source -eq "auto" -or $null -ne $feeder) { $handling = Get-WiaProperty $props 3088 }
      $itemHandling = $null -ne $handling
      if (-not $itemHandling) { $handling = Get-WiaProperty $device.Properties 3088 }
      $feederEnabled = $null -ne $feeder
      if ($null -ne $handling) {
        try {
          $handling.Value = if ($itemHandling) { 32 } else { 1 } # FRONT_ONLY or legacy FEEDER.
          if ($Source -eq "auto") { $feederEnabled = $true }
        } catch {
          if (([int]$handling.Value -band 4) -ne 0) { throw "הדרייבר לא עבר למצב סריקה חד-צדדית." }
        }
        if (-not $itemHandling -and ([int]$handling.Value -band 7) -eq 1) { $feederEnabled = $true }
      }
      if ($Source -eq "feeder" -and -not $feederEnabled) { throw "הדרייבר לא הציג מזין מסמכים זמין." }
      # WIA Automation expects one transfer at a time. Request one side when the driver exposes a page control.
      if ($feederEnabled) {
        $pages = Get-WiaProperty $props 3096
        if ($null -eq $pages -and $null -eq $feeder) { $pages = Get-WiaProperty $device.Properties 3096 }
        if ($null -ne $pages) { try { $pages.Value = 1 } catch {} }
      }
    }
    # Keep the driver's resolution and image format. A fixed DPI/format combination can be rejected by a WSD feeder.
    $format = "{00000000-0000-0000-0000-000000000000}"
    while ($files.Count -lt $maxPages) {
      $page = $files.Count + 1
      try {
        $image = $item.Transfer($format)
      } catch {
        $cause = $_.Exception
        while ($cause.InnerException) { $cause = $cause.InnerException }
        if (-not $flatbedRequested -and $cause.HResult -eq [int]0x80210003) {
          if ($files.Count -gt 0) { break }
          Write-NoPaperResult
          exit 0
        }
        $sourceLabel = if ($flatbedRequested) { "משטח סריקה" } elseif ($feederEnabled) { "מזין מסמכים" } else { "מקור ברירת המחדל" }
        $message = "הסריקה נעצרה בעמוד {0} (WIA 0x{1:X8}, {2}): {3}" -f $page, $cause.HResult, $sourceLabel, $cause.Message.Trim()
        if ($feederEnabled -and $cause.HResult -eq [int]0x80004005) {
          $message += " בדוק אם הדף התקדם בסורק. לפני ניסיון נוסף, החזר את הדפים למזין לפי הסדר."
        }
        throw $message
      }
      $rawPath = Join-Path $OutputDirectory ("raw-{0:D3}.img" -f $page)
      try {
        [void]$image.SaveFile($rawPath)
        $frameCount = Get-ScanFrameCount $rawPath
        if ($files.Count + $frameCount -gt $maxPages) {
          if ($flatbedRequested) { throw "משטח הסריקה החזיר יותר מעמוד אחד." }
          throw "הסריקה כוללת יותר מ־200 עמודים."
        }
        for ($frame = 0; $frame -lt $frameCount; $frame++) {
          $name = "scan-{0:D3}.jpg" -f ($files.Count + 1)
          Save-ScanJpeg $rawPath (Join-Path $OutputDirectory $name) $Scale $frame
          $files += @{ name = $name }
        }
      } finally {
        Remove-Item -LiteralPath $rawPath -ErrorAction SilentlyContinue
      }
      if (-not $feederEnabled) { break }
    }
  }
  if ($files.Count -eq 0) {
    if ($flatbedRequested) { throw "הסריקה מהמשטח לא החזירה עמוד." }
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
