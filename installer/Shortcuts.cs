using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Text;

// IShellLinkW preserves characters outside the current Windows ANSI code page.
// The unused slots keep the vtable order defined by ShObjIdl_core.h.
public static class SidebarShortcuts {
    [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
    private class ShellLink {}

    [ComImport, Guid("000214F9-0000-0000-C000-000000000046")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IShellLinkW {
        void GetPath([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder path, int size, IntPtr data, uint flags);
        void GetIDList();
        void SetIDList();
        void GetDescription();
        void SetDescription();
        void GetWorkingDirectory();
        void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string folder);
        void GetArguments([Out, MarshalAs(UnmanagedType.LPWStr)] StringBuilder args, int size);
        void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string args);
        void GetHotkey();
        void SetHotkey();
        void GetShowCmd();
        void SetShowCmd();
        void GetIconLocation();
        void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string icon, int index);
        void SetRelativePath();
        void Resolve();
        void SetPath([MarshalAs(UnmanagedType.LPWStr)] string path);
    }

    public static string[] Read(string file) {
        var link = (IShellLinkW)new ShellLink();
        try {
            ((IPersistFile)link).Load(file, 0);
            var target = new StringBuilder(32768);
            var args = new StringBuilder(32768);
            link.GetPath(target, target.Capacity, IntPtr.Zero, 0);
            link.GetArguments(args, args.Capacity);
            return new string[] {target.ToString(), args.ToString()};
        } finally { Marshal.FinalReleaseComObject(link); }
    }

    public static void Write(string file, string target, string args, string icon) {
        var link = (IShellLinkW)new ShellLink();
        try {
            var storage = (IPersistFile)link;
            if (File.Exists(file)) storage.Load(file, 0);
            link.SetPath(target);
            link.SetArguments(args ?? "");
            link.SetWorkingDirectory(Path.GetDirectoryName(target));
            link.SetIconLocation(icon, 0);
            storage.Save(file, true);
        } finally { Marshal.FinalReleaseComObject(link); }
    }
}
