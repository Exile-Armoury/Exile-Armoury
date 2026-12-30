//! Keeps prices and a guide to the trade site in the data folder, for AI assistants. `ninja.rs`
//! gets the prices.

use crate::ninja::{self, Missing, FILES};
use crate::{data, data_folder, App};
use armoury_core::{TIERS, TRADE_FILTERS, TRADE_MODIFIERS};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant, SystemTime};
use tauri::{AppHandle, Manager};

const GUIDES: [(&str, &str); 6] = [
    (
        "prices/README.md",
        include_str!("../template/prices/README.md"),
    ),
    (
        "trade/README.md",
        include_str!("../template/trade/README.md"),
    ),
    ("trade/modifiers.tsv", TRADE_MODIFIERS),
    ("trade/filters.tsv", TRADE_FILTERS),
    ("trade/tiers.tsv", TIERS),
    data::RULES,
];

/// How often to see whether the league or the folder changed.
const LOOK: Duration = Duration::from_secs(30);
/// How long a synced folder gets to bring in another PC's files before ours replace them.
const SETTLE: Duration = Duration::from_secs(5 * 60);
/// Prices are collected every hour, so nobody keeps older files up to date.
const LEFT: Duration = Duration::from_secs(2 * 60 * 60);

/// One of the price files. Two PCs can share a folder, and only one of them may keep it up to date:
/// a synced folder makes a copy each time both write. The other takes over once nobody does.
#[derive(Default)]
struct Shared {
    /// When this PC's last copy was written. Any other time means that another PC wrote it.
    ours: Option<SystemTime>,
    /// Since when nobody has kept it up to date.
    left: Option<Instant>,
}

impl Shared {
    fn is_due(&mut self, now: &str, new: &str, written: SystemTime) -> bool {
        let league = |text: &str| text.split(" Updated: ").next().map(str::to_string);
        let (Some(old), true) = (ninja::updated(now), league(now) == league(new)) else {
            return true; // damaged, or another league's
        };
        // Another PC may have newer ones than were downloaded here.
        if ninja::updated(new).is_none_or(|new| new <= old) {
            self.left = None;
            return false;
        }
        if written.elapsed().is_ok_and(|age| age >= LEFT) {
            return self.left.get_or_insert_with(Instant::now).elapsed() >= SETTLE;
        }
        self.left = None;
        self.ours == Some(written)
    }

    fn save(&mut self, file: &Path, text: &str) -> Result<(), String> {
        let written = || fs::metadata(file).and_then(|m| m.modified()).ok();
        match fs::read_to_string(file) {
            Ok(now) => {
                if written().is_some_and(|written| !self.is_due(&now, text, written)) {
                    return Ok(());
                }
            }
            Err(e) if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::InvalidData) => {}
            // Such as one that the sync app hasn't downloaded.
            Err(e) => return Err(format!("Unable to read {}: {e}", file.display())),
        }
        data::write_own(file, text)?;
        *self = Self {
            ours: written(),
            left: None,
        };
        Ok(())
    }
}

fn save(
    folder: &Path,
    texts: Option<&[String; 2]>,
    shared: &mut [Shared; 2],
) -> Result<(), String> {
    let folder = folder.join("prices");
    for (i, name) in FILES.iter().enumerate() {
        let file = folder.join(name);
        match texts {
            Some(texts) => shared[i].save(&file, &texts[i])?,
            // Another league's prices would only mislead.
            None => {
                let _ = fs::remove_file(file);
            }
        }
    }
    Ok(())
}

/// Only AI assistants use these, so a problem isn't fatal.
fn guide(folder: &Path, settled: bool) -> Result<(), String> {
    for (name, text) in GUIDES {
        let file = folder.join(name);
        // The player may have had a file with this name before the app did. One that can't be read,
        // such as in another encoding, isn't ours either.
        let theirs = name == data::RULES.0
            && file.exists()
            && !fs::read_to_string(&file)
                .is_ok_and(|now| now.lines().next() == text.lines().next());
        if (settled || !file.exists()) && !theirs {
            data::write_own(&file, text)?;
        }
    }
    // After the rules that the new `AGENTS.md` points to.
    if settled {
        data::update_template(folder)?;
    }
    Ok(())
}

pub fn watch(app: AppHandle) {
    thread::spawn(move || {
        let mut guided = PathBuf::new();
        let mut settling = None;
        let mut shared = Default::default();
        loop {
            let state = app.state::<App>();
            let settings = state.settings();
            let folder = data_folder(&state).ok().filter(|f| data::is_set_up(f));
            if let Some(folder) = folder {
                let new = guided != folder;
                if new {
                    guided.clone_from(&folder);
                    settling = Some(Instant::now());
                    shared = Default::default();
                }
                let settled = settling.is_some_and(|since| since.elapsed() >= SETTLE);
                if new || settled {
                    if let Err(e) = guide(&folder, settled) {
                        eprintln!("{e}");
                    }
                }
                if settled {
                    settling = None;
                }
                if settings.price_check && !settings.league.is_empty() {
                    let prices = tauri::async_runtime::block_on(ninja::prices(&settings.league));
                    let saved = match prices {
                        Ok(prices) => save(&folder, Some(&prices.texts), &mut shared),
                        Err(Missing::League) => save(&folder, None, &mut shared),
                        Err(Missing::Now) => Ok(()), // the old ones say how old they are
                    };
                    if let Err(e) = saved {
                        eprintln!("{e}");
                    }
                }
            }
            thread::sleep(LOOK);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_pcs_can_share_prices() {
        let folder = std::env::temp_dir().join(format!("armoury-shared-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let file = folder.join("currency.tsv");
        let at = |hour| format!("# League: Test. Updated: 2026-12-29 {hour}:00 UTC. \n");
        let now = || fs::read_to_string(&file).unwrap();
        let written = |ago: Duration| {
            let open = fs::File::options().write(true).open(&file).unwrap();
            open.set_modified(SystemTime::now() - ago).unwrap();
        };
        let (mut one, mut two) = (Shared::default(), Shared::default());

        one.save(&file, &at(20)).unwrap();
        two.save(&file, &at(19)).unwrap();
        assert_eq!(now(), at(20), "never older ones");
        two.save(&file, &at(21)).unwrap();
        assert_eq!(now(), at(20), "the first PC keeps it up to date");
        one.save(&file, &at(21)).unwrap();
        assert_eq!(now(), at(21));

        // The first PC is off, and then both are back at once.
        written(LEFT);
        two.save(&file, &at(23)).unwrap();
        one.save(&file, &at(23)).unwrap();
        assert_eq!(now(), at(21), "another PC's may still be on their way");
        two.left = Instant::now().checked_sub(SETTLE);
        two.save(&file, &at(23)).unwrap();
        assert_eq!(now(), at(23), "the second PC takes over");

        let other = at(20).replace("Test", "Other");
        one.save(&file, &other).unwrap();
        assert_eq!(now(), other, "another league's are replaced at once");
        fs::remove_dir_all(folder).unwrap();
    }

    #[test]
    fn replaces_only_its_own_rules() {
        let folder = std::env::temp_dir().join(format!("armoury-rules-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        let (name, rules) = data::RULES;
        let file = folder.join(name);
        let title = rules.lines().next().unwrap();
        fs::write(folder.join("AGENTS.md"), "my rules").unwrap();
        for (before, after) in [
            (format!("{title}\r\n\r\nAn older version."), rules),
            ("my own file".into(), "my own file"),
        ] {
            fs::write(&file, before).unwrap();
            guide(&folder, true).unwrap();
            assert_eq!(fs::read_to_string(&file).unwrap(), after);
        }
        let utf16 = [0xFF, 0xFE, b'm', 0, b'y', 0];
        fs::write(&file, utf16).unwrap();
        guide(&folder, true).unwrap();
        assert_eq!(fs::read(&file).unwrap(), utf16);
        fs::remove_file(&file).unwrap();
        guide(&folder, false).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), rules);
        let own = fs::read_to_string(folder.join("AGENTS.md")).unwrap();
        assert_eq!(own, "my rules");
        fs::remove_dir_all(folder).unwrap();
    }

    /// The example search must be one the site knows.
    #[test]
    fn the_trade_guide_uses_real_ids() {
        let guide = GUIDES[1].1;
        let json = guide.split("```json").nth(1).unwrap();
        let json = json.split("```").next().unwrap();
        let search: serde_json::Value = serde_json::from_str(json).unwrap();
        let filters = search["query"]["stats"][0]["filters"].as_array().unwrap();
        for filter in filters {
            let id = format!("\n{}\t", filter["id"].as_str().unwrap());
            assert!(TRADE_MODIFIERS.contains(&id), "{id}");
        }
        for known in [
            "type_filters\tcategory\taccessory.ring\t",
            "type_filters\trarity\tnonunique\t",
            "trade_filters\tprice\t-\tExalted Orb Equivalent",
            "status_filters\tstatus\tsecurable\t",
            "status_filters\tstatus\tavailable\t",
        ] {
            assert!(TRADE_FILTERS.contains(known), "{known}");
        }
    }
}
