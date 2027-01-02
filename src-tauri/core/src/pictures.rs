//! Where the picture of an item is. The pictures themselves are never in the app.

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use serde_json::Value;
use std::sync::LazyLock;

fn rows(text: &'static str) -> impl Iterator<Item = (&'static str, &'static str)> {
    let rows = text.lines().filter(|l| !l.starts_with('#'));
    rows.filter_map(|l| l.split_once('\t'))
}

/// Item types and their pictures.
static TYPES: LazyLock<Vec<(&str, &str)>> =
    LazyLock::new(|| rows(include_str!("../data/art.tsv")).collect());

/// The address the game's own server has for the picture of currency, or of something sold like it.
/// Only for `picture_file`.
pub fn currency_picture(name: &str) -> Option<&'static str> {
    rows(include_str!("../data/pictures.tsv"))
        .find_map(|(other, picture)| other.eq_ignore_ascii_case(name).then_some(picture))
}

/// An item type and its picture, from its name or that of a magic item with words around its type.
fn known_type(name: &str) -> Option<&'static (&'static str, &'static str)> {
    let exact = TYPES.iter().find(|(base, _)| *base == name);
    let inside = || {
        let gear = TYPES.iter().filter(|(_, file)| !file.contains("/Gems/"));
        // Some types contain others.
        gear.filter(|(base, _)| name.contains(base))
            .max_by_key(|(base, _)| base.len())
    };
    exact.or_else(inside)
}

/// The game's own name for the picture of an item type, or of currency the trade site doesn't have.
pub fn type_picture(name: &str) -> Option<&'static str> {
    // Only by its whole name: "Gold" is in the names of other items too.
    let currency = || {
        rows(include_str!("../data/currency.tsv"))
            .find_map(|(other, file)| (other == name).then_some(file))
    };
    known_type(name).map(|(_, file)| *file).or_else(currency)
}

/// The type in an item's name, for what `mods::base_name` doesn't have, such as jewels and waystones.
pub(crate) fn type_name(name: &str) -> Option<&'static str> {
    known_type(name).map(|(name, _)| *name)
}

/// The same, from the address of a picture on the game's own server, which starts with it in Base64:
/// `[25,14,{"f":"2DItems/Belts/Headhunter",…}]`.
pub fn picture_file(place: &str) -> Option<String> {
    let part = place.split('/').next()?;
    let text = URL_SAFE_NO_PAD.decode(part.trim_end_matches('=')).ok()?;
    let known: Value = serde_json::from_slice(&text).ok()?;
    Some(known[2]["f"].as_str()?.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_where_currency_pictures_are() {
        for name in [
            "Divine Orb",
            "Uncut Skill Gem (Level 19)",
            "Omen of Whittling",
        ] {
            let picture = currency_picture(name).expect(name);
            assert!(picture.ends_with(".png") && !picture.starts_with('/'));
        }
        assert_eq!(currency_picture("Test Orb"), None);
    }

    #[test]
    fn knows_the_picture_of_a_type() {
        let ring = type_picture("Sapphire Ring").unwrap();
        assert!(ring.starts_with("2DItems/Rings/"));
        assert_eq!(
            type_picture("Cobalt Sapphire Ring of the Volcano"),
            Some(ring)
        );
        assert_eq!(type_picture("Test Loop"), None);
    }

    #[test]
    fn knows_the_pictures_the_trade_site_leaves_out() {
        for name in [
            "Dialla's Desire",
            "Ultimate Life Flask",
            "Soul Core of Vizoma",
            "Greater Tempered Rune",
            "Djinn Barya",
            "Gold",
        ] {
            assert!(type_picture(name).is_some(), "{name}");
        }
        assert_eq!(type_picture("Test Gold Loop"), None);
        assert_eq!(type_name("Gold"), None, "it isn't gear");
    }

    #[test]
    fn reads_the_picture_in_an_address() {
        let place = currency_picture("Divine Orb").unwrap();
        let file = picture_file(place).unwrap();
        assert!(file.starts_with("2DItems/Currency/"), "{file}");
        assert_eq!(picture_file("abc/1/Cheap.png"), None);
    }
}
