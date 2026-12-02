param([Parameter(Mandatory=$true)][string]$SnapshotPath,[Parameter(Mandatory=$true)][string]$Role)
$ErrorActionPreference = 'Stop'
if ($Role -notin @('coordinator','host')) { throw 'Unsupported test role' }
$snapshot = Get-Content -LiteralPath $SnapshotPath -Raw | ConvertFrom-Json
if ($null -eq $snapshot.rootId) { throw 'A fresh ownership snapshot with root identity is required' }
$identity = @($snapshot.processes | Where-Object { if ($Role -eq 'coordinator') { $_.name -eq 'mirrorload-coordinator-dev' -and $_.parentId -eq $snapshot.rootId } else { $_.name -eq 'mirrorload' -and $_.id -eq $snapshot.rootId } })
if ($identity.Count -ne 1) { throw 'Expected exactly one observed owned process' }
$candidate = Get-Process -Id $identity[0].id -ErrorAction Stop
if (([DateTimeOffset]$candidate.StartTime).ToUnixTimeMilliseconds() -ne $identity[0].startedAt) { throw 'Process identity changed' }
Stop-Process -Id $candidate.Id -Force -ErrorAction Stop
