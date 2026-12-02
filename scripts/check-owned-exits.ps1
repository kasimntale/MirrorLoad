param([Parameter(Mandatory=$true)][string]$SnapshotPath)
$ErrorActionPreference = 'Stop'
$snapshot = Get-Content -LiteralPath $SnapshotPath -Raw | ConvertFrom-Json
$deadline = [DateTime]::UtcNow.AddSeconds(5)
do {
$survivors = @(foreach ($identity in $snapshot.processes) {
    $candidate = Get-Process -Id $identity.id -ErrorAction SilentlyContinue
    $started = if ($null -ne $candidate) { $candidate.StartTime } else { $null }
    # The process can exit between Get-Process and reading StartTime. Treat an
    # unavailable identity as pending until the next bounded observation.
    if ($null -ne $candidate -and ($null -eq $started -or ([DateTimeOffset]$started).ToUnixTimeMilliseconds() -eq $identity.startedAt)) {
        [pscustomobject]@{ id=$identity.id; name=$identity.name }
    }
})
if ($survivors.Count -eq 0) { break }
Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)
ConvertTo-Json -InputObject $survivors -Compress
if ($survivors.Count -gt 0) { exit 1 }
