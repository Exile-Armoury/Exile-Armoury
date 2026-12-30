//! What `windows.rs` does, on a Mac: the same functions, with the same rules about the game. Only the
//! tray's menu isn't here: see `menubar.rs`.
//! The only permission it may need is to read the clipboard, which newer versions of macOS ask about.
//!
//! AppKit's windows only work on the main thread, so anything about them goes through `on_main`.
//! Places on screen are in points, from the bottom left of the main screen. The rest of the app only
//! passes them back here.

use objc2::rc::{autoreleasepool, Retained};
use objc2::{define_class, msg_send, AnyThread, MainThreadMarker, MainThreadOnly};
use objc2_app_kit::{
    NSApplication, NSApplicationActivationOptions, NSBackingStoreType, NSColor, NSEvent, NSPanel,
    NSPasteboard, NSPopUpMenuWindowLevel, NSResponder, NSRunningApplication, NSScreen,
    NSTrackingArea, NSTrackingAreaOptions, NSView, NSWindow, NSWindowAnimationBehavior,
    NSWindowCollectionBehavior, NSWindowStyleMask, NSWorkspace,
};
use objc2_foundation::{NSObject, NSPoint, NSRect, NSSize};
use std::cell::OnceCell;
use std::ffi::c_void;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::ptr::null_mut;
use std::sync::atomic::{AtomicBool, Ordering::SeqCst};
use std::sync::{mpsc, OnceLock};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Manager, WebviewWindow};

const CURSOR_GAP: f64 = 24.0;
/// The game's bundle identifier.
const GAME: &str = "com.GGG.PathOfExile2";
/// How often to see whether a copy is complete, and how many times at most.
const COPY_POLL: Duration = Duration::from_millis(50);
const COPY_CHECKS: usize = 20;
/// How often to see whether a window has left full screen, and how many times at most.
const LEAVE_POLL: Duration = Duration::from_millis(50);
const LEAVE_CHECKS: usize = 100;

static APP: OnceLock<AppHandle> = OnceLock::new();
/// Whether the overlay may have the keyboard.
static MAY_TYPE: AtomicBool = AtomicBool::new(false);
/// Whether the main window is to be hidden once it has left full screen.
static HIDE_LATER: AtomicBool = AtomicBool::new(false);

/// Runs something on the main thread, and waits for it. `None` if the app is closing.
fn on_main<T: Send + 'static>(
    app: &AppHandle,
    run: impl FnOnce(MainThreadMarker) -> T + Send + 'static,
) -> Option<T> {
    if let Some(main) = MainThreadMarker::new() {
        return Some(run(main));
    }
    let (tell, told) = mpsc::channel();
    app.run_on_main_thread(move || {
        if let Some(main) = MainThreadMarker::new() {
            let _ = tell.send(run(main));
        }
    })
    .ok()?;
    told.recv().ok()
}

fn with_window<T: Send + 'static>(
    window: &WebviewWindow,
    run: impl FnOnce(&NSWindow, MainThreadMarker) -> T + Send + 'static,
) -> Option<T> {
    let asked = window.clone();
    on_main(window.app_handle(), move |main| {
        let window = if asked.label() == "popup" {
            Retained::into_super(Retained::into_super(overlay(&asked, main)?))
        } else {
            own_window(&asked)?
        };
        Some(run(&window, main))
    })
    .flatten()
}

/// The window Tauri made. Only on the main thread.
fn own_window(window: &WebviewWindow) -> Option<Retained<NSWindow>> {
    let found = window.ns_window().ok()?.cast::<NSWindow>();
    unsafe { Retained::retain(found) }
}

define_class!(
    /// The overlay's window. Clicking an ordinary window makes its app the active one, and would
    /// leave the game. Only a panel can be clicked without that, and Tauri doesn't make them.
    #[unsafe(super(NSPanel, NSWindow, NSResponder, NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "ExileArmouryOverlay"]
    struct Overlay;

    impl Overlay {
        #[unsafe(method(canBecomeKeyWindow))]
        fn can_become_key(&self) -> bool {
            MAY_TYPE.load(SeqCst)
        }

        /// Safari's engine ignores the pointer in a page whose window hasn't the keyboard, so this
        /// always says it has. Ask `has_keyboard` instead.
        #[unsafe(method(isKeyWindow))]
        fn is_key(&self) -> bool {
            true
        }
    }
);

impl Overlay {
    fn has_keyboard(&self) -> bool {
        unsafe { msg_send![super(self), isKeyWindow] }
    }
}

thread_local! {
    static OVERLAY: OnceCell<Retained<Overlay>> = const { OnceCell::new() };
}

/// Moves the overlay's page from Tauri's window to a panel, the first time.
fn overlay(window: &WebviewWindow, main: MainThreadMarker) -> Option<Retained<Overlay>> {
    if let Some(made) = made_overlay() {
        return Some(made);
    }
    let _ = APP.set(window.app_handle().clone());
    let old = own_window(window)?;
    let page = old.contentView()?;
    let panel = Overlay::alloc(main).set_ivars(());
    // It has to be this kind from the start: macOS can ignore a later change.
    let panel: Retained<Overlay> = unsafe {
        msg_send![
            super(panel),
            initWithContentRect: old.frame(),
            styleMask: NSWindowStyleMask::Borderless | NSWindowStyleMask::NonactivatingPanel,
            backing: NSBackingStoreType::Buffered,
            defer: false,
        ]
    };
    unsafe { panel.setReleasedWhenClosed(false) };
    panel.setHidesOnDeactivate(false); // this app is hardly ever the active one
    panel.setLevel(NSPopUpMenuWindowLevel);
    panel.setCollectionBehavior(
        NSWindowCollectionBehavior::CanJoinAllSpaces // a full screen game has its own
            | NSWindowCollectionBehavior::FullScreenAuxiliary
            | NSWindowCollectionBehavior::Stationary
            | NSWindowCollectionBehavior::IgnoresCycle,
    );
    panel.setAnimationBehavior(NSWindowAnimationBehavior::None);
    panel.setAcceptsMouseMovedEvents(true);
    panel.setOpaque(false);
    panel.setBackgroundColor(Some(&NSColor::clearColor()));
    panel.setHasShadow(false);
    old.setContentView(Some(&NSView::new(main))); // Tauri expects its window to have one
    panel.setContentView(Some(&page));
    follow_pointer(&page);
    OVERLAY.with(|made| made.set(panel.clone()).ok());
    Some(panel)
}

/// Safari's engine only asks to hear about the pointer while its window has the keyboard. This asks
/// for the same thing, for all the time.
fn follow_pointer(view: &NSView) {
    let moves = NSTrackingAreaOptions::MouseMoved;
    for area in view.trackingAreas() {
        if !area.options().contains(moves) {
            continue;
        }
        let options = moves
            | NSTrackingAreaOptions::MouseEnteredAndExited
            | NSTrackingAreaOptions::ActiveAlways
            | NSTrackingAreaOptions::InVisibleRect;
        let always = unsafe {
            NSTrackingArea::initWithRect_options_owner_userInfo(
                NSTrackingArea::alloc(),
                view.bounds(),
                options,
                area.owner().as_deref(),
                None,
            )
        };
        view.addTrackingArea(&always);
    }
    for inner in view.subviews() {
        follow_pointer(&inner);
    }
}

/// `None` away from the main thread too.
fn made_overlay() -> Option<Retained<Overlay>> {
    OVERLAY.with(|made| made.get().cloned())
}

pub fn show_quietly(window: &WebviewWindow) {
    with_window(window, |window, _| {
        if window.isMiniaturized() {
            window.deminiaturize(None);
        }
        window.orderFrontRegardless();
    });
}

/// What a double-click on the title bar does: as large as fits, but not full screen.
pub fn maximize(window: &WebviewWindow) {
    with_window(window, |window, _| {
        if !window.isZoomed() {
            window.zoom(None);
        }
    });
}

/// Shows a window in front of the others and gives it the keyboard. Only for when the player
/// asks for it.
pub fn open(window: &WebviewWindow) {
    HIDE_LATER.store(false, SeqCst);
    with_window(window, |window, main| {
        if window.isMiniaturized() {
            window.deminiaturize(None);
        }
        come_forward(main);
        window.makeKeyAndOrderFront(None);
    });
}

#[allow(deprecated)] // the new one needs macOS 14, and the game runs on 13
fn come_forward(main: MainThreadMarker) {
    NSApplication::sharedApplication(main).activateIgnoringOtherApps(true);
}

/// A full screen window has a screen of its own, which would stay behind, black. So it leaves that first.
pub fn hide(window: &WebviewWindow) {
    if !window.is_fullscreen().unwrap_or_default() {
        with_window(window, |window, _| window.orderOut(None));
        return;
    }
    if HIDE_LATER.swap(true, SeqCst) {
        return; // it is already leaving
    }
    with_window(window, |window, _| window.toggleFullScreen(None));
    let window = window.clone();
    thread::spawn(move || {
        for _ in 0..LEAVE_CHECKS {
            thread::sleep(LEAVE_POLL);
            if !HIDE_LATER.load(SeqCst) {
                return; // opened again since
            }
            if !window.is_fullscreen().unwrap_or(true) {
                with_window(&window, |window, _| window.orderOut(None));
                break;
            }
        }
        HIDE_LATER.store(false, SeqCst);
    });
}

/// Whether it has the keyboard. The overlay can while the game is still the active app.
pub fn is_active(window: &WebviewWindow) -> bool {
    let is_overlay = window.label() == "popup";
    with_window(window, move |window, _| match made_overlay() {
        Some(overlay) if is_overlay => overlay.has_keyboard(),
        _ => window.isKeyWindow(),
    })
    .unwrap_or_default()
}

/// The active app. On a Mac, the keyboard goes back to an app rather than to one of its windows.
pub fn active_window() -> isize {
    active_app().map_or(0, |app| app.processIdentifier() as isize)
}

fn active_app() -> Option<Retained<NSRunningApplication>> {
    NSWorkspace::sharedWorkspace().frontmostApplication()
}

/// Whether a click can give the overlay the keyboard. It normally can't, so the game keeps it.
pub fn let_clicks_activate(_overlay: &WebviewWindow, allowed: bool) {
    MAY_TYPE.store(allowed, SeqCst);
}

/// Gives the keyboard back to an app.
pub fn activate(app: isize) {
    let Some(handle) = APP.get() else { return };
    on_main(handle, move |_| {
        MAY_TYPE.store(false, SeqCst);
        if let Some(overlay) = made_overlay().filter(|o| o.has_keyboard()) {
            // A window only gives up the keyboard by closing. The active app's own then gets it.
            overlay.orderOut(None);
            overlay.orderFrontRegardless();
        }
        if active_window() != app {
            let app = NSRunningApplication::runningApplicationWithProcessIdentifier(app as i32);
            if let Some(app) = app {
                app.activateWithOptions(NSApplicationActivationOptions::empty());
            }
        }
    });
}

/// Gives the overlay the keyboard, if a click didn't already.
pub fn take_keyboard(window: &WebviewWindow) {
    MAY_TYPE.store(true, SeqCst);
    with_window(window, |window, _| window.makeKeyWindow());
}

/// Opens a web address in the default browser. Never pass it anything but a full https address:
/// macOS would open a file or program instead.
pub fn open_in_browser(address: &str) -> bool {
    address.starts_with("https://") && run_open(Command::new("/usr/bin/open").arg(address))
}

/// Shows a folder in Finder.
pub fn open_folder(folder: &Path) -> bool {
    folder.is_dir()
        && run_open(
            Command::new("/usr/bin/open")
                .args(["-a", "Finder"])
                .arg(folder),
        )
}

fn run_open(command: &mut Command) -> bool {
    command.status().is_ok_and(|status| status.success())
}

/// The player's Documents folder, which may be in iCloud.
pub fn documents() -> Option<PathBuf> {
    std::env::home_dir().map(|home| home.join("Documents"))
}

/// Whether macOS runs a temporary copy of the app, which can't be changed and is gone later. It does
/// that with a downloaded app until the player moves it.
pub fn is_temporary_copy() -> bool {
    std::env::current_exe().is_ok_and(|program| is_temporary(&program))
}

fn is_temporary(program: &Path) -> bool {
    program.iter().any(|part| part == "AppTranslocation")
}

/// Where each program has a folder for its settings.
pub fn settings_folder() -> PathBuf {
    let home = std::env::home_dir().unwrap_or_default();
    home.join("Library").join("Application Support")
}

/// Changes whenever something is copied, in any program. Doesn't read what it is.
pub fn clipboard_changes() -> isize {
    NSPasteboard::generalPasteboard().changeCount()
}

/// A program empties the clipboard before it puts something there, and macOS already counts that.
/// This only asks what kind of thing is there, and doesn't read it.
pub fn wait_for_copy() {
    for _ in 0..COPY_CHECKS {
        thread::sleep(COPY_POLL);
        let kinds = autoreleasepool(|_| NSPasteboard::generalPasteboard().types());
        if kinds.is_some_and(|kinds| kinds.count() > 0) {
            break;
        }
    }
}

/// Whether PoE 2 is the active app. Its windows' titles would need a permission to read.
pub fn game_is_active() -> bool {
    let id = active_app().and_then(|app| app.bundleIdentifier());
    id.is_some_and(|id| id.to_string() == GAME)
}

pub fn cursor() -> (i32, i32) {
    whole(NSEvent::mouseLocation())
}

/// Never rounds to a point on the next screen.
fn whole(NSPoint { x, y }: NSPoint) -> (i32, i32) {
    (x.floor() as i32, y.ceil() as i32)
}

/// The few parts of macOS that the libraries here don't have.
mod ffi {
    use std::ffi::c_void;

    #[repr(C)]
    pub struct HotKeyId {
        pub signature: u32,
        pub id: u32,
    }
    #[repr(C)]
    pub struct EventType {
        pub class: u32,
        pub kind: u32,
    }
    pub type Handler = extern "C" fn(*mut c_void, *mut c_void, *mut c_void) -> i32;

    #[link(name = "Carbon", kind = "framework")]
    extern "C" {
        pub fn GetApplicationEventTarget() -> *mut c_void;
        pub fn GetEventKind(event: *mut c_void) -> u32;
        pub fn InstallEventHandler(
            target: *mut c_void,
            handler: Handler,
            count: usize,
            types: *const EventType,
            data: *mut c_void,
            installed: *mut *mut c_void,
        ) -> i32;
        pub fn RegisterEventHotKey(
            key: u32,
            modifiers: u32,
            id: HotKeyId,
            target: *mut c_void,
            options: u32,
            hot_key: *mut *mut c_void,
        ) -> i32;
        pub fn UnregisterEventHotKey(hot_key: *mut c_void) -> i32;
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        /// How many events of one kind there were since the user logged in.
        pub fn CGEventSourceCounterForEventType(source: i32, kind: u32) -> u32;
    }
}

const ESC: u32 = 53;
const SIGNATURE: u32 = u32::from_be_bytes(*b"ExAr");
const KEYBOARD: u32 = u32::from_be_bytes(*b"keyb");
const HOT_KEY_PRESSED: u32 = 5;
const HOT_KEY_RELEASED: u32 = 6;
const ANY_SOURCE: i32 = 0;
const LEFT_MOUSE_DOWN: u32 = 1;
const RIGHT_MOUSE_DOWN: u32 = 3;

static ESC_PRESSED: AtomicBool = AtomicBool::new(false);
static ESC_DOWN: AtomicBool = AtomicBool::new(false);

extern "C" fn on_hot_key(_: *mut c_void, event: *mut c_void, _: *mut c_void) -> i32 {
    let pressed = unsafe { ffi::GetEventKind(event) } == HOT_KEY_PRESSED;
    ESC_DOWN.store(pressed, SeqCst);
    if pressed {
        ESC_PRESSED.store(true, SeqCst);
    }
    0
}

/// Listens for the hot key below, from the first time it is needed.
fn listen_for_esc() -> bool {
    static LISTENING: OnceLock<bool> = OnceLock::new();
    *LISTENING.get_or_init(|| {
        let types = [HOT_KEY_PRESSED, HOT_KEY_RELEASED].map(|kind| ffi::EventType {
            class: KEYBOARD,
            kind,
        });
        let target = unsafe { ffi::GetApplicationEventTarget() };
        let (count, types) = (types.len(), types.as_ptr());
        let none = null_mut();
        unsafe { ffi::InstallEventHandler(target, on_hot_key, count, types, none, null_mut()) == 0 }
    })
}

/// Keeps Esc for this app until dropped, so the game doesn't act on it. The game stays the
/// active app.
pub struct ClaimedEsc(usize);

impl ClaimedEsc {
    /// `None` if our last popup still has the key.
    pub fn new() -> Option<Self> {
        on_main(APP.get()?, |_| {
            if !listen_for_esc() {
                return None;
            }
            ESC_PRESSED.store(false, SeqCst);
            ESC_DOWN.store(false, SeqCst);
            let id = ffi::HotKeyId {
                signature: SIGNATURE,
                id: 1,
            };
            let mut hot_key = null_mut();
            let result = unsafe {
                let target = ffi::GetApplicationEventTarget();
                ffi::RegisterEventHotKey(ESC, 0, id, target, 0, &mut hot_key)
            };
            (result == 0).then_some(Self(hot_key as usize))
        })
        .flatten()
    }

    /// Whether it was pressed since the last call.
    pub fn pressed(&self) -> bool {
        ESC_PRESSED.swap(false, SeqCst)
    }
}

impl Drop for ClaimedEsc {
    fn drop(&mut self) {
        let hot_key = self.0;
        if let Some(app) = APP.get() {
            on_main(app, move |_| unsafe {
                ffi::UnregisterEventHotKey(hot_key as *mut c_void)
            });
        }
    }
}

/// Notices presses of one mouse button, without blocking them. macOS only counts them: it needs no
/// permission, and doesn't say where they were.
pub struct Button {
    /// `None` for Esc. Seeing that without claiming it could need a permission.
    kind: Option<u32>,
    seen: u32,
}

impl Button {
    fn new(kind: Option<u32>) -> Self {
        let mut button = Self { kind, seen: 0 };
        button.pressed(); // clears any press from before now
        button
    }

    pub fn esc() -> Self {
        Self::new(None)
    }

    /// Only for Esc, while it is claimed.
    pub fn is_down(&self) -> bool {
        ESC_DOWN.load(SeqCst)
    }

    pub fn mouse() -> [Self; 2] {
        [LEFT_MOUSE_DOWN, RIGHT_MOUSE_DOWN].map(|kind| Self::new(Some(kind)))
    }

    /// Whether it was pressed since the last call.
    pub fn pressed(&mut self) -> bool {
        let Some(kind) = self.kind else { return false };
        let count = unsafe { ffi::CGEventSourceCounterForEventType(ANY_SOURCE, kind) };
        std::mem::replace(&mut self.seen, count) != count
    }
}

/// The pointer's height is that of the top of its pixel, so the top edge counts and the bottom one doesn't.
fn contains(area: NSRect, point: NSPoint) -> bool {
    let (left, bottom) = (area.origin.x, area.origin.y);
    (left..left + area.size.width).contains(&point.x)
        && point.y > bottom
        && point.y <= bottom + area.size.height
}

pub fn cursor_on(window: &WebviewWindow) -> bool {
    let area = with_window(window, |window, _| window.frame());
    area.is_some_and(|area| contains(area, NSEvent::mouseLocation()))
}

/// The part of the screen at a point that isn't the menu bar or the Dock.
fn work_area(at: (i32, i32), main: MainThreadMarker) -> Option<NSRect> {
    let at = NSPoint::new(at.0 as f64, at.1 as f64);
    let screens = NSScreen::screens(main);
    let screen = screens.iter().find(|s| contains(s.frame(), at));
    let screen = screen.or_else(|| NSScreen::mainScreen(main))?;
    Some(screen.visibleFrame())
}

/// Where the overlay goes in `area`, and whether it is to the left of the pointer.
fn place(area: NSRect, cursor: (i32, i32), width: f64, height: f64) -> (NSRect, bool) {
    let (cx, cy) = (cursor.0 as f64, cursor.1 as f64);
    let (left, bottom) = (area.origin.x, area.origin.y);
    let (right, top) = (left + area.size.width, bottom + area.size.height);
    let w = width.ceil();
    let h = height.ceil().min(top - bottom);
    let mut x = cx + CURSOR_GAP;
    let flipped = x + w > right;
    if flipped {
        x = cx - CURSOR_GAP - w;
    }
    let y = (cy - CURSOR_GAP - h).max(bottom).min(top - h);
    let origin = NSPoint::new(x.max(left), y);
    (NSRect::new(origin, NSSize::new(w, h)), flipped)
}

/// Shows the popup next to `cursor`, kept inside that screen. Size is in CSS pixels, which are
/// points on a Mac.
pub fn show_popup(app: &AppHandle, cursor: (i32, i32), width: f64, height: f64) -> bool {
    let Some(popup) = app.get_webview_window("popup") else {
        return false;
    };
    let shown = on_main(app, move |main| {
        let panel = overlay(&popup, main)?;
        let (area, flipped) = place(work_area(cursor, main)?, cursor, width, height);
        // Tauri only sets this on its own window.
        panel.setIgnoresMouseEvents(own_window(&popup)?.ignoresMouseEvents());
        panel.setFrame_display(area, true);
        panel.orderFrontRegardless();
        Some(flipped)
    });
    shown.flatten().unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn area(x: f64, y: f64, width: f64, height: f64) -> NSRect {
        NSRect::new(NSPoint::new(x, y), NSSize::new(width, height))
    }

    #[test]
    fn a_downloaded_app_that_was_not_moved_is_temporary() {
        let program = "Exile Armoury.app/Contents/MacOS/exile-armoury";
        let copy = "/private/var/folders/ab/cd/X/AppTranslocation/1234-5678/d";
        assert!(is_temporary(&Path::new(copy).join(program)));
        assert!(!is_temporary(&Path::new("/Applications").join(program)));
    }

    #[test]
    fn a_pointer_at_an_edge_is_on_its_own_screen() {
        let left = area(0.0, 0.0, 1728.0, 1117.0);
        let right = area(1728.0, 0.0, 1920.0, 1080.0);
        let above = area(0.0, 1117.0, 1728.0, 1000.0);
        for (x, y) in [(1727.6, 500.4), (0.0, 1117.0), (1727.99, 0.3)] {
            let (x, y) = whole(NSPoint::new(x, y));
            let at = NSPoint::new(x.into(), y.into());
            let on = [left, right, above].map(|screen| contains(screen, at));
            assert_eq!(on, [true, false, false], "{at:?}");
        }
    }

    #[test]
    fn the_overlay_stays_on_the_screen() {
        let screen = area(0.0, 0.0, 1500.0, 900.0);
        // Below the pointer and to its right.
        let normal = (area(124.0, 376.0, 400.0, 300.0), false);
        assert_eq!(place(screen, (100, 700), 400.0, 300.0), normal);
        // To its left, when there is no room.
        let left = (area(1016.0, 376.0, 400.0, 300.0), true);
        assert_eq!(place(screen, (1440, 700), 400.0, 300.0), left);
        // Never under the bottom edge, or taller than the screen.
        assert_eq!(place(screen, (100, 50), 400.0, 300.0).0.origin.y, 0.0);
        let tall = place(screen, (100, 50), 400.0, 2000.0).0;
        assert_eq!((tall.origin.y, tall.size.height), (0.0, 900.0));
        // A second screen can be to the left of the first.
        let second = area(-1000.0, 200.0, 1000.0, 800.0);
        let placed = place(second, (-990, 900), 400.0, 300.0).0;
        assert_eq!(placed, area(-966.0, 576.0, 400.0, 300.0));
    }
}
