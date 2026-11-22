[CmdletBinding(DefaultParameterSetName = "Process")]
param(
    [Parameter(Mandatory = $true, ParameterSetName = "Process")][int]$ProcessId,
    [Parameter(Mandatory = $true, ParameterSetName = "Window")][string]$WindowHandle
)

$ErrorActionPreference = "Stop"
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

public static class TaskbarProperties {
    [StructLayout(LayoutKind.Sequential, Pack = 4)]
    private struct PropertyKey {
        public Guid Format;
        public uint Id;
    }

    [StructLayout(LayoutKind.Explicit, Size = 24)]
    private struct PropertyValue {}

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99")]
    [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    private interface IPropertyStore {
        uint GetCount();
        PropertyKey GetAt(uint index);
        void GetValue(ref PropertyKey key, out PropertyValue value);
    }

    [DllImport("shell32.dll", PreserveSig = false)]
    private static extern IPropertyStore SHGetPropertyStoreForWindow(IntPtr window, ref Guid iid);

    [DllImport("propsys.dll", PreserveSig = false)]
    [return: MarshalAs(UnmanagedType.LPWStr)]
    private static extern string PropVariantToStringAlloc(ref PropertyValue value);

    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PropertyValue value);

    public static string Read(IntPtr window, uint id) {
        var iid = typeof(IPropertyStore).GUID;
        var store = SHGetPropertyStoreForWindow(window, ref iid);
        var key = new PropertyKey { Format = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), Id = id };
        try {
            PropertyValue value;
            store.GetValue(ref key, out value);
            try { return PropVariantToStringAlloc(ref value); }
            finally { PropVariantClear(ref value); }
        } finally { Marshal.ReleaseComObject(store); }
    }
}
'@

$window = if ($PSCmdlet.ParameterSetName -eq "Window") {
    [IntPtr]([Convert]::ToInt64($WindowHandle, 16))
} else {
    (Get-Process -Id $ProcessId).MainWindowHandle
}
if ($window -eq [IntPtr]::Zero) { throw "The test window is unavailable." }
@{
    appId = [TaskbarProperties]::Read($window, 5)
    icon = [TaskbarProperties]::Read($window, 3)
    command = [TaskbarProperties]::Read($window, 2)
    name = [TaskbarProperties]::Read($window, 4)
} | ConvertTo-Json -Compress
