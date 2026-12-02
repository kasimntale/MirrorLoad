param([Parameter(Mandatory=$true)][int]$RootProcessId)
$ErrorActionPreference = 'Stop'
$all = Get-CimInstance Win32_Process
$byId = @{}
foreach ($entry in $all) { $byId[[int]$entry.ProcessId] = $entry }
$owned = [System.Collections.Generic.HashSet[int]]::new()
[void]$owned.Add($RootProcessId)
do {
    $before = $owned.Count
    foreach ($entry in $all) {
        $parent = $byId[[int]$entry.ParentProcessId]
        if ($null -ne $parent -and $owned.Contains([int]$entry.ParentProcessId) -and $entry.CreationDate -ge $parent.CreationDate) { [void]$owned.Add([int]$entry.ProcessId) }
    }
} while ($owned.Count -ne $before)
$rows = @(foreach ($processId in $owned) {
    $p = Get-Process -Id $processId -ErrorAction SilentlyContinue
    if ($null -ne $p) {
        $identity = $byId[$processId]
        if ($null -ne $identity -and [Math]::Abs(($p.StartTime-$identity.CreationDate).TotalSeconds) -lt 1) {
            [pscustomobject]@{ id=$p.Id; parentId=[int]$identity.ParentProcessId; name=$p.ProcessName; startedAt=([DateTimeOffset]$p.StartTime).ToUnixTimeMilliseconds(); workingSetBytes=$p.WorkingSet64; privateBytes=$p.PrivateMemorySize64; cpuSeconds=$p.CPU }
        }
    }
})
[pscustomobject]@{ rootId=$RootProcessId; at=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); processes=$rows } | ConvertTo-Json -Compress -Depth 4
