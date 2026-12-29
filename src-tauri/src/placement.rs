//! Opens the main window where it was left, also after a restart. The first time it is centered on
//! the main monitor. This is what Windows' guidelines ask for:
//! https://learn.microsoft.com/windows/win32/uxguide/win-window-mgt

use crate::settings::write_json;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{
    AppHandle, LogicalPosition, LogicalSize, Manager, Monitor, PhysicalPosition, Position,
    WebviewWindow,
};

/// A window that is being dragged is only saved once it stays still for this long.
const SETTLED: Duration = Duration::from_millis(500);

/// Places are in real pixels in Windows, and in points on a Mac. A Mac counts the pixels of each
/// monitor at that monitor's own scale, so the same pixel can be on two of them.
const IN_POINTS: bool = cfg!(target_os = "macos");

/// How many real pixels one step of a place is, on a monitor with this scale.
fn step(scale: f64) -> f64 {
    if IN_POINTS {
        scale
    } else {
        1.0
    }
}

fn place(x: f64, y: f64) -> Position {
    if IN_POINTS {
        LogicalPosition::new(x, y).into()
    } else {
        PhysicalPosition::new(x.round() as i32, y.round() as i32).into()
    }
}

/// What is saved, in window.json next to the settings.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
struct Placement {
    /// On whichever monitor that is.
    x: i32,
    y: i32,
    /// In CSS pixels, so it stays right when the scale of the monitor changes.
    width: f64,
    height: f64,
    /// The rest is where it goes when it is made smaller again.
    maximized: bool,
}

/// The part of a monitor without the taskbar, or a Mac's menu bar and Dock.
#[derive(Debug, Clone, Copy)]
struct Area {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    /// How many steps of a place one CSS pixel is.
    scale: f64,
}

impl Area {
    fn of(monitor: &Monitor) -> Self {
        let area = monitor.work_area();
        let step = step(monitor.scale_factor());
        Self {
            x: f64::from(area.position.x) / step,
            y: f64::from(area.position.y) / step,
            width: f64::from(area.size.width) / step,
            height: f64::from(area.size.height) / step,
            scale: monitor.scale_factor() / step,
        }
    }

    /// How much of a window is on this monitor.
    fn holds(&self, saved: &Placement) -> f64 {
        let along = |start: f64, size: f64, from: f64, length: f64| {
            ((start + size).min(from + length) - start.max(from)).max(0.0)
        };
        let (width, height) = (saved.width * self.scale, saved.height * self.scale);
        along(saved.x.into(), width, self.x, self.width)
            * along(saved.y.into(), height, self.y, self.height)
    }
}

/// Where to open the window, and its size. All of it is always on one monitor, also when the one it
/// was on is gone or smaller now. `main` is the main monitor.
fn fit(
    saved: Option<&Placement>,
    usual: (f64, f64),
    main: Area,
    all: &[Area],
) -> ((i32, i32), LogicalSize<f64>) {
    let (width, height) = saved.map_or(usual, |s| (s.width, s.height));
    let last = saved.and_then(|s| {
        let on = all.iter().filter(|area| area.holds(s) > 0.0);
        let most = on.max_by(|a, b| a.holds(s).total_cmp(&b.holds(s)));
        most.map(|area| (s, *area))
    });
    let area = last.map_or(main, |(_, area)| area);
    let size = LogicalSize::new(
        width.min(area.width / area.scale),
        height.min(area.height / area.scale),
    );
    let room_x = area.width - size.width * area.scale;
    let room_y = area.height - size.height * area.scale;
    let (x, y) = match last {
        Some((saved, _)) => (
            (f64::from(saved.x) - area.x).clamp(0.0, room_x.max(0.0)),
            (f64::from(saved.y) - area.y).clamp(0.0, room_y.max(0.0)),
        ),
        // A little above the middle looks centered.
        None => (room_x * 0.5, room_y * 0.45),
    };
    let at = ((area.x + x).round() as i32, (area.y + y).round() as i32);
    (at, size)
}

pub struct Keeper {
    file: PathBuf,
    saved: Mutex<Option<Placement>>,
    /// Maximizing shows a window, so a maximized one waits until it is opened.
    maximize: AtomicBool,
    moved: Sender<()>,
}

/// Puts the window back, and remembers where it goes from now on. Doesn't show it.
pub fn keep(window: &WebviewWindow, file: PathBuf) {
    let text = fs::read_to_string(&file).ok();
    let saved: Option<Placement> = text.and_then(|t| serde_json::from_str(&t).ok());
    let _ = put_back(window, saved.as_ref());

    let (moved, moves) = channel();
    let app = window.app_handle().clone();
    app.manage(Keeper {
        file,
        saved: Mutex::new(saved),
        maximize: AtomicBool::new(saved.is_some_and(|s| s.maximized)),
        moved,
    });
    thread::spawn(move || {
        while moves.recv().is_ok() {
            while moves.recv_timeout(SETTLED).is_ok() {}
            save(&app);
        }
    });
}

fn put_back(window: &WebviewWindow, saved: Option<&Placement>) -> tauri::Result<()> {
    let monitors = window.available_monitors()?;
    let main = window.primary_monitor()?;
    let Some(main) = main.as_ref().or(monitors.first()) else {
        return Ok(());
    };
    let usual = window
        .inner_size()?
        .to_logical::<f64>(window.scale_factor()?);
    let all: Vec<_> = monitors.iter().map(Area::of).collect();
    let ((x, y), size) = fit(saved, (usual.width, usual.height), Area::of(main), &all);
    let (x, y) = (f64::from(x), f64::from(y));
    // First to the right monitor, which can change the window's scale and with that its size.
    window.set_position(place(x, y))?;
    window.set_size(size)?;
    // In Windows it has an edge that can't be seen, for resizing.
    let (outer, inner) = (window.outer_position()?, window.inner_position()?);
    let step = step(window.scale_factor()?);
    window.set_position(place(
        x - f64::from(inner.x - outer.x) / step,
        y - f64::from(inner.y - outer.y) / step,
    ))
}

/// The window was moved or its size changed.
pub fn changed(app: &AppHandle) {
    if let Some(keeper) = app.try_state::<Keeper>() {
        let _ = keeper.moved.send(());
    }
}

/// Call this before the window is opened for the player.
pub fn maximize_again(window: &WebviewWindow) {
    if let Some(keeper) = window.try_state::<Keeper>() {
        if keeper.maximize.swap(false, Ordering::SeqCst) {
            crate::system::maximize(window);
        }
    }
}

pub fn save(app: &AppHandle) {
    let (Some(keeper), Some(window)) = (app.try_state::<Keeper>(), app.get_webview_window("main"))
    else {
        return;
    };
    let before = *keeper.saved.lock().unwrap();
    let waiting = keeper.maximize.load(Ordering::SeqCst);
    let Ok(Some(now)) = current(&window, before, waiting) else {
        return;
    };
    if before == Some(now) {
        return;
    }
    match write_json(&keeper.file, &now) {
        Ok(()) => *keeper.saved.lock().unwrap() = Some(now),
        Err(e) => eprintln!("{e}"),
    }
}

/// `None` while it is minimized or full screen, which aren't places to open it.
fn current(
    window: &WebviewWindow,
    before: Option<Placement>,
    waiting: bool,
) -> tauri::Result<Option<Placement>> {
    if window.is_minimized()? || window.is_fullscreen()? {
        return Ok(None);
    }
    let maximized = waiting || window.is_maximized()?;
    if let Some(before) = before.filter(|_| maximized) {
        return Ok(Some(Placement {
            maximized,
            ..before
        }));
    }
    let (at, size) = (window.inner_position()?, window.inner_size()?);
    let scale = window.scale_factor()?;
    let size = size.to_logical::<f64>(scale);
    let whole = |along: i32| (f64::from(along) / step(scale)).round() as i32;
    Ok(Some(Placement {
        x: whole(at.x),
        y: whole(at.y),
        width: size.width,
        height: size.height,
        maximized,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    const MAIN: Area = Area {
        x: 0.0,
        y: 0.0,
        width: 2560.0,
        height: 1392.0,
        scale: 1.0,
    };
    /// To the left of the main one, and higher.
    const SECOND: Area = Area {
        x: -1440.0,
        y: -557.0,
        width: 1440.0,
        height: 2512.0,
        scale: 1.5,
    };

    fn at(x: i32, y: i32, width: f64, height: f64) -> Placement {
        Placement {
            x,
            y,
            width,
            height,
            maximized: false,
        }
    }

    fn fits(saved: Option<Placement>, all: &[Area]) -> (i32, i32, f64, f64) {
        let (at, size) = fit(saved.as_ref(), (480.0, 760.0), MAIN, all);
        (at.0, at.1, size.width, size.height)
    }

    #[test]
    fn opens_where_it_was_left() {
        let both = [MAIN, SECOND];
        for saved in [
            at(300, 200, 900.0, 700.0),
            at(-1400, -500, 600.0, 800.0),
            at(0, 0, 480.0, 760.0),
        ] {
            let same = (saved.x, saved.y, saved.width, saved.height);
            assert_eq!(fits(Some(saved), &both), same);
        }
    }

    #[test]
    fn first_opens_in_the_middle_of_the_main_monitor() {
        assert_eq!(fits(None, &[SECOND, MAIN]), (1040, 284, 480.0, 760.0));
    }

    #[test]
    fn a_monitor_that_is_gone_or_smaller_never_hides_it() {
        // Only the main one is left: it keeps its size.
        let gone = at(-1400, -500, 600.0, 800.0);
        assert_eq!(fits(Some(gone), &[MAIN]), (980, 266, 600.0, 800.0));
        // Partly over the edge, then larger than the monitor.
        let over = at(2400, 1200, 480.0, 760.0);
        assert_eq!(fits(Some(over), &[MAIN]), (2080, 632, 480.0, 760.0));
        let large = at(100, 100, 3000.0, 2000.0);
        assert_eq!(fits(Some(large), &[MAIN]), (0, 0, 2560.0, 1392.0));
        // 1440 real pixels are 960 at 150%.
        let wide = at(-1400, 0, 1200.0, 700.0);
        assert_eq!(fits(Some(wide), &[SECOND]), (-1440, 0, 960.0, 700.0));
    }

    #[test]
    fn between_two_monitors_it_goes_to_the_one_with_most_of_it() {
        let mostly_main = at(-100, 300, 800.0, 600.0);
        assert_eq!(fits(Some(mostly_main), &[SECOND, MAIN]).0, 0);
    }
}
