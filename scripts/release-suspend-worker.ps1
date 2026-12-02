# Controlled external fault for an installed browser adapter or its own root.
param([Parameter(Mandatory=$true)][int]$ProcessId,[Parameter(Mandatory=$true)][long]$StartedAt,[Parameter(Mandatory=$true)][string]$InstallRoot,[int]$BrowserParentId=0)
$ErrorActionPreference='Stop'
$p=Get-Process -Id $ProcessId
$expected=Join-Path ([IO.Path]::GetFullPath($InstallRoot)) 'mirrorload-node.exe'
$fault='suspended-owned-browser-adapter'
if ($BrowserParentId -eq 0) {
 if ($p.Path -ne $expected) { throw 'Fault target is not the installed Node sidecar' }
} else {
 $parent=Get-Process -Id $BrowserParentId
 if ($parent.Path -ne $expected -or $parent.StartTime -gt $p.StartTime) { throw 'Unexpected fault target parent' }
 $browser=Get-CimInstance Win32_Process -Filter "ProcessId = $ProcessId"
 if ($browser.ParentProcessId -ne $BrowserParentId -or $browser.Name -notin @('msedge.exe','chrome.exe') -or $browser.CommandLine -notmatch 'remote-debugging-pipe' -or $browser.CommandLine -match '\s--type=') { throw 'Fault target is not the owned browser root' }
 $fault='suspended-owned-browser-root'
}
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ReleaseFault {
 [DllImport("kernel32.dll",SetLastError=true)] public static extern IntPtr OpenProcess(uint access,bool inherit,int id);
 [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll")] public static extern bool GetProcessTimes(IntPtr handle,out long created,out long exited,out long kernel,out long user);
 [DllImport("ntdll.dll")] public static extern int NtSuspendProcess(IntPtr handle);
}
'@
$handle=[ReleaseFault]::OpenProcess(0x1800,$false,$ProcessId)
if ($handle -eq [IntPtr]::Zero) { throw 'Cannot open owned worker for controlled suspension' }
try {
 [long]$created=0; [long]$exited=0; [long]$kernel=0; [long]$user=0
 if (-not [ReleaseFault]::GetProcessTimes($handle,[ref]$created,[ref]$exited,[ref]$kernel,[ref]$user)) { throw 'Cannot verify retained worker identity' }
 if (([DateTimeOffset][DateTime]::FromFileTimeUtc($created)).ToUnixTimeMilliseconds() -ne $StartedAt) { throw 'Worker identity changed' }
 if ($p.HasExited) { throw 'Worker exited before controlled fault' }
 if ([ReleaseFault]::NtSuspendProcess($handle) -ne 0) { throw 'Worker suspension failed' }
 @{id=$ProcessId;startedAt=$p.StartTime.ToUniversalTime().ToString('o');fault=$fault} | ConvertTo-Json -Compress
} finally { [void][ReleaseFault]::CloseHandle($handle) }
