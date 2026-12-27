//! The items copied last and what they cost, saved next to the settings. Only the item's text is
//! kept, so an entry looks right after an update and is compared with what is worn now.

use crate::prices::{read_saved, Amount, Estimated};
use crate::App;
use armoury_core::{name_unique, Listings, Report, Search};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

const SIZE: usize = 100;

/// One price check.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Checked {
    /// In milliseconds since 1970.
    at: u64,
    /// In each currency, the main one first. Empty if there was no estimate.
    #[serde(deserialize_with = "read_saved")]
    prices: Vec<Amount>,
    /// Only for the trade site. The others are from poe.ninja.
    search: Option<Searched>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Searched {
    league: String,
    /// How many items matched.
    total: u64,
    rough: bool,
    listings: Listings,
    /// What was searched for: its text, lowest and highest, and whether it had to be fractured.
    filters: Vec<(String, Option<f64>, Option<f64>, bool)>,
    /// How many of how many modifiers were needed.
    need: (usize, usize),
}

impl Checked {
    pub fn ninja(price: &[Amount]) -> Self {
        Self {
            at: now(),
            prices: price.to_vec(),
            search: None,
        }
    }

    pub fn site(
        at: u64,
        league: &str,
        search: &Search,
        total: u64,
        estimate: Option<&Estimated>,
    ) -> Self {
        let on = || search.filters.iter().filter(|f| f.on);
        let fractured = |fractured: Option<bool>| fractured == Some(true);
        let counted = on()
            .filter(|f| f.counted && !fractured(f.fractured))
            .count();
        let filters = on().map(|f| (f.text.clone(), f.min, f.max, fractured(f.fractured)));
        Self {
            at,
            prices: estimate.map(|e| e.prices.clone()).unwrap_or_default(),
            search: Some(Searched {
                league: league.into(),
                total,
                rough: estimate.is_some_and(|e| e.rough),
                listings: search.listings,
                filters: filters.collect(),
                need: (search.need.min(counted), counted),
            }),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Entry {
    id: u64,
    text: String,
    prices: Vec<Checked>,
}

/// An entry as History shows it.
#[derive(Clone, Serialize)]
pub struct Shown {
    pub id: u64,
    pub report: Report,
    pub prices: Vec<Checked>,
}

#[derive(Clone, Serialize)]
struct Priced {
    id: u64,
    prices: Vec<Checked>,
}

/// Milliseconds since 1970.
pub fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.map_or(0, |d| d.as_millis() as u64)
}

pub struct History {
    file: PathBuf,
    /// Oldest first.
    entries: Mutex<Vec<Entry>>,
}

impl History {
    /// A missing or damaged file starts a new one.
    pub fn load(file: PathBuf) -> Self {
        let text = fs::read_to_string(&file).ok();
        let entries = text.and_then(|text| serde_json::from_str(&text).ok());
        Self {
            file,
            entries: Mutex::new(entries.unwrap_or_default()),
        }
    }

    /// Replaces the file in one step, so closing the app can't leave half of it.
    fn save(&self, entries: &[Entry]) -> Result<(), String> {
        let text = serde_json::to_string(entries).map_err(|e| e.to_string())?;
        let new = self.file.with_extension("new");
        fs::create_dir_all(self.file.parent().unwrap())
            .and_then(|_| fs::write(&new, text))
            .and_then(|_| fs::rename(&new, &self.file))
            .map_err(|e| format!("Unable to save the history: {e}"))
    }

    /// Adds an item, and gives its id.
    pub fn add(&self, text: &str) -> u64 {
        let mut entries = self.entries.lock().unwrap();
        let id = now().max(entries.last().map_or(0, |last| last.id + 1));
        entries.push(Entry {
            id,
            text: text.into(),
            prices: vec![],
        });
        let extra = entries.len().saturating_sub(SIZE);
        entries.drain(..extra);
        self.report_problem(&entries);
        id
    }

    /// Adds a price to the newest copy of an item, unless it is there already. A copy keeps the
    /// first price from poe.ninja.
    fn add_price(&self, text: &str, price: Checked) -> Option<Priced> {
        let mut entries = self.entries.lock().unwrap();
        let entry = entries.iter_mut().rev().find(|entry| entry.text == text)?;
        let known = |old: &Checked| match price.search {
            Some(_) => old.search.is_some() && old.at == price.at,
            None => old.search.is_none(),
        };
        if entry.prices.iter().any(known) {
            return None;
        }
        entry.prices.push(price);
        let priced = Priced {
            id: entry.id,
            prices: entry.prices.clone(),
        };
        self.report_problem(&entries);
        Some(priced)
    }

    /// Changes the newest copy of an unidentified unique to say which one it is. Prices of another
    /// one no longer count.
    fn rename(&self, old: &str, new: &str) -> Option<(u64, Vec<Checked>)> {
        let mut entries = self.entries.lock().unwrap();
        let entry = entries.iter_mut().rev().find(|entry| entry.text == old)?;
        if old != new {
            entry.text = new.into();
            entry.prices.clear();
        }
        let renamed = (entry.id, entry.prices.clone());
        self.report_problem(&entries);
        Some(renamed)
    }

    /// The item still shows until the app exits.
    fn report_problem(&self, entries: &[Entry]) {
        if let Err(e) = self.save(entries) {
            eprintln!("{e}");
        }
    }
}

/// Saves a price check and shows it in History.
pub fn log_price(app: &AppHandle, text: &str, price: Checked) {
    if let Some(priced) = app.state::<App>().history.add_price(text, price) {
        let _ = app.emit_to("main", "priced", priced);
    }
}

/// Notes which unique an unidentified one is, or that it isn't known after all. Gives the item
/// with its new name.
#[tauri::command(async)]
pub fn pick_unique(
    app: AppHandle,
    state: State<App>,
    text: String,
    name: Option<String>,
) -> Option<Report> {
    let new = name_unique(&text, name.as_deref())?;
    let report = crate::check(&state, &new)?;
    if let Some((id, prices)) = state.history.rename(&text, &report.text) {
        let report = report.clone();
        let _ = app.emit_to("main", "picked", Shown { id, report, prices });
    }
    Some(report)
}

/// Oldest first.
#[tauri::command(async)]
pub fn get_history(state: State<App>) -> Vec<Shown> {
    let entries = state.history.entries.lock().unwrap().clone();
    let shown = entries.into_iter().filter_map(|entry| {
        Some(Shown {
            id: entry.id,
            report: crate::check(&state, &entry.text)?,
            prices: entry.prices,
        })
    });
    shown.collect()
}

#[tauri::command]
pub fn clear_history(state: State<App>) -> Result<(), String> {
    let mut entries = state.history.entries.lock().unwrap();
    state.history.save(&[])?;
    entries.clear();
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn price(at: u64, site: bool) -> Checked {
        let search = site.then(|| Searched {
            league: "Test League".into(),
            total: 10,
            rough: false,
            listings: Listings::Instant,
            filters: vec![("Item Level".into(), Some(80.0), None, false)],
            need: (1, 2),
        });
        Checked {
            at,
            prices: vec![],
            search,
        }
    }

    #[test]
    fn reads_prices_from_older_versions() {
        let read = |prices: &str| {
            let text = format!(r#"{{"at":1,"prices":{prices},"search":null}}"#);
            let price: Checked = serde_json::from_str(&text).unwrap();
            price.prices[0].amount
        };
        let exalted = |amount| format!(r#"{{"amount":{amount},"currency":"exalted"}}"#);
        assert_eq!(read(&format!("[{}]", exalted(20))), 20.0);
        let range = format!("[[{},{}]]", exalted(20), exalted(25));
        assert_eq!(read(&range), 23.0, "the middle");
    }

    #[test]
    fn keeps_items_and_prices() {
        let name = format!("exile-armoury-history-{}.json", std::process::id());
        let file = std::env::temp_dir().join(name);
        let history = History::load(file.clone());
        for i in 0..SIZE + 5 {
            history.add(&format!("item {}", i % 50));
        }
        assert!(history.add_price("item 99", price(1, true)).is_none());
        let last = history.add("ring");
        assert_eq!(history.add_price("ring", price(1, true)).unwrap().id, last);
        assert!(history.add_price("ring", price(1, true)).is_none(), "again");
        assert!(history.add_price("ring", price(1, false)).is_some());
        assert!(history.add_price("ring", price(2, false)).is_none());
        assert!(history.add_price("ring", price(2, true)).is_some());

        history.add("belt");
        history.add_price("belt", price(1, false));
        let (_, prices) = history.rename("belt", "named belt").unwrap();
        assert!(prices.is_empty(), "they were for another unique");
        assert!(history.rename("belt", "other belt").is_none());
        history.rename("named belt", "ring").unwrap();
        for one in [price(1, true), price(1, false), price(2, true)] {
            history.add_price("ring", one);
        }

        let again = History::load(file.clone());
        let entries = again.entries.lock().unwrap();
        assert_eq!(entries.len(), SIZE);
        assert!(entries.windows(2).all(|pair| pair[0].id < pair[1].id));
        let prices = &entries.last().unwrap().prices;
        assert_eq!(*prices, [price(1, true), price(1, false), price(2, true)]);
        fs::write(&file, "odd").unwrap();
        assert!(History::load(file.clone())
            .entries
            .lock()
            .unwrap()
            .is_empty());
        fs::remove_file(&file).unwrap();
    }
}
