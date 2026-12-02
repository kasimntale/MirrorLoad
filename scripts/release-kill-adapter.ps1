# Deliberate reporting adapter loss, with a retained handle and sampled identity.
param([int]$ProcessId,[long]$StartedAt,[string]$InstallRoot)
$ErrorActionPreference='Stop'
$p=Get-Process -Id $ProcessId
$handle=$p.SafeHandle
if ($p.Path -ne (Join-Path ([IO.Path]::GetFullPath($InstallRoot)) 'mirrorload-node.exe')) { throw 'Unexpected adapter executable' }
if (([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds() -ne $StartedAt) { throw 'Adapter identity changed' }
$p.Kill()
if (-not $p.WaitForExit(3000)) { throw 'Owned adapter did not exit' }
Write-Output 'Owned reporting adapter terminated for controlled loss test.'
