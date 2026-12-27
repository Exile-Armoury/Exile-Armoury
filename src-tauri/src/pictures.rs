//! Pictures of items. Each is downloaded the first time it is shown, then kept next to the settings.
//! They are from RePoE, which has them at the size the game does. The list of where those of uniques are
//! comes with the collected prices, and is kept there too. The others are part of the app.

use crate::import::{address, web_client};
use crate::ninja::{download_file, Missing, PRICES};
use crate::App;
use armoury_core::{currency_picture, picture_file, type_picture};
use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};
use tauri::async_runtime::Mutex;
use tauri::ipc::Response;
use tauri::State;

const REPOE: &str = "repoe-fork.github.io/poe2/Art";
/// New uniques are rare.
const KEEP: Duration = Duration::from_secs(24 * 60 * 60);
const RETRY: Duration = Duration::from_secs(5 * 60);
/// The largest is about 25 KB.
const LARGEST: usize = 512 * 1024;

/// Whether it is a PNG or WebP picture, and not a page that says something went wrong.
fn is_picture(data: &[u8]) -> bool {
    data.starts_with(b"\x89PNG\r\n\x1a\n")
        || (data.starts_with(b"RIFF") && data.get(8..12) == Some(b"WEBP"))
}

/// Where each picture is on the server, by the unique's name and type.
type List = HashMap<(String, String), String>;
/// The list, and when to download it again.
type Kept = Option<(Instant, Arc<List>)>;
static KEPT: LazyLock<Mutex<Kept>> = LazyLock::new(Mutex::default);

fn read(text: &str) -> List {
    let rows = text.lines().skip(2).filter_map(|line| {
        let mut cells = line.split('\t').map(str::to_string);
        Some(((cells.next()?, cells.next()?), cells.next()?))
    });
    rows.collect()
}

/// The list from before the app was started, and how much longer to use it.
fn saved_list(file: &Path) -> Kept {
    let text = fs::read_to_string(file).ok()?;
    let saved = fs::metadata(file).and_then(|m| m.modified()).ok()?;
    let left = saved
        .elapsed()
        .map_or(Duration::ZERO, |age| KEEP.saturating_sub(age));
    Some((Instant::now() + left, Arc::new(read(&text))))
}

async fn list(folder: &Path) -> Arc<List> {
    let file = folder.join("list.tsv");
    // Held while downloading, so that only one does.
    let mut kept = KEPT.lock().await;
    if kept.is_none() {
        *kept = saved_list(&file);
    }
    if let Some((until, list)) = kept.as_ref() {
        if Instant::now() < *until {
            return list.clone();
        }
    }
    let page = format!("{PRICES}/pictures.tsv");
    let text = match web_client() {
        Ok(client) => download_file(&client, &page).await,
        Err(_) => Err(Missing::Now),
    };
    let new = text.ok().map(|text| {
        keep(&file, text.as_bytes());
        Arc::new(read(&text))
    });
    let wait = if new.is_some() { KEEP } else { RETRY };
    // An older list is better than none.
    let old = kept.take().map(|(_, list)| list);
    let list = new.or(old).unwrap_or_default();
    *kept = Some((Instant::now() + wait, list.clone()));
    list
}

/// The name of the file to keep it in: "2DItems/Belts/Headhunter" gives "2DItems-Belts-Headhunter.webp".
fn file_name(file: &str) -> Option<String> {
    let known = |c: char| c.is_ascii_alphanumeric() || "/_- .".contains(c);
    let safe = file.chars().all(known) && !file.contains("..");
    safe.then(|| format!("{}.webp", file.replace('/', "-")))
}

async fn download(page: &str) -> Option<Vec<u8>> {
    let request = web_client().ok()?.get(address(page));
    let response = request.send().await.ok()?.error_for_status();
    let mut response = response.ok()?;
    let mut picture = vec![];
    while let Some(part) = response.chunk().await.ok()? {
        picture.extend_from_slice(&part);
        if picture.len() > LARGEST {
            return None;
        }
    }
    is_picture(&picture).then_some(picture)
}

/// Only saves a download next time, so a problem isn't fatal.
fn keep(file: &Path, data: &[u8]) {
    if let Err(e) = save(file, data) {
        eprintln!("Unable to keep {}: {e}", file.display());
    }
}

/// In one step, so that there is never half of one.
fn save(file: &Path, picture: &[u8]) -> std::io::Result<()> {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let count = COUNT.fetch_add(1, Ordering::Relaxed);
    let new = file.with_extension(format!("{count}.new"));
    fs::create_dir_all(file.parent().unwrap())?;
    fs::write(&new, picture)?;
    fs::rename(&new, file)
}

/// The kept picture, or else a new one from `page`.
async fn picture(folder: &Path, name: &str, page: &str) -> Option<Vec<u8>> {
    // Both windows want it when an item is copied. The second one waits, then finds it kept.
    static BUSY: LazyLock<Mutex<HashMap<String, Arc<Mutex<()>>>>> = LazyLock::new(Mutex::default);
    let turn = BUSY.lock().await.entry(name.into()).or_default().clone();
    let _turn = turn.lock().await;
    let file = folder.join(name);
    if let Ok(picture) = fs::read(&file) {
        if is_picture(&picture) {
            return Some(picture);
        }
    }
    let picture = download(page).await?;
    keep(&file, &picture);
    Some(picture)
}

async fn find(folder: &Path, name: String, base: Option<String>) -> Option<Vec<u8>> {
    let file = match base {
        Some(base) => picture_file(list(folder).await.get(&(name, base))?)?,
        None => currency_picture(&name)
            .and_then(picture_file)
            .or_else(|| type_picture(&name).map(str::to_string))?,
    };
    picture(folder, &file_name(&file)?, &format!("{REPOE}/{file}.webp")).await
}

/// The picture of a unique, or of currency or an item type if there is no `base`. Empty if there is
/// none: everything works without them.
#[tauri::command]
pub async fn item_picture(
    state: State<'_, App>,
    name: String,
    base: Option<String>,
) -> Result<Response, ()> {
    let folder = state.settings_file.with_file_name("pictures");
    let picture = find(&folder, name, base).await;
    Ok(Response::new(picture.unwrap_or_default()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_list() {
        let list = read("# About\nname\tbase\tpicture\nTest Belt\tHeavy Belt\ta/1/B.png\nodd\n");
        assert_eq!(list.len(), 1);
        assert_eq!(
            list[&("Test Belt".into(), "Heavy Belt".into())],
            "a/1/B.png"
        );
    }

    #[test]
    fn only_keeps_files_in_its_own_folder() {
        let name = file_name("2DItems/Belts/Test Belt");
        assert_eq!(name.as_deref(), Some("2DItems-Belts-Test Belt.webp"));
        for odd in ["../a", "a\\b", "a:b", "a?b"] {
            assert_eq!(file_name(odd), None, "{odd}");
        }
    }

    #[test]
    fn only_accepts_pictures() {
        assert!(is_picture(b"\x89PNG\r\n\x1a\n..."));
        assert!(is_picture(b"RIFF\0\0\0\0WEBPVP8 "));
        assert!(!is_picture(b"<!doctype html>"));
        assert!(!is_picture(b"RIFF"));
    }
}
