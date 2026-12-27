//! Per-PC settings, stored in the user's app config folder (never in either repo).

use armoury_core::Listings;
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Settings saved by 0.1.3 and earlier may say "auto", which is gone.
    #[default]
    #[serde(alias = "auto")]
    Popup,
    Both,
    Window,
}

/// Colours of the main window. The popup is always dark, to suit the game behind it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    /// Whatever Windows uses.
    #[default]
    System,
    Light,
    Dark,
}

/// Text in both the main window and the popup. The sizes are in style.css.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum TextSize {
    Small,
    #[default]
    Medium,
    Large,
}

/// Slots changed since the build was made, as versions up to 0.3.0 kept them. They only count for
/// the version of the build they were added to. Now `data::changed_slots`.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Swapped {
    pub build_saved: u64,
    pub slots: Vec<String>,
}

impl Swapped {
    fn is_empty(&self) -> bool {
        self.slots.is_empty()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    /// Where gear is saved. The app's own folder if this isn't set.
    pub data_folder: Option<PathBuf>,
    /// The build imported by 0.3.0 or earlier, until `move_build` puts it in the data folder.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pob_build: Option<PathBuf>,
    #[serde(skip_serializing_if = "Swapped::is_empty")]
    pub swapped: Swapped,
    pub mode: Mode,
    /// Compare copied items with the player's gear.
    pub compare: bool,
    /// Look up what copied items sell for. Needs a league too.
    pub price_check: bool,
    pub text_size: TextSize,
    pub theme: Theme,
    /// The league to check prices in, as the trade site writes it. Empty until one is chosen.
    pub league: String,
    /// The listings a price check starts with.
    pub listings: Listings,
    /// The lowest rolls a price check starts with: "tier", "any" or a percentage. See
    /// `Search::accept`.
    pub lowest_roll: String,
    /// The player's account name on the trade site, to point out their own listings.
    pub account: String,
    /// Look for new versions automatically.
    pub check_updates: bool,
    /// Start in the tray, without opening the window. The same as Start with Windows until the
    /// player changes it.
    pub start_minimized: Option<bool>,
    /// How History shows its items: "tiles" or "list".
    pub history_view: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            data_folder: None,
            pob_build: None,
            swapped: Swapped::default(),
            mode: Mode::Popup,
            compare: true,
            price_check: true,
            text_size: TextSize::Medium,
            theme: Theme::System,
            league: String::new(),
            listings: Listings::default(),
            lowest_roll: "tier".into(),
            account: String::new(),
            check_updates: true,
            start_minimized: None,
            history_view: "tiles".into(),
        }
    }
}

impl Settings {
    /// A missing or damaged file falls back to the defaults.
    pub fn load(file: &Path) -> Self {
        fs::read_to_string(file)
            .ok()
            .and_then(|t| serde_json::from_str(&t).ok())
            .unwrap_or_default()
    }

    /// Replaces the file in one step, so closing the app or losing power can't leave half of it.
    pub fn save(&self, file: &Path) -> Result<(), String> {
        let text = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        if let Some(dir) = file.parent() {
            fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let new = file.with_extension("new");
        File::create(&new)
            .and_then(|mut f| f.write_all(text.as_bytes()).and_then(|_| f.sync_all()))
            .and_then(|_| fs::rename(&new, file))
            .map_err(|e| format!("Unable to save settings: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_damaged_file_falls_back_to_the_defaults() {
        let file = std::env::temp_dir().join(format!("armoury-settings-{}", std::process::id()));
        let saved = |text: &str| {
            fs::write(&file, text).unwrap();
            let settings = Settings::load(&file);
            (settings.league, settings.compare)
        };
        assert_eq!(
            saved(r#"{"league":"Test","compare":false}"#),
            ("Test".into(), false)
        );
        assert_eq!(saved(r#"{"league":"Test"}"#), ("Test".into(), true));
        for damaged in ["", "{\"league\":\"Te", "\0\0\0\0"] {
            assert_eq!(saved(damaged), (String::new(), true), "{damaged:?}");
        }
        fs::remove_file(&file).unwrap();
        assert!(Settings::load(&file).compare, "a missing file");
    }

    #[test]
    fn saving_never_leaves_half_a_file() {
        let file = std::env::temp_dir().join(format!("armoury-saving-{}", std::process::id()));
        let settings = Settings::default();
        settings.save(&file).unwrap();
        let whole = fs::read_to_string(&file).unwrap();
        std::thread::scope(|scope| {
            let saving = scope.spawn(|| (0..100).for_each(|_| settings.save(&file).unwrap()));
            while !saving.is_finished() {
                assert_eq!(fs::read_to_string(&file).unwrap(), whole);
            }
        });
        fs::remove_file(&file).unwrap();
    }
}
