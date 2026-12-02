param([string]$SnapshotPath,[switch]$SelfTest)
$ErrorActionPreference='Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ReleaseExitIdentity {
 [DllImport("kernel32.dll",SetLastError=true)] static extern IntPtr OpenProcess(uint access,bool inherit,int id);
 [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);
 [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetProcessTimes(IntPtr handle,out long created,out long exited,out long kernel,out long user);
 [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle,uint milliseconds);
 public static string Probe(int id,long expected) {
  IntPtr handle=OpenProcess(0x101000,false,id);
  if(handle==IntPtr.Zero) return Marshal.GetLastWin32Error()==87 ? "absent" : "unknown-open";
  try {
   uint wait=WaitForSingleObject(handle,0);
   if(wait==0) return "exited";
   if(wait!=258) return "unknown-wait";
   long created,exited,kernel,user;
   if(!GetProcessTimes(handle,out created,out exited,out kernel,out user)) return "unknown-identity";
   long actual=new DateTimeOffset(DateTime.FromFileTimeUtc(created)).ToUnixTimeMilliseconds();
   return actual==expected ? "running" : "different-identity";
  } finally {CloseHandle(handle);}
 }
}
'@
if ($SelfTest) {
 $self=Get-Process -Id $PID
 $identity=([DateTimeOffset]$self.StartTime).ToUnixTimeMilliseconds()
 if ([ReleaseExitIdentity]::Probe($PID,$identity) -ne 'running') { throw 'Live identity missed' }
 if ([ReleaseExitIdentity]::Probe($PID,($identity-1000)) -ne 'different-identity') { throw 'Different identity not distinguished' }
 $start=[Diagnostics.ProcessStartInfo]::new((Join-Path $env:SystemRoot 'System32/cmd.exe'),'/c exit 0')
 $start.UseShellExecute=$false; $start.CreateNoWindow=$true
 $child=[Diagnostics.Process]::Start($start)
 $retained=$child.SafeHandle
 $child.WaitForExit()
 if ([ReleaseExitIdentity]::Probe($child.Id,0) -ne 'exited') { throw 'Retained exited process not recognized' }
 $child.Dispose()
 Write-Output 'PASS: live identity, changed identity, retained exited process'
 exit 0
}
$snapshot=Get-Content -LiteralPath $SnapshotPath -Raw | ConvertFrom-Json
$deadline=[DateTime]::UtcNow.AddSeconds(5)
do {
 $rows=@(foreach ($identity in $snapshot.processes) {
  @{id=$identity.id;startedAt=$identity.startedAt;name=$identity.name;state=[ReleaseExitIdentity]::Probe($identity.id,$identity.startedAt)}
 })
 $pending=@($rows | Where-Object { $_.state -eq 'running' -or $_.state.StartsWith('unknown-') })
 if ($pending.Count -eq 0) { break }
 Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)
$json=ConvertTo-Json -InputObject @{processes=$rows;pending=$pending.Count;status=$(if($pending.Count -eq 0){'passed'}else{'failed'})} -Depth 4 -Compress
$json | Set-Content -LiteralPath ($SnapshotPath+'.exits.json') -Encoding UTF8
Write-Output $json
if ($pending.Count -gt 0) { exit 1 }
