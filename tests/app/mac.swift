// What the Mac tests need from the system: a full screen app that stands in for the game, real key
// presses and clicks, and which windows are on screen. mac.spec.mjs builds and runs it.

import AppKit

setvbuf(stdout, nil, _IOLBF, 0)
let arguments = Array(CommandLine.arguments.dropFirst())
let numbers = arguments.dropFirst().compactMap { Double($0) }

/// Says what happens to it, one line each.
final class Game: NSObject, NSApplicationDelegate, NSWindowDelegate {
  var window: NSWindow?

  func applicationDidFinishLaunching(_ notification: Notification) {
    let window = NSWindow(
      contentRect: NSRect(x: 100, y: 100, width: 800, height: 600),
      styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: false)
    window.backgroundColor = .darkGray
    window.collectionBehavior = [.fullScreenPrimary]
    window.delegate = self
    self.window = window
    NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
      print("key \(event.keyCode)")
      return nil
    }
    NSApp.activate(ignoringOtherApps: true)
    window.makeKeyAndOrderFront(nil)
    window.toggleFullScreen(nil)
  }

  func windowDidEnterFullScreen(_ notification: Notification) { print("ready") }
  func windowDidFailToEnterFullScreen(_ window: NSWindow) { print("not full screen") }
  func windowDidResignKey(_ notification: Notification) { print("lost the keyboard") }
  func applicationDidResignActive(_ notification: Notification) { print("inactive") }
}

func post(_ event: CGEvent?) {
  event?.post(tap: .cghidEventTap)
  usleep(60_000)
}

switch arguments.first {
case "game":
  let game = Game()
  NSApplication.shared.setActivationPolicy(.regular)
  NSApplication.shared.delegate = game
  NSApplication.shared.run()

case "press":
  let key = CGKeyCode(numbers[0])
  post(CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: true))
  post(CGEvent(keyboardEventSource: nil, virtualKey: key, keyDown: false))

case "move", "click":
  let at = CGPoint(x: numbers[0], y: numbers[1])
  let types: [CGEventType] =
    arguments[0] == "move" ? [.mouseMoved] : [.mouseMoved, .leftMouseDown, .leftMouseUp]
  for type in types {
    post(CGEvent(mouseEventSource: nil, mouseType: type, mouseCursorPosition: at, mouseButton: .left))
  }

// The windows of one program that are on screen, as JSON.
case "windows":
  let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]]
  let own = (all ?? []).filter { ($0[kCGWindowOwnerPID as String] as? Int) == Int(numbers[0]) }
  let found = own.map { window -> [String: Any] in
    let area = window[kCGWindowBounds as String] as? [String: Double] ?? [:]
    return [
      "layer": window[kCGWindowLayer as String] as? Int ?? 0,
      "x": area["X"] ?? 0, "y": area["Y"] ?? 0,
      "width": area["Width"] ?? 0, "height": area["Height"] ?? 0,
    ]
  }
  print(String(data: try JSONSerialization.data(withJSONObject: found), encoding: .utf8)!)

case "can-press":
  print(CGPreflightPostEventAccess())

default:
  exit(1)
}
