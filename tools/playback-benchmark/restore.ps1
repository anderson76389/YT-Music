param([int]$ProcessId, [switch]$Minimize)
$ErrorActionPreference='Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class BenchWindow {
 [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hwnd, int cmd);
 [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hwnd);
}
'@
$p=Get-Process -Id $ProcessId
$p.Refresh()
$hwnd=$p.MainWindowHandle
if ($hwnd -eq [IntPtr]::Zero) { throw 'No main window handle' }
$command = if ($Minimize) { 6 } else { 9 }
if (![BenchWindow]::ShowWindowAsync($hwnd,$command)) { throw 'ShowWindowAsync failed' }
for ($attempt = 0; $attempt -lt 50; $attempt++) {
  Start-Sleep -Milliseconds 100
  if ([BenchWindow]::IsIconic($hwnd) -eq $Minimize.IsPresent) {
    if ($Minimize) { Write-Host 'Main window minimized' } else { Write-Host 'Main window restored' }
    exit 0
  }
}
throw "Window did not reach requested state (minimize=$Minimize)"
