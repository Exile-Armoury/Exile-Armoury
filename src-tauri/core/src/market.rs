//! Finds items with one going price, such as currency and uniques, in poe.ninja's prices.

use crate::item::{number, parse_item, Item, Rarity};
use crate::mods::base_name;
use crate::trade::Search;
use serde::Serialize;

/// How to find an item's going price.
#[derive(Debug, Clone, Serialize)]
pub struct Market {
    pub unique: bool,
    /// How many there are in the stack.
    pub count: u32,
    pub name: String,
    /// The type of a unique.
    pub base: Option<String>,
}

impl Market {
    /// `searchable` is whether the trade site can be searched for items like it.
    pub(crate) fn new(item: &Item, searchable: bool) -> Option<Self> {
        if item.rarity == Rarity::Unique {
            let (name, base) = item.name.split_once(", ")?; // unidentified ones have no name
            return Some(Self::unique(name, base));
        }
        if searchable || !item.slots.is_empty() || item.name.is_empty() {
            return None;
        }
        // Uncut gems have a price for each level.
        let name = match item.extras.gem_level {
            Some(level) if !item.name.contains("(Level") && item.name.starts_with("Uncut") => {
                format!("{} (Level {level})", item.name)
            }
            _ => item.name.clone(),
        };
        Some(Self {
            unique: false,
            count: item.extras.stack.max(1),
            name,
            base: None,
        })
    }

    /// A unique by its name and type.
    pub fn unique(name: &str, base: &str) -> Self {
        Self {
            unique: true,
            count: 1,
            name: name.into(),
            base: Some(base.into()),
        }
    }

    pub fn of(item: &Item) -> Option<Self> {
        Self::new(item, Search::new(item).is_some())
    }

    /// Whether a listed name, and type for a unique, is this item.
    pub fn is(&self, name: &str, base: Option<&str>) -> bool {
        name.eq_ignore_ascii_case(&self.name) && (!self.unique || base == self.base.as_deref())
    }
}

/// The type of an unidentified unique, whose name the game doesn't say. `None` for anything else.
pub fn unidentified_base(item: &Item) -> Option<&str> {
    if !item.unidentified || item.rarity != Rarity::Unique {
        return None;
    }
    Some(match item.name.split_once(", ") {
        Some((_, base)) => base, // the player said which one it is
        // "Superior" isn't part of the type, but these are.
        None => ["Runeforged ", "Runemastered "]
            .iter()
            .find_map(|word| Some(&item.name[item.name.find(word)?..]))
            .or_else(|| base_name(&item.name))
            .unwrap_or(&item.name),
    })
}

/// The text of an unidentified unique, with the name the player picked for it or without one.
/// Everything that reads the item then knows which one it is.
pub fn name_unique(text: &str, name: Option<&str>) -> Option<String> {
    let item = parse_item(text)?;
    let base = unidentified_base(&item)?;
    let (head, rest) = text.split_once("--------")?;
    let about = |l: &&str| l.starts_with("Item Class:") || l.starts_with("Rarity:");
    let head = head.lines().filter(about).chain(name).chain([base]);
    let head: Vec<_> = head.collect();
    Some(format!("{}\n--------{rest}", head.join("\n")))
}

/// "5/20" or "1,234/5,000".
pub(crate) fn stack(text: &str) -> u32 {
    number(text.split('/').next().unwrap_or_default().trim()) as u32
}

#[cfg(test)]
mod tests {
    use crate::item::parse_item;
    use crate::trade::Search;

    fn market(text: &str) -> Option<super::Market> {
        let item = parse_item(text).unwrap();
        super::Market::of(&item)
    }

    #[test]
    fn names_an_unidentified_unique() {
        let belt = "Item Class: Belts\nRarity: Unique\nHeavy Belt\n--------\nItem Level: 80\n--------\nUnidentified";
        let base = |text: &str| {
            let item = parse_item(text).unwrap();
            super::unidentified_base(&item).map(str::to_string)
        };
        assert!(market(belt).is_none());
        assert_eq!(base(belt).as_deref(), Some("Heavy Belt"));
        assert_eq!(base(&belt.replace("Unique", "Rare")), None);
        assert_eq!(base(&belt.replace("Unidentified", "Corrupted")), None);

        let named = super::name_unique(belt, Some("Test Belt")).unwrap();
        let found = market(&named).unwrap();
        assert!(found.is("Test Belt", Some("Heavy Belt")));
        assert_eq!(base(&named).as_deref(), Some("Heavy Belt"));
        let query = Search::of(&named).unwrap().query();
        assert_eq!(
            (&query["name"], &query["type"]),
            (&"Test Belt".into(), &"Heavy Belt".into())
        );
        let identified = &query["filters"]["misc_filters"]["filters"]["identified"];
        assert_eq!(identified["option"], "false");
        let other = super::name_unique(&named, Some("Other Belt")).unwrap();
        assert_eq!(other, named.replace("Test Belt", "Other Belt"));
        assert_eq!(super::name_unique(&other, None).unwrap(), belt);
        let superior = belt.replace("Heavy Belt", "Superior Heavy Belt");
        assert_eq!(super::name_unique(&superior, None).unwrap(), belt);
    }

    #[test]
    fn finds_currency_and_its_stack() {
        let orb = market("Item Class: Stackable Currency\nRarity: Currency\nExalted Orb\n--------\nStack Size: 1,205/20\n--------\nAugments a Rare item with a new random modifier").unwrap();
        assert_eq!(orb.count, 1205);
        assert!(orb.is("Exalted Orb", None) && !orb.is("Greater Exalted Orb", None));
    }

    #[test]
    fn currency_named_like_gear_is_not_searched_for() {
        let named = "Item Class: Stackable Currency\nRarity: Currency\nTest Sapphire Ring Orb\n--------\nStack Size: 1/10";
        assert!(!market(named).unwrap().unique);
    }

    #[test]
    fn finds_uniques_by_name_and_type() {
        let bow = market("Item Class: Bows\nRarity: Unique\nDoomfletch\nRuneforged Composite Bow\n--------\nItem Level: 80").unwrap();
        assert!(bow.is("Doomfletch", Some("Runeforged Composite Bow")));
        assert!(!bow.is("Doomfletch", Some("Composite Bow")));
        let ring = "Item Class: Rings\nRarity: Rare\nTest Loop\nSapphire Ring\n--------\nItem Level: 80\n--------\n+80 to maximum Life";
        assert!(market(ring).is_none(), "rares have no going price");
    }
}
