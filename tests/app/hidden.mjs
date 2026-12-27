// Runs Playwright in a hidden Windows session (a "window station") with its own screen, focus and clipboard, so
// tests don't disturb whoever is using the PC. It has no mouse or keyboard: the focus tests can't run in it.
// On GitHub they run as usual: nobody is using that PC, and its web views don't start in a hidden session.

import { spawn } from "node:child_process";

const playwright = [process.execPath, "node_modules/@playwright/test/cli.js", "test", ...process.argv.slice(2)];
const script = `$ErrorActionPreference='Stop'; Add-Type @'
using System; using System.ComponentModel; using System.Runtime.InteropServices; using System.Text;
public static class Hidden {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup {
    public int Size; public string None, Desktop, Title; public int X, Y, Width, Height, Columns, Rows, Fill, Flags;
    public short Show, None2; public IntPtr None3, In, Out, Error;
  }
  [StructLayout(LayoutKind.Sequential)] struct Started { public IntPtr Process, Thread; public int Id, ThreadId; }
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowStationW(string name, uint flags, uint access, IntPtr security);
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern IntPtr CreateDesktopW(string name, IntPtr none, IntPtr none2, uint flags, uint access, IntPtr security);
  [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool GetUserObjectInformationW(IntPtr station, int what, StringBuilder text, int size, out int needed);
  [DllImport("user32.dll", SetLastError = true)] static extern bool SetProcessWindowStation(IntPtr station);
  [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
  [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)] static extern bool CreateProcessW(string program, StringBuilder command, IntPtr none, IntPtr none2, bool inherit, uint flags, IntPtr variables, string folder, ref Startup how, out Started started);
  [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
  [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr process, uint time);
  [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out int code);
  static void Check(bool worked) { if (!worked) throw new Win32Exception(); }
  public static int Run(string command) {
    var mine = GetProcessWindowStation();
    var station = CreateWindowStationW(null, 0, 0x37F, IntPtr.Zero); // everything
    Check(station != IntPtr.Zero);
    Check(SetProcessWindowStation(station));
    var desktop = CreateDesktopW("tests", IntPtr.Zero, IntPtr.Zero, 0, 0x1FF, IntPtr.Zero); // everything
    var problem = new Win32Exception();
    SetProcessWindowStation(mine);
    if (desktop == IntPtr.Zero) throw problem;
    var name = new StringBuilder(256); int needed;
    Check(GetUserObjectInformationW(station, 2, name, 512, out needed));
    var how = new Startup { Desktop = name + "\\\\tests", Flags = 0x100, Out = GetStdHandle(-11), Error = GetStdHandle(-12) };
    how.Size = Marshal.SizeOf(typeof(Startup));
    Started started;
    Check(CreateProcessW(null, new StringBuilder(command), IntPtr.Zero, IntPtr.Zero, true, 0x08000000, IntPtr.Zero, null, ref how, out started)); // no console
    WaitForSingleObject(started.Process, 0xFFFFFFFF);
    int code; Check(GetExitCodeProcess(started.Process, out code));
    return code;
  }
}
'@; exit [Hidden]::Run($env:HIDDEN_COMMAND)`;

function hidden() {
  const command = playwright.map((part) => `"${part}"`).join(" ");
  const run = spawn("powershell", ["-NoProfile", "-Command", script], {
    env: { ...process.env, HIDDEN_COMMAND: command },
    stdio: ["ignore", "pipe", "pipe"], // a hidden program can't write to this console itself
  });
  run.stdout.pipe(process.stdout);
  run.stderr.pipe(process.stderr);
  return run;
}
const run = process.env.CI ? spawn(playwright[0], playwright.slice(1), { stdio: "inherit" }) : hidden();
run.once("exit", (code) => (process.exitCode = code ?? 1));
