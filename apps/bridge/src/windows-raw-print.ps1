# Hands a file to a Windows printer as it is, so that the driver does not redraw it.
param([Parameter(Mandatory)][string]$Printer, [Parameter(Mandatory)][string]$File)
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class RawPrinter {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DocInfo { public string Name; public string Output; public string Type; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool OpenPrinter(string name, out IntPtr handle, IntPtr defaults);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool ClosePrinter(IntPtr handle);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)] static extern int StartDocPrinter(IntPtr handle, int level, [In] DocInfo info);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool EndDocPrinter(IntPtr handle);
  [DllImport("winspool.drv", SetLastError = true)] static extern bool WritePrinter(IntPtr handle, byte[] data, int count, out int written);
  public static void Send(string printer, byte[] data) {
    IntPtr handle;
    if (!OpenPrinter(printer, out handle, IntPtr.Zero)) throw new Exception("No printer called " + printer);
    try {
      var info = new DocInfo { Name = "MubinFlow", Type = "RAW" };
      if (StartDocPrinter(handle, 1, info) == 0) throw new Exception("The spooler refused the page");
      int written;
      bool ok = WritePrinter(handle, data, data.Length, out written);
      EndDocPrinter(handle);
      if (!ok || written != data.Length) throw new Exception("The page was not written completely");
    } finally { ClosePrinter(handle); }
  }
}
"@
[RawPrinter]::Send($Printer, [System.IO.File]::ReadAllBytes($File))
