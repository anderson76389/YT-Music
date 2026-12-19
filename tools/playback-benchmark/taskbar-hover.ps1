param([int]$ProcessId)
$ErrorActionPreference = 'Stop'
# Only the disposable hosted VM may change its shell settings.
if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
  Write-Output 'SKIP No disposable Windows runner'
  exit 0
}
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class HoverTest {
  [StructLayout(LayoutKind.Sequential)] public struct Point { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] public struct Rect { public int left, top, right, bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct Bar {
    public uint size; public IntPtr hwnd; public uint callback, edge; public Rect bounds; public IntPtr param;
  }
  [DllImport("user32.dll")] public static extern IntPtr FindWindow(string cls, IntPtr name);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point point);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int index);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(Point point);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr window, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr window, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr window);
  [DllImport("shell32.dll")] public static extern UIntPtr SHAppBarMessage(uint message, ref Bar data);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Rect bounds);
  [DllImport("user32.dll")] public static extern int GetClassName(IntPtr hwnd, System.Text.StringBuilder cls, int size);
  public static string Describe(IntPtr hwnd) {
    var name = new System.Text.StringBuilder(256);
    GetClassName(hwnd, name, 256);
    Rect r;
    GetWindowRect(hwnd, out r);
    return name.ToString() + " " + hwnd + " " + r.left + "," + r.top + "," + r.right + "," + r.bottom;
  }
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, int x, int y, uint data, UIntPtr extra);
  public static void Move(int x, int y) {
    mouse_event(0x8001, (int)((x + 0.5) * 65536 / GetSystemMetrics(0)),
      (int)((y + 0.5) * 65536 / GetSystemMetrics(1)), 0, UIntPtr.Zero);
  }
  public static int State(IntPtr hwnd, int value) {
    var data = new Bar {size = (uint)Marshal.SizeOf(typeof(Bar)), hwnd = hwnd, param = new IntPtr(value)};
    return (int)SHAppBarMessage(value < 0 ? 4u : 10u, ref data).ToUInt32();
  }
  public static IntPtr Root(int x, int y) {
    return GetAncestor(WindowFromPoint(new Point { x = x, y = y }), 2);
  }
}
'@
$bar = [HoverTest]::FindWindow('Shell_TrayWnd', [IntPtr]::Zero)
$original = New-Object HoverTest+Point
if ($bar -eq [IntPtr]::Zero -or ![HoverTest]::GetCursorPos([ref]$original)) {
  Write-Output 'SKIP No interactive Explorer desktop'
  exit 0
}
$hwnd = (Get-Process -Id $ProcessId).MainWindowHandle
if ($hwnd -eq [IntPtr]::Zero) { throw 'Main window not found' }
$x = [int]([HoverTest]::GetSystemMetrics(0) / 2)
$bottom = [HoverTest]::GetSystemMetrics(1) - 1
$previous = [HoverTest]::State($bar, -1)
try {
  if (![HoverTest]::SetCursorPos($x, 200)) { Write-Output 'SKIP No interactive pointer'; exit 0 }
  [HoverTest]::State($bar, ($previous -bor 1)) | Out-Null
  Start-Sleep -Milliseconds 1000
  [HoverTest]::ShowWindowAsync($hwnd, 3) | Out-Null
  [HoverTest]::SetForegroundWindow($hwnd) | Out-Null
  Start-Sleep -Milliseconds 1800
  if (([HoverTest]::State($bar, -1) -band 1) -eq 0 -or [HoverTest]::Root($x, ($bottom - 12)) -ne $hwnd) {
    Write-Output 'SKIP Desktop could not reproduce a hidden taskbar under a maximized app'
    exit 0
  }
  Write-Output ('MAXIMIZED ' + [HoverTest]::Describe($hwnd))
  # With the pointer away from the taskbar, the app must own the last
  # content rows. Explorer itself may reserve its own activation pixel.
  foreach ($offset in @(1, 2, 3, 4)) {
    $owner = [HoverTest]::Root($x, ($bottom - $offset))
    if ($owner -ne $hwnd -and $owner -ne $bar) { throw "Desktop exposed at bottom offset $offset" }
  }
  Write-Output 'PASS Maximized window covers bottom edge'
  foreach ($offset in @(90, 60, 30, 10, 5, 2, 1, 0)) {
    [HoverTest]::Move($x, ($bottom - $offset))
    Start-Sleep -Milliseconds 30
  }
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 100
    if ([HoverTest]::Root($x, ($bottom - 12)) -eq $bar) {
      Write-Output 'PASS Taskbar covers player on hover without click'
      exit 0
    }
  }
  $cursor = New-Object HoverTest+Point
  [HoverTest]::GetCursorPos([ref]$cursor) | Out-Null
  $details = @($hwnd,$bar,[HoverTest]::Root($x, $bottom),[HoverTest]::Root($x, ($bottom-12))) | ForEach-Object { [HoverTest]::Describe($_) }
  throw ("Hover failed at " + $cursor.x + "," + $cursor.y + " bottom=" + $bottom + " " + ($details -join ' | '))
} finally {
  [HoverTest]::State($bar, $previous) | Out-Null
  [HoverTest]::SetCursorPos($original.x, $original.y) | Out-Null
  [HoverTest]::ShowWindowAsync($hwnd, 9) | Out-Null
}
