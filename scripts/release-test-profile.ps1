# Isolate normal native per-user directories without adding a production test hook.
param([ValidateSet('prepare','restore')][string]$Mode='prepare',[ValidateSet('7B','7C','7D')][string]$Scope='7B')
$ErrorActionPreference='Stop'
if (Get-Process mirrorload -ErrorAction SilentlyContinue) { throw 'Close MirrorLoad before switching qualification profiles' }
$local=[Environment]::GetFolderPath('LocalApplicationData')
$roaming=[Environment]::GetFolderPath('ApplicationData')
$root=Join-Path $local ('MirrorLoad-'+$Scope+'-Qualification')
$record=Join-Path $root 'profile-backup.json'
if ($Mode -eq 'prepare') {
 if (Test-Path -LiteralPath $record) { throw 'Qualification profile already prepared; restore it first' }
 New-Item -ItemType Directory -Force -Path $root | Out-Null
 $stamp=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
 $entries=@()
 foreach ($item in @(@{name='local';base=$local},@{name='roaming';base=$roaming})) {
  $source=[IO.Path]::GetFullPath((Join-Path $item.base 'org.mirrorload.desktop'))
  $backup=[IO.Path]::GetFullPath((Join-Path $root ($item.name+'-original')))
  if ([IO.Path]::GetDirectoryName($source) -ne $item.base -or -not $backup.StartsWith($root+[IO.Path]::DirectorySeparatorChar)) { throw 'Profile path boundary failed' }
  if (Test-Path -LiteralPath $backup) { throw 'Original backup already exists' }
  $testData=Join-Path $root ($item.name+'-qualification')
  if (Test-Path -LiteralPath $testData) { $testData=Join-Path $root ($item.name+'-qualification-'+$stamp) }
  $entries+=@{source=$source;backup=$backup;existed=(Test-Path -LiteralPath $source);testData=$testData}
 }
 ConvertTo-Json -InputObject $entries | Set-Content -LiteralPath $record -Encoding UTF8
 foreach ($entry in $entries) { if ($entry.existed) { Move-Item -LiteralPath $entry.source -Destination $entry.backup } }
 Write-Output 'Temporary native profiles prepared; originals retained for restoration.'
} else {
 $entries=Get-Content -LiteralPath $record -Raw | ConvertFrom-Json
 foreach ($entry in $entries) {
  $source=[IO.Path]::GetFullPath($entry.source)
  if ($source -ne (Join-Path $local 'org.mirrorload.desktop') -and $source -ne (Join-Path $roaming 'org.mirrorload.desktop')) { throw 'Unexpected profile restore target' }
  foreach ($target in @($entry.backup,$entry.testData)) { if (-not [IO.Path]::GetFullPath($target).StartsWith($root+[IO.Path]::DirectorySeparatorChar)) { throw 'Unexpected profile archive path' } }
  if (Test-Path -LiteralPath $entry.testData) { throw 'Qualification archive already exists; inspect before restore' }
  if (Test-Path -LiteralPath $source) { Move-Item -LiteralPath $source -Destination $entry.testData }
  if ($entry.existed) { Move-Item -LiteralPath $entry.backup -Destination $source }
 }
 $restored=Join-Path $root 'profile-restored.json'
 if (Test-Path -LiteralPath $restored) { $restored=Join-Path $root ('profile-restored-'+[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()+'.json') }
 Move-Item -LiteralPath $record -Destination $restored
 Write-Output 'Original native profiles restored; qualification data retained separately.'
}
