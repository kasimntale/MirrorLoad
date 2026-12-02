param([int]$RootProcessId,[string]$InstallRoot,[switch]$RequireManagedBrowser)
$ErrorActionPreference='Stop'
$install=[IO.Path]::GetFullPath($InstallRoot).TrimEnd('\')
$all=Get-CimInstance Win32_Process
$owned=[System.Collections.Generic.HashSet[int]]::new()
[void]$owned.Add($RootProcessId)
do {
 $previous=$owned.Count
 foreach ($p in $all) { if ($owned.Contains([int]$p.ParentProcessId)) { [void]$owned.Add([int]$p.ProcessId) } }
} while ($previous -ne $owned.Count)
$rows=@()
$managedBrowsers=0
foreach ($p in $all) {
 if (-not $owned.Contains([int]$p.ProcessId)) { continue }
 if ($p.Name -eq 'node.exe' -or $p.Name -match 'coordinator-dev') { throw 'Development executable found in installed process tree' }
 if ($p.Name -in @('mirrorload.exe','mirrorload-coordinator.exe','mirrorload-node.exe')) {
  if (-not $p.ExecutablePath.StartsWith($install+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Product executable outside installation' }
  if ($p.CommandLine -match '\.ts(?:"|\s|$)' -or $p.CommandLine -match 'engines[/\\]browser|--inspect|acceptance') { throw 'Source or debug control in product command line' }
  $rows+=@{id=$p.ProcessId;name=$p.Name;executable=$p.ExecutablePath;command=$p.CommandLine}
 }
 if ($p.Name -eq 'msedgewebview2.exe' -and $p.CommandLine -match 'remote-debugging-port') { throw 'Production WebView debugging port enabled' }
 if ($p.Name -in @('msedge.exe','chrome.exe') -and $p.CommandLine -match 'remote-debugging-pipe' -and $p.CommandLine -notmatch '\s--type=') {
  if ($p.CommandLine -match '\s--no-sandbox(?:\s|$)') { throw 'Managed browser sandbox disabled' }
  $managedBrowsers++
 }
}
if (-not ($rows | Where-Object name -eq 'mirrorload-coordinator.exe')) { throw 'Installed coordinator not observed' }
if ($RequireManagedBrowser -and $managedBrowsers -lt 2) { throw 'Both managed browser roots must be observed' }
ConvertTo-Json -InputObject @{status='passed';processes=$rows;managedBrowserRoots=$managedBrowsers} -Depth 4 -Compress
