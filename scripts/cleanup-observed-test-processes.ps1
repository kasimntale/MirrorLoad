param([Parameter(Mandatory=$true)][string]$SnapshotPath)
$ErrorActionPreference = 'Stop'
$snapshot = Get-Content -LiteralPath $SnapshotPath -Raw | ConvertFrom-Json
foreach ($identity in $snapshot.processes) {
    $candidate = Get-Process -Id $identity.id -ErrorAction SilentlyContinue
    if ($null -ne $candidate -and ([DateTimeOffset]$candidate.StartTime).ToUnixTimeMilliseconds() -eq $identity.startedAt) {
        Stop-Process -Id $candidate.Id -Force -ErrorAction Stop
        [pscustomobject]@{id=$identity.id; outcome='terminated-owned-test-process'} | ConvertTo-Json -Compress
    }
}
