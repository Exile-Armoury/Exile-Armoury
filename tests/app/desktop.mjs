// Real clicks and key presses, and which window has the keyboard. Playwright's own never leave the page.

import { execFileSync } from "node:child_process";

const setup = `$ErrorActionPreference='Stop'; Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text; using System.Threading;
public static class Desktop {
  public struct Area { public int Left, Top, Right, Bottom; }
  public struct Point { public int X, Y; }
  delegate bool Each(IntPtr window, IntPtr none);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each each, IntPtr none);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr window, StringBuilder text, int size);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr kind);
  [DllImport("user32.dll")] static extern void mouse_event(uint what, int x, int y, uint data, IntPtr extra);
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint what, IntPtr extra);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr window, IntPtr after, int x, int y, int w, int h, uint flags);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Point at);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, uint which);
  [DllImport("user32.dll")] static extern int GetWindowLongW(IntPtr window, int what);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr window, out Area area);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out Point at);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr window, out Area area);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr window, ref Point at);
  [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr window);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr window);
  static Desktop() { SetProcessDpiAwarenessContext(new IntPtr(-4)); } // real pixels
  public static IntPtr Find(uint app, string title) {
    var found = IntPtr.Zero;
    EnumWindows((window, none) => {
      uint id; GetWindowThreadProcessId(window, out id);
      var text = new StringBuilder(200); GetWindowTextW(window, text, 200);
      if (id == app && text.ToString() == title) found = window;
      return found == IntPtr.Zero;
    }, IntPtr.Zero);
    return found;
  }
  // Without the edge that can't be seen. The size is in CSS pixels, like the app saves it.
  public static string Place(IntPtr window) {
    Area area; GetClientRect(window, out area);
    var at = new Point(); ClientToScreen(window, ref at);
    var scale = GetDpiForWindow(window) / 96.0;
    return string.Format(System.Globalization.CultureInfo.InvariantCulture, "[{0},{1},{2},{3}]", at.X, at.Y, Math.Round(area.Right / scale, 2), Math.Round(area.Bottom / scale, 2));
  }
  // IsWindowVisible always says no in the hidden session.
  public static bool IsShown(IntPtr window) { return (GetWindowLongW(window, -16) & 0x10000000) != 0; }
  public static void Move(IntPtr window, int x, int y, int w, int h) { SetWindowPos(window, IntPtr.Zero, x, y, w, h, 0x14); }
  static string Title(IntPtr window) { var text = new StringBuilder(200); GetWindowTextW(window, text, 200); return text.ToString(); }
  // Another program's window can be in front, and must never get the click.
  public static void Click(IntPtr window, int x, int y) {
    Area area; GetWindowRect(window, out area);
    var at = new Point { X = area.Left + x, Y = area.Top + y };
    SetWindowPos(window, new IntPtr(-1), 0, 0, 0, 0, 0x13); // in front, without the keyboard
    SetCursorPos(at.X, at.Y); Thread.Sleep(150);
    var hit = GetAncestor(WindowFromPoint(at), 2);
    if (hit != window) throw new Exception("Another window is in the way: '" + Title(hit) + "'");
    mouse_event(2, 0, 0, 0, IntPtr.Zero); Thread.Sleep(40); mouse_event(4, 0, 0, 0, IntPtr.Zero);
  }
  public static void Press(IntPtr window, byte key) {
    if (GetForegroundWindow() != window) throw new Exception("Another window has the keyboard");
    keybd_event(key, 0, 0, IntPtr.Zero); Thread.Sleep(40); keybd_event(key, 0, 2, IntPtr.Zero); }
}
'@;`;
const run = (script) =>
  execFileSync("powershell", ["-NoProfile", "-Command", `${setup} ${script}`], { encoding: "utf8" }).trim();

/** The windows of one copy of the app, by the titles in tauri.conf.json. */
export function desktop(app) {
  const find = (title) => `$w=[Desktop]::Find(${app},'${title}');`;
  return {
    isShown: (title) => run(`${find(title)} [Desktop]::IsShown($w)`) === "True",
    hasKeyboard: (title) => run(`${find(title)} [Desktop]::GetForegroundWindow() -eq $w`) === "True",
    isMaximized: (title) => run(`${find(title)} [Desktop]::IsZoomed($w)`) === "True",
    /** Its x, y, width and height. */
    place: (title) => JSON.parse(run(`${find(title)} [Desktop]::Place($w)`)),
    move: (title, x, y, width, height) => run(`${find(title)} [Desktop]::Move($w,${x},${y},${width},${height})`),
    /** Clicks a place in a window, in real pixels from its corner. */
    click: (title, x, y) => run(`${find(title)} [Desktop]::Click($w,${Math.round(x)},${Math.round(y)})`),
    pressEsc: (title) => run(`${find(title)} [Desktop]::Press($w,27)`),
    pressEnter: (title) => run(`${find(title)} [Desktop]::Press($w,13)`),
  };
}

/** Where the player's pointer is, to put it back later. */
export const pointer = () =>
  run('$p=New-Object Desktop+Point; [void][Desktop]::GetCursorPos([ref]$p); "$($p.X),$($p.Y)"');
export const movePointer = (at) => run(`[void][Desktop]::SetCursorPos(${at})`);

/** The middle of something on a page, in real pixels. */
export const middleOf = (locator) =>
  locator.evaluate((node) => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return [(x + width / 2) * devicePixelRatio, (y + height / 2) * devicePixelRatio];
  });
