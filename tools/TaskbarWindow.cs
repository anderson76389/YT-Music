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

    private static int Main(string[] args) {
        long handle;
        uint owner, expected;
        if (args.Length != 3 || !long.TryParse(args[0], out handle) ||
            !uint.TryParse(args[1], out expected)) return 1;
        var window = new IntPtr(handle);
        if (GetWindowThreadProcessId(window, out owner) == 0 || owner != expected) return 2;
        if (args[2] == "windowed") {
            if (!SetProp(window, Property, new IntPtr(1))) return 3;
            return GetProp(window, Property) == new IntPtr(1) ? 0 : 4;
        }
        if (args[2] != "fullscreen") return 1;
        RemoveProp(window, Property);
        return GetProp(window, Property) == IntPtr.Zero ? 0 : 4;
    }
}
