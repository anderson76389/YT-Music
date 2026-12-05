param([int]$ProcessId)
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
[BenchWindow]::ShowWindowAsync($hwnd,9) | Out-Null
Start-Sleep -Milliseconds 400
if ([BenchWindow]::IsIconic($hwnd)) { throw 'Main window remains minimized' }
Write-Host 'Main window restored'
