# External Windows accessibility driver. Never included in release resources.
param([Parameter(Mandatory=$true)][int]$ProcessId,[string]$Action='snapshot',[string]$Name,[string]$NamePrefix,[string]$Value,[int]$Index=-1,[switch]$IncludeOffscreen,[switch]$Timed)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$owner=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty,$ProcessId)
$title=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty,'MirrorLoad')
$condition=New-Object System.Windows.Automation.AndCondition($owner,$title)
$window=[System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children,$condition)
if (-not $window) { throw 'Owned application window unavailable' }
if ($Action -eq 'close') {
 $pattern=$window.GetCurrentPattern([System.Windows.Automation.WindowPattern]::Pattern)
 $pattern.Close()
 return
}
$all=$window.FindAll([System.Windows.Automation.TreeScope]::Descendants,[System.Windows.Automation.Condition]::TrueCondition)
if ($Action -ne 'snapshot') {
 $foundElements=@()
 for ($i=0;$i -lt $all.Count;$i++) {
  $label=$all[$i].Current.Name
  if (($Index -ge 0 -and $i -eq $Index -and (-not $Name -or $label -eq $Name) -and (-not $NamePrefix -or $label.StartsWith($NamePrefix))) -or ($Index -lt 0 -and $label -eq $Name)) { $foundElements+=,$all[$i] }
 }
 if ($foundElements.Count -ne 1) { throw "Expected one observed element; found $($foundElements.Count)" }
 $element=$foundElements[0]
 switch ($Action) {
  'invoke' { $element.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() }
  'value' { $element.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern).SetValue($Value) }
  'select' { $element.GetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern).Select() }
  'expand' { $element.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern).Expand() }
  'toggle' { $element.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle() }
  'key' {
   if ($Value -notin @('{ENTER}','{TAB}')) { throw 'Unsupported qualification key' }
   Add-Type -AssemblyName System.Windows.Forms
   Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class ReleaseKeyboard {
 [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
 [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window,out uint pid);
 public static uint ForegroundPid() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(),out pid); return pid; }
}
'@
   $activation=New-Object -ComObject WScript.Shell
   if (-not $activation.AppActivate($ProcessId)) { throw 'Could not activate qualification window' }
   $element.SetFocus()
   if ([ReleaseKeyboard]::ForegroundPid() -ne $ProcessId -or -not $element.Current.HasKeyboardFocus) { throw 'Qualification control lacks keyboard focus' }
   [System.Windows.Forms.SendKeys]::SendWait($Value)
  }
  default { throw 'Unsupported accessibility action' }
 }
 return
}
$rows=@()
for ($i=0;$i -lt $all.Count;$i++) {
 $e=$all[$i]
 if (($IncludeOffscreen -or -not $e.Current.IsOffscreen) -and ($e.Current.Name -or $e.Current.ControlType.ProgrammaticName -match 'Edit|ComboBox')) {
  $currentValue=$null
  $pattern=$null
  if ($e.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern,[ref]$pattern)) { $currentValue=$pattern.Current.Value }
  $rows+=@{index=$i;name=$e.Current.Name;type=$e.Current.ControlType.ProgrammaticName;enabled=$e.Current.IsEnabled;value=$currentValue;focusable=$e.Current.IsKeyboardFocusable;focused=$e.Current.HasKeyboardFocus}
 }
}
if ($Timed) {
 ConvertTo-Json -InputObject @{observedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();rows=$rows} -Depth 5 -Compress
} else {
 ConvertTo-Json -InputObject $rows -Depth 4 -Compress
}
