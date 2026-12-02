param(
  [Parameter(Mandatory=$true)][ValidateSet('prepare', 'launch', 'install')][string]$Action,
  [Parameter(Mandatory=$true)][string]$Stage,
  [Parameter(Mandatory=$true)][string]$InstallDirectory,
  [Parameter(Mandatory=$true)][string]$Version,
  [int]$OldPid = 0,
  [string]$LogPath
)
$ErrorActionPreference = 'Stop'
$stagePath = [IO.Path]::GetFullPath($Stage)
$root = [IO.Path]::GetFullPath($InstallDirectory)
if ($Version -notmatch '^\d{1,5}\.\d{1,5}\.\d{1,5}-\d{1,5}$' -or
    [IO.Path]::GetDirectoryName($stagePath) -ne $root -or
    [IO.Path]::GetFileName($stagePath) -notmatch '^\.kinyan-daat-update-[a-zA-Z0-9]+$') {
  throw 'Invalid portable update arguments.'
}
$payload = Join-Path $stagePath 'payload'
$backup = Join-Path $stagePath 'original'
$exe = Join-Path $root 'Kinyan-Daat.exe'
$deltaManifest = Join-Path $payload 'portable-update-delta.json'
$delta = $null

function Get-PackagePath([string]$Base, [string]$Relative) {
  $name = $Relative.Replace('\', '/')
  if ($name -match '[\x00-\x1f:<>|"?*]' -or $name -match '^/|//|[ .](/|$)') {
    throw 'Invalid path in the portable update package.'
  }
  $baseDirectory = [IO.Path]::GetFullPath($Base).TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
  $destination = [IO.Path]::GetFullPath((Join-Path $Base $name))
  if (-not $destination.StartsWith($baseDirectory, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'The update entry is outside the destination directory.'
  }
  return $destination
}

function Test-Payload {
  $package = Get-Content -LiteralPath (Join-Path $payload 'resources/app/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($package.version -ne $Version) { throw 'The package version does not match the published version.' }
  if ([IO.File]::Exists($deltaManifest)) {
    $script:delta = Get-Content -LiteralPath $deltaManifest -Raw -Encoding UTF8 | ConvertFrom-Json
    $installed = Get-Content -LiteralPath (Join-Path $root 'resources/app/package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($delta.format -ne 1 -or $delta.from -ne $installed.version -or $delta.to -ne $Version) {
      throw 'The update package does not match the installed version.'
    }
    foreach ($file in $delta.remove) {
      $target = Get-PackagePath $root $file
      if ([IO.Directory]::Exists($target)) { throw "Expected an installed file at $file." }
    }
    return
  }
  foreach ($required in @(
    'Kinyan-Daat.exe',
    'resources/app/package.json',
    'resources/app/standalone/server.js',
    'resources/app/electron/main.cjs',
    'resources/app/electron/portable-update.cjs',
    'resources/app/electron/portable-update.ps1'
  )) {
    if (-not [IO.File]::Exists((Join-Path $payload $required))) {
      throw "Missing update file: $required"
    }
  }
}

function Move-Entry([string]$Source, [string]$Destination, [bool]$Directory) {
  for ($attempt = 0; $attempt -lt 8; $attempt++) {
    try {
      if ($Directory) { [IO.Directory]::Move($Source, $Destination) }
      else { [IO.File]::Move($Source, $Destination) }
      return
    } catch {
      if ($attempt -eq 7) { throw }
      Start-Sleep -Milliseconds 250
    }
  }
}

function Start-PortableApp {
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = $exe
  $startInfo.WorkingDirectory = $root
  $startInfo.UseShellExecute = $false
  return [System.Diagnostics.Process]::Start($startInfo)
}

function Write-UpdateLog([string]$Message) {
  if ($LogPath) {
    try { Add-Content -LiteralPath $LogPath -Encoding UTF8 -Value ("{0:o} {1}" -f [DateTime]::UtcNow, $Message) } catch {}
  }
}

function Expand-UpdatePackage {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $packagePath = Join-Path $stagePath 'package.zip'
  $archive = [IO.Compression.ZipFile]::OpenRead($packagePath)
  try {
    if ($archive.Entries.Count -gt 100000) { throw 'Too many files in the update package.' }
    $size = 0L
    foreach ($entry in $archive.Entries) {
      $file = $entry.FullName.Replace('\', '/')
      if ($file -match '(^/|:|(^|/)\.{1,2}(/|$))') { throw 'Invalid path in the portable update package.' }
      $size += $entry.Length
      if ($size -gt 3GB) { throw 'The extracted package is too large.' }
    }
    $progressFile = Join-Path $stagePath 'extract-progress'
    [IO.File]::WriteAllText($progressFile, '0')
    [void][IO.Directory]::CreateDirectory($payload)
    $work = $size + 4096L * $archive.Entries.Count
    $done = 0L
    $reported = 0
    foreach ($entry in $archive.Entries) {
      $name = $entry.FullName.Replace('\', '/')
      $destination = Get-PackagePath $payload $name
      if ($name.EndsWith('/')) {
        [void][IO.Directory]::CreateDirectory($destination)
      } else {
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destination, $false)
      }
      $done += $entry.Length + 4096
      $percent = [Math]::Min(99, [Math]::Floor($done * 100.0 / $work))
      if ($percent -gt $reported) {
        $reported = $percent
        [IO.File]::WriteAllText($progressFile, $percent.ToString([Globalization.CultureInfo]::InvariantCulture))
      }
    }
  } finally { $archive.Dispose() }
  Test-Payload
  Remove-Item -LiteralPath $packagePath
  [IO.File]::WriteAllText($progressFile, '100')
}

$changes = New-Object 'System.Collections.Generic.List[object]'
$createdDirectories = New-Object 'System.Collections.Generic.List[string]'

function New-TargetParent([string]$Target) {
  $parent = [IO.Path]::GetDirectoryName($Target)
  if ([IO.Directory]::Exists($parent)) { return }
  New-TargetParent $parent
  [void][IO.Directory]::CreateDirectory($parent)
  $createdDirectories.Add($parent)
}

function Install-Entry([string]$Target, [string]$Source, [bool]$Directory = $false) {
  $original = Join-Path $backup ($changes.Count.ToString())
  $existingDirectory = [IO.Directory]::Exists($Target)
  $change = @{
    Target = $Target; Original = $original; OldDirectory = $existingDirectory
    Source = $Source; NewDirectory = $Directory; BackedUp = $false; Installed = $false
  }
  $changes.Add($change)
  if ($existingDirectory -or [IO.File]::Exists($Target)) {
    Move-Entry $Target $original $existingDirectory
    $change.BackedUp = $true
  }
  if ($Source) {
    New-TargetParent $Target
    Move-Entry $Source $Target $Directory
    $change.Installed = $true
  }
}

if ($Action -eq 'prepare') {
  Expand-UpdatePackage
  exit 0
}

if ($Action -eq 'launch') {
  function Quote-ScriptValue([string]$Value) {
    return "'" + $Value.Replace("'", "''") + "'"
  }

  # Node closes the job containing this bootstrap when the app exits.
  # The separate PowerShell child is created outside that job by Windows.
  $command = "& {0} -Action install -Stage {1} -InstallDirectory {2} -Version {3} -OldPid {4} -LogPath {5}; exit `$LASTEXITCODE" -f (
    Quote-ScriptValue $PSCommandPath), (Quote-ScriptValue $stagePath), (Quote-ScriptValue $root),
    (Quote-ScriptValue $Version), $OldPid, (Quote-ScriptValue $LogPath)
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($command))
  $startInfo = New-Object System.Diagnostics.ProcessStartInfo
  $startInfo.FileName = Join-Path $PSHOME 'powershell.exe'
  $startInfo.Arguments = "-NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand $encoded"
  $startInfo.WorkingDirectory = $root
  $startInfo.UseShellExecute = $false
  $startInfo.CreateNoWindow = $true
  $installer = [System.Diagnostics.Process]::Start($startInfo)
  try {
    $installer.WaitForExit()
    exit $installer.ExitCode
  } finally {
    $installer.Dispose()
  }
}

$newProcess = $null
$ready = Join-Path $stagePath 'ready'
$oldExited = $false
$restored = $true
try {
  if ($OldPid -le 0 -or -not [IO.File]::Exists($exe)) { throw 'The running portable application was not found.' }
  Write-UpdateLog "Preparing update to $Version."
  Expand-UpdatePackage
  $oldProcess = Get-Process -Id $OldPid -ErrorAction SilentlyContinue
  [IO.File]::WriteAllText((Join-Path $stagePath 'armed'), $Version)
  if ($oldProcess -and -not $oldProcess.WaitForExit(45000)) { throw 'The application did not close before the update.' }
  $oldExited = $true
  $approval = Join-Path $stagePath 'approved'
  if (-not [IO.File]::Exists($approval) -or [IO.File]::ReadAllText($approval) -ne $Version) {
    throw 'The application did not confirm the update before closing.'
  }
  Write-UpdateLog "Installing update to $Version."
  [void][IO.Directory]::CreateDirectory($backup)

  if ($delta) {
    foreach ($file in $delta.remove) {
      $target = Get-PackagePath $root $file
      if ([IO.File]::Exists($target)) { Install-Entry $target '' }
    }
    Remove-Item -LiteralPath $deltaManifest
    foreach ($entry in (Get-ChildItem -LiteralPath $payload -File -Recurse -Force)) {
      $name = $entry.FullName.Substring($payload.Length + 1)
      $target = Get-PackagePath $root $name
      if ([IO.Directory]::Exists($target) -and (Get-ChildItem -LiteralPath $target -File -Recurse -Force | Select-Object -First 1)) {
        throw "Cannot replace a directory containing files at $name."
      }
      Install-Entry $target $entry.FullName
    }
  } else {
    foreach ($entry in (Get-ChildItem -LiteralPath $payload -Force | Sort-Object Name)) {
      Install-Entry (Join-Path $root $entry.Name) $entry.FullName $entry.PSIsContainer
    }
  }

  $env:KINYAN_DAAT_UPDATE_READY_FILE = $ready
  try { $newProcess = Start-PortableApp }
  finally { Remove-Item Env:KINYAN_DAAT_UPDATE_READY_FILE -ErrorAction SilentlyContinue }
  $deadline = [DateTime]::UtcNow.AddSeconds(100)
  while ([DateTime]::UtcNow -lt $deadline -and -not $newProcess.HasExited) {
    if ([IO.File]::Exists($ready) -and [IO.File]::ReadAllText($ready) -eq $Version) {
      Write-UpdateLog "Updated to $Version."
      break
    }
    Start-Sleep -Milliseconds 250
  }
  if (-not [IO.File]::Exists($ready) -or [IO.File]::ReadAllText($ready) -ne $Version -or $newProcess.HasExited) {
    throw 'The new version did not finish starting.'
  }
} catch {
  Write-UpdateLog "Update to ${Version} failed: $($_.Exception.Message)"
  if ($newProcess -and -not $newProcess.HasExited) {
    try {
      $newProcess.Kill()
      [void]$newProcess.WaitForExit(10000)
    } catch { Write-UpdateLog "Unable to stop the failed version: $($_.Exception.Message)" }
  }
  for ($index = $changes.Count - 1; $index -ge 0; $index--) {
    $change = $changes[$index]
    try {
      if ($change.Installed) {
        Move-Entry $change.Target $change.Source $change.NewDirectory
      }
      if ($change.BackedUp) {
        if (-not $change.OldDirectory -and $createdDirectories.Contains($change.Target)) {
          $prefix = $change.Target + [IO.Path]::DirectorySeparatorChar
          for ($directoryIndex = $createdDirectories.Count - 1; $directoryIndex -ge 0; $directoryIndex--) {
            $directory = $createdDirectories[$directoryIndex]
            if ([IO.Directory]::Exists($directory) -and
                ($directory -eq $change.Target -or $directory.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase))) {
              [IO.Directory]::Delete($directory, $false)
            }
          }
        }
        Move-Entry $change.Original $change.Target $change.OldDirectory
      }
    } catch {
      $restored = $false
      Write-UpdateLog "Rollback failed at $($change.Target): $($_.Exception.Message)"
    }
  }
  for ($index = $createdDirectories.Count - 1; $index -ge 0; $index--) {
    try { [IO.Directory]::Delete($createdDirectories[$index], $false) } catch {}
  }
  if ($oldExited -and $restored) {
    try { [void](Start-PortableApp) } catch { Write-UpdateLog $_.Exception.Message }
  } elseif (-not $restored) {
    Write-UpdateLog "Original files retained at $backup."
  }
  exit 1
} finally {
  if ($oldExited -and $restored) {
    Remove-Item -LiteralPath $stagePath -Recurse -Force -ErrorAction SilentlyContinue
  }
}
