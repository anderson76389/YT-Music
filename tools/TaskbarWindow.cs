using System;
using System.Runtime.InteropServices;

// Apply Explorer's fullscreen-detection override only to the caller's window.
internal static class TaskbarWindow {
    private const string Property = "NonRudeHWND";

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool SetProp(IntPtr window, string name, IntPtr value);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetProp(IntPtr window, string name);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr RemoveProp(IntPtr window, string name);

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)]
    private struct MonitorInfo { public int Size; public Rect Screen, Work; public uint Flags; }
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr window, uint flags);
    [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
    [DllImport("user32.dll")] private static extern bool GetWindowRect(IntPtr window, out Rect bounds);
    [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr window, IntPtr after,
        int x, int y, int width, int height, uint flags);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")] private static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("shell32.dll")] private static extern UIntPtr SHAppBarMessage(uint message, ref AppBarData data);
    [StructLayout(LayoutKind.Sequential)]
    private struct AppBarData {
        public int Size;
        public IntPtr Window;
        public uint Callback, Edge;
        public Rect Bounds;
        public IntPtr Param;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr FindWindow(string name, IntPtr title);

    private static int FitAboveTaskbar(IntPtr window) {
        if (IsIconic(window) || GetProp(window, Property) == IntPtr.Zero) return 0;
        var monitor = new MonitorInfo { Size = Marshal.SizeOf(typeof(MonitorInfo)) };
        Rect bounds;
        if (!GetMonitorInfo(MonitorFromWindow(window, 2), ref monitor) ||
            !GetWindowRect(window, out bounds)) return 5;
        var screen = monitor.Screen;
        if (bounds.Left > screen.Left + 1 || bounds.Right < screen.Right - 1 ||
            bounds.Top > screen.Top + 1 || bounds.Bottom < screen.Bottom) return 0;
        var bar = new AppBarData { Size = Marshal.SizeOf(typeof(AppBarData)), Edge = 3, Bounds = screen };
        // ABM_GETAUTOHIDEBAREX for the bottom edge of this monitor only.
        if (SHAppBarMessage(11, ref bar) == UIntPtr.Zero) {
            // Some Explorer versions only expose the primary taskbar via ABM_GETSTATE.
            var tray = FindWindow("Shell_TrayWnd", IntPtr.Zero);
            Rect trayRect;
            if (tray == IntPtr.Zero || !GetWindowRect(tray, out trayRect) ||
                trayRect.Left != screen.Left || trayRect.Right != screen.Right ||
                trayRect.Bottom < screen.Bottom || trayRect.Top < screen.Top + (screen.Bottom - screen.Top) / 2 ||
                (SHAppBarMessage(4, ref bar).ToUInt64() & 1) == 0) return 0;
        }
        // SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER.
        // Leave the actual physical edge to Explorer, even with invisible borders.
        return SetWindowPos(window, IntPtr.Zero, 0, 0, bounds.Right - bounds.Left,
            screen.Bottom - bounds.Top - 2, 0x216) ? 0 : 6;
    }

    private static int Main(string[] args) {
        long handle;
        uint owner, expected;
        if (args.Length != 3 || !long.TryParse(args[0], out handle) ||
            !uint.TryParse(args[1], out expected)) return 1;
        var window = new IntPtr(handle);
        if (GetWindowThreadProcessId(window, out owner) == 0 || owner != expected) return 2;
        if (args[2] == "fit") {
            try { SetProcessDpiAwarenessContext(new IntPtr(-4)); }
            catch (EntryPointNotFoundException) { return 0; }
            return FitAboveTaskbar(window);
        }
        if (args[2] == "windowed") {
            if (!SetProp(window, Property, new IntPtr(1))) return 3;
            return GetProp(window, Property) == new IntPtr(1) ? 0 : 4;
        }
        if (args[2] != "fullscreen") return 1;
        RemoveProp(window, Property);
        return GetProp(window, Property) == IntPtr.Zero ? 0 : 4;
    }
}
