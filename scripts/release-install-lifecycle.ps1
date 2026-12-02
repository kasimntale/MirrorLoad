param([Parameter(Mandatory=$true)][string]$Installer)
$ErrorActionPreference='Stop'
$local=[Environment]::GetFolderPath('LocalApplicationData')
$roaming=[Environment]::GetFolderPath('ApplicationData')
$qualification=Join-Path $local 'MirrorLoad-7B-Qualification'
$install=[IO.Path]::GetFullPath((Join-Path $qualification 'app'))
if (-not (Test-Path -LiteralPath (Join-Path $qualification 'profile-backup.json'))) { throw 'Isolated qualification profile must be prepared first' }
if (Get-Process mirrorload,mirrorload-coordinator,mirrorload-node -ErrorAction SilentlyContinue) { throw 'Close all qualification processes before installer lifecycle checks' }
$installerPath=(Resolve-Path -LiteralPath $Installer).Path
$artifact=Join-Path (Get-Location) ('artifacts/release-install-lifecycle/'+[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())
New-Item -ItemType Directory -Path $artifact | Out-Null
function Snapshot-Data {
 $rows=@()
 foreach ($base in @($local,$roaming)) {
  $directory=Join-Path $base 'org.mirrorload.desktop'
  if (Test-Path -LiteralPath $directory) {
   foreach ($file in Get-ChildItem -LiteralPath $directory -Recurse -File) {
    if ($file.FullName -notlike '*\EBWebView\*') {
     $rows+=@{path=$file.FullName;bytes=$file.Length;sha256=(Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash}
    }
   }
  }
 }
 return ConvertTo-Json -InputObject @($rows | Sort-Object { $_.path }) -Compress
}
function Install-Candidate {
 $p=Start-Process -FilePath $installerPath -ArgumentList @('/S',('/D='+$install)) -WindowStyle Hidden -Wait -PassThru
 if ($p.ExitCode -ne 0) { throw "Installer exit $($p.ExitCode)" }
 if (-not (Test-Path -LiteralPath (Join-Path $install 'mirrorload.exe'))) { throw 'Installed executable missing' }
}
$before=Snapshot-Data
if (($before | ConvertFrom-Json).Count -lt 1) { throw 'No actual native data exists to check' }
$before | Set-Content -LiteralPath (Join-Path $artifact 'before.json') -Encoding UTF8
try {
 Install-Candidate
 if ((Snapshot-Data) -cne $before) { throw 'Reinstall changed native data' }
 $uninstaller=Join-Path $install 'uninstall.exe'
 $p=Start-Process -FilePath $uninstaller -ArgumentList @('/S',('_?='+$install)) -WindowStyle Hidden -Wait -PassThru
 if ($p.ExitCode -ne 0) { throw "Uninstaller exit $($p.ExitCode)" }
 if (Test-Path -LiteralPath (Join-Path $install 'mirrorload.exe')) { throw 'Uninstall retained application executable' }
 if ((Snapshot-Data) -cne $before) { throw 'Uninstall changed native data' }
 Install-Candidate
 if ((Snapshot-Data) -cne $before) { throw 'Fresh reinstall changed retained native data' }
 @{status='passed';reinstall=$true;uninstall=$true;freshReinstall=$true;nativeDataHashesUnchanged=$true;dataFiles=($before | ConvertFrom-Json).Count} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $artifact 'result.json') -Encoding UTF8
 Write-Output $artifact
} catch {
 @{status='failed';error=[string]$_} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $artifact 'failure.json') -Encoding UTF8
 throw
}
