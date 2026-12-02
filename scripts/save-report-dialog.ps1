param([int]$TestParentId, [string]$Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName System.Windows.Forms
$deadline = [DateTime]::UtcNow.AddSeconds(20)
$dialog = $null
while ([DateTime]::UtcNow -lt $deadline -and $null -eq $dialog) {
  $children = Get-CimInstance Win32_Process -Filter "ParentProcessId=$TestParentId AND Name='powershell.exe'"
  foreach ($child in $children) {
    $condition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ProcessIdProperty, [int]$child.ProcessId)
    $dialog = [System.Windows.Automation.AutomationElement]::RootElement.FindFirst([System.Windows.Automation.TreeScope]::Children, $condition)
    if ($null -ne $dialog) { break }
  }
  if ($null -eq $dialog) { Start-Sleep -Milliseconds 100 }
}
if ($null -eq $dialog) { throw 'Owned native save dialog not found' }
$valueCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::IsValuePatternAvailableProperty, $true)
$fields = $dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants, $valueCondition)
$filename = $null
foreach ($field in $fields) {
  $candidate = $field.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
  if (-not $candidate.Current.IsReadOnly -and ($field.Current.Name -match '^File name:?' -or $field.Current.AutomationId -eq '1148')) { $filename = $field; break }
}
if ($null -eq $filename) {
  # The Windows DirectUI filename control does not always expose ValuePattern.
  # Use the dialog's keyboard mnemonic, only after verifying focus belongs to
  # this owned dialog process. No coordinates or unrelated desktop windows.
  $shell = New-Object -ComObject WScript.Shell
  if (-not $shell.AppActivate([int]$dialog.Current.ProcessId)) { throw 'Cannot activate owned save dialog' }
  $focusDeadline = [DateTime]::UtcNow.AddSeconds(3)
  while ([System.Windows.Automation.AutomationElement]::FocusedElement.Current.ProcessId -ne $dialog.Current.ProcessId -and [DateTime]::UtcNow -lt $focusDeadline) { Start-Sleep -Milliseconds 50 }
  if ([System.Windows.Automation.AutomationElement]::FocusedElement.Current.ProcessId -ne $dialog.Current.ProcessId) { throw 'Owned save dialog did not receive focus' }
  [System.Windows.Forms.SendKeys]::SendWait('%n')
  [System.Windows.Forms.SendKeys]::SendWait('^a')
  $escaped = [regex]::Replace($Destination, '[+^%~()\[\]{}]', { param($m) '{' + $m.Value + '}' })
  [System.Windows.Forms.SendKeys]::SendWait($escaped)
  [System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
  exit 0
}
$value = $null
if (-not $filename.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$value)) {
  $editCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Edit)
  $filename = $filename.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $editCondition)
  if ($null -eq $filename) { throw 'Native editable file name field unavailable' }
  $value = $filename.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
}
$value.SetValue($Destination)
$saveCondition = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty, '1')
$save = $dialog.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $saveCondition)
if ($null -eq $save) { throw 'Native Save control unavailable' }
$invoke = $save.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$invoke.Invoke()
