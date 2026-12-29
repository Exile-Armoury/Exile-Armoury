//! The icon in a Mac's menu bar. Its menu is the system's own, which opens without making this app the
//! active one, so it can't take the player out of a full screen game. In Windows it is a page.

use crate::settings::Mode;
use crate::{choose_in_menu, choose_mode, App};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Listener, Manager, Wry};

const MODES: [(&str, Mode, &str); 3] = [
    ("popup", Mode::Popup, "Overlay"),
    ("both", Mode::Both, "Overlay and App"),
    ("window", Mode::Window, "App"),
];

pub fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let item = |id: &str, text: &str| MenuItem::with_id(app, id, text, true, None::<&str>);
    let lines = [
        PredefinedMenuItem::separator(app)?,
        PredefinedMenuItem::separator(app)?,
    ];
    let open = item("open", "Open Exile Armoury")?;
    let update = item("update", "")?;
    let quit = item("exit", "Quit Exile Armoury")?;
    let [overlay, both, window] =
        MODES.map(|(id, _, text)| CheckMenuItem::with_id(app, id, text, true, false, None::<&str>));
    let modes = [overlay?, both?, window?];
    let [overlay, both, window] = &modes;
    let menu = Menu::with_items(
        app,
        &[
            &open, &lines[0], overlay, both, window, &lines[1], &update, &quit,
        ],
    )?;

    show_state(app, &modes, &update);
    let handle = app.clone();
    let (shown_modes, shown_update) = (modes.clone(), update.clone());
    app.listen_any("settings-changed", move |_| {
        show_state(&handle, &shown_modes, &shown_update);
    });

    TrayIconBuilder::with_id("tray")
        // macOS draws it in the menu bar's own colour.
        .icon_templated(tauri::include_image!("icons/menubar.png"))
        .tooltip("Exile Armoury")
        .menu(&menu)
        .on_menu_event(move |app, event| {
            let id = event.id().as_ref();
            match MODES.iter().find(|(mode, ..)| *mode == id) {
                Some((_, mode, _)) => {
                    if let Err(e) = choose_mode(app.clone(), app.state(), *mode) {
                        eprintln!("{e}");
                    }
                    // macOS takes the check mark off the one that was already chosen.
                    show_state(app, &modes, &update);
                }
                None => choose_in_menu(app.clone(), id.into()),
            }
        })
        .build(app)?;
    Ok(())
}

fn show_state(app: &AppHandle, modes: &[CheckMenuItem<Wry>; 3], update: &MenuItem<Wry>) {
    let state = app.state::<App>();
    let chosen = state.settings().mode;
    for (item, (_, mode, _)) in modes.iter().zip(MODES) {
        let _ = item.set_checked(mode == chosen);
    }
    let newer = state.update.lock().unwrap().clone();
    let _ = update.set_text(match newer {
        Some(version) => format!("Update Available: v{version}"),
        None => "Check for Updates".into(),
    });
}
