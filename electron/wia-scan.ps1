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
function Save-ScanJpeg([string]$Source, [string]$Target) {
  $header = New-Object byte[] 3
  $stream = [System.IO.File]::OpenRead($Source)
  try {
    $length = $stream.Read($header, 0, $header.Length)
  } finally {
    $stream.Dispose()
  }
  if ($length -eq 3 -and $header[0] -eq 255 -and $header[1] -eq 216 -and $header[2] -eq 255) {
    Move-Item -LiteralPath $Source -Destination $Target
    return
  }

  Add-Type -AssemblyName System.Drawing
  $bitmap = [System.Drawing.Image]::FromFile($Source)
  try {
    $bitmap.Save($Target, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  } finally {
    $bitmap.Dispose()
  }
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
  $props = $item.Properties
  [void](Set-WiaProperty $props 6147 300)
  [void](Set-WiaProperty $props 6148 300)
  $scaleSupported = (Set-WiaProperty $props 6153 $Scale)
  [void](Set-WiaProperty $props 6154 $Scale)
  $duplexRequested = ($Duplex -eq "true")
  $feederEnabled = $false
  $duplexEnabled = $false
  $handling = Get-WiaProperty $device.Properties 3088
  if ($null -ne $handling) {
    try {
      $desired = 1
      if ($duplexRequested) { $desired = 5 }
      $handling.Value = $desired
      $feederEnabled = $true
      $duplexEnabled = $duplexRequested
    } catch {
      if ($duplexRequested) { throw "הסורק או מנהל ההתקן אינם תומכים בסריקה דו-צדדית דרך WIA." }
    }
  } elseif ($duplexRequested) {
    throw "הסורק אינו מדווח על תמיכה בהגדרת דו-צדדי דרך WIA."
  }
  $format = "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}"
  $files = @()
  $maxPages = 200
  for ($page = 1; $page -le $maxPages; $page++) {
    try {
      $image = $item.Transfer($format)
    } catch {
      # WIA raises an error when the feeder is empty.
      if ($files.Count -gt 0) { break }
      throw
    }

    $name = ("scan-{0:D3}.jpg" -f $page)
    $path = Join-Path $OutputDirectory $name
    $rawPath = Join-Path $OutputDirectory ("raw-{0:D3}.img" -f $page)
    try {
      $image.SaveFile($rawPath)
    } catch {
      throw ("לא ניתן לשמור את עמוד הסריקה {0}: {1}" -f $page, $_.Exception.Message)
    }
    try {
      Save-ScanJpeg $rawPath $path
    } catch {
      throw ("לא ניתן להמיר את עמוד הסריקה {0} ל-JPEG: {1}" -f $page, $_.Exception.Message)
    } finally {
      Remove-Item -LiteralPath $rawPath -ErrorAction SilentlyContinue
    }
    $files += @{ name = $name }
    if (-not $feederEnabled) { break }
  }
  if ($files.Count -eq 0) { throw "לא התקבלו עמודים מהסורק." }
  @{ ok = $true; files = $files; duplex = $duplexEnabled; scaleApplied = $scaleSupported; scale = $Scale } | ConvertTo-Json -Depth 5 -Compress
} catch {
  @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Depth 4 -Compress
  exit 0
}
