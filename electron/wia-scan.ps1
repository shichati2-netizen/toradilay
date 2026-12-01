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
  $header = New-Object byte[] 3
  $stream = [System.IO.File]::OpenRead($Source)
  try {
    $length = $stream.Read($header, 0, $header.Length)
  } finally {
    $stream.Dispose()
  }
  if ($ScalePercent -eq 100 -and $length -eq 3 -and $header[0] -eq 255 -and $header[1] -eq 216 -and $header[2] -eq 255) {
    Move-Item -LiteralPath $Source -Destination $Target
    return
  }

  Add-Type -AssemblyName System.Drawing
  $bitmap = [System.Drawing.Image]::FromFile($Source)
  try {
    if ($FrameIndex -gt 0) {
      [void]$bitmap.SelectActiveFrame([System.Drawing.Imaging.FrameDimension]::Page, $FrameIndex)
    }
    if ($ScalePercent -eq 100) {
      $bitmap.Save($Target, [System.Drawing.Imaging.ImageFormat]::Jpeg)
      return
    }
    $canvas = [System.Drawing.Bitmap]::new($bitmap.Width, $bitmap.Height)
    try {
      $graphics = [System.Drawing.Graphics]::FromImage($canvas)
      try {
        $graphics.Clear([System.Drawing.Color]::White)
        $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $width = [int][Math]::Round($bitmap.Width * $ScalePercent / 100)
        $height = [int][Math]::Round($bitmap.Height * $ScalePercent / 100)
        $x = [int][Math]::Floor(($bitmap.Width - $width) / 2)
        $y = [int][Math]::Floor(($bitmap.Height - $height) / 2)
        $graphics.DrawImage($bitmap, [System.Drawing.Rectangle]::new($x, $y, $width, $height))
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
  $item = $device.Items.Item(1)
  $duplexRequested = ($Duplex -eq "true")
  $feederEnabled = $false
  $duplexEnabled = $false
  $itemHandling = $null
  if ($duplexRequested) {
    $feeder = Find-WiaFeeder $device.Items
    if ($null -ne $feeder) {
      $item = $feeder
      $itemHandling = Get-WiaProperty $item.Properties 3088
    }
  }
  $props = $item.Properties
  [void](Set-WiaProperty $props 6147 300)
  [void](Set-WiaProperty $props 6148 300)
  $handling = $itemHandling
  if ($null -eq $handling) { $handling = Get-WiaProperty $device.Properties 3088 }
  if ($null -ne $handling) {
    try {
      $desired = 1
      if ($duplexRequested) {
        $desired = 5 # Legacy device-level flags: FEEDER | DUPLEX.
        if ($null -ne $itemHandling) { $desired = 4 } # Feeder item is already the selected source.
      }
      $handling.Value = $desired
      if ($duplexRequested -and (([int]$handling.Value -band 4) -eq 0)) { throw "הדרייבר לא הפעיל את מצב הסריקה הדו-צדדית." }
      $feederEnabled = $true
      $duplexEnabled = $duplexRequested
    } catch {
      if ($duplexRequested) { throw ("לא ניתן להפעיל סריקה דו-צדדית דרך WIA: " + $_.Exception.Message) }
    }
  } elseif ($duplexRequested) {
    throw "הסורק אינו מדווח על תמיכה בהגדרת דו-צדדי דרך WIA."
  }
  $format = "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}"
  if ($duplexEnabled) { $format = "{00000000-0000-0000-0000-000000000000}" }
  $files = @()
  $maxPages = 200
  while ($files.Count -lt $maxPages) {
    $page = $files.Count + 1
    try {
      $image = $item.Transfer($format)
    } catch {
      $cause = $_.Exception
      while ($cause.InnerException) { $cause = $cause.InnerException }
      if ($feederEnabled -and $files.Count -gt 0 -and $cause.HResult -eq [int]0x80210003) { break }
      throw ("הסריקה נעצרה בעמוד {0}: {1}" -f $page, $cause.Message)
    }

    $rawPath = Join-Path $OutputDirectory ("raw-{0:D3}.img" -f $page)
    try {
      [void]$image.SaveFile($rawPath)
    } catch {
      throw ("לא ניתן לשמור את עמוד הסריקה {0}: {1}" -f $page, $_.Exception.Message)
    }
    try {
      $frameCount = 1
      if ($duplexEnabled) {
        Add-Type -AssemblyName System.Drawing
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
  @{ ok = $true; files = $files; duplex = $duplexEnabled; scaleApplied = ($Scale -ne 100); scale = $Scale } | ConvertTo-Json -Depth 5 -Compress
} catch {
  @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Depth 4 -Compress
  exit 0
}
