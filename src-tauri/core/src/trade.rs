//! Builds trade site searches for items like the one the player copied.

use crate::item::{number, parse_item, Item, Kind, Modifier, Rarity};
use crate::mods::base_name;
use crate::pictures::type_name;
use base64::{engine::general_purpose::URL_SAFE, Engine};
use regex::{Captures, Regex};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap};
use std::sync::LazyLock;

const SITE: &str = "https://www.pathofexile.com/trade2/search/poe2";

struct Stat {
    id: &'static str,
    text: &'static str,
    shape: String,
    /// The text with a number for "an additional", which the site can also search for by number.
    counted: String,
    /// The shape of that, whether singular or plural.
    loose: String,
    /// Changes the item's own armour, damage and so on.
    local: bool,
    /// The only item classes that have it, by how their names end.
    only: Option<&'static str>,
}

/// Every modifier the trade site can search for: its id and text.
pub const TRADE_MODIFIERS: &str = include_str!("../data/trade.tsv");
/// Its other filters, and their options.
pub const TRADE_FILTERS: &str = include_str!("../data/trade-filters.tsv");

static STATS: LazyLock<Vec<Stat>> = LazyLock::new(|| {
    TRADE_MODIFIERS
        .lines()
        .filter(|l| !l.starts_with('#'))
        .filter_map(|l| l.split_once('\t'))
        // Only these are searched for.
        .filter(|(id, _)| id.starts_with("explicit.") || id.starts_with("implicit."))
        .map(|(id, text)| {
            // Which of the two an item has isn't always clear from its text.
            let mut plain = text.trim_end_matches(" (Local)");
            let local = plain != text;
            let mut only = None;
            for (note, class) in [
                (" (Charm)", "Charms"),
                (" (Flask)", "Flasks"),
                (" (Jewel)", "Jewels"),
            ] {
                // Those without a number are marks, such as "Forgemark (Jewel)".
                if let Some(text) = plain.strip_suffix(note).filter(|t| t.contains('#')) {
                    (plain, only) = (text, Some(class));
                }
            }
            let one = !plain.contains('#') && plain.matches("an additional").count() == 1;
            let counted = if one {
                plain.replace("an additional", "# additional")
            } else {
                plain.to_string()
            };
            Stat {
                id,
                text: plain,
                shape: shape(plain),
                loose: loose(&counted),
                counted,
                local,
                only,
            }
        })
        .collect()
});

macro_rules! re {
    ($name:ident, $pattern:expr) => {
        static $name: LazyLock<Regex> = LazyLock::new(|| Regex::new($pattern).unwrap());
    };
}

re!(NUMBER, r"[+-]?(?:\d+(?:\.\d+)?|#)");
re!(RANGED, r"[\d.]+\((-?[\d.]+)-(-?[\d.]+)\)");
// The same in a modifier that isn't rolled yet: "+(40-60) to maximum Life".
re!(UNROLLED, r"\(-?[\d.]+-(-?[\d.]+)\)");
/// What the collected prices add to a modifier that only some of a unique have.
const SOMETIMES: &str = " (not always)";
// What buyers usually look for. The rest start switched off, so they don't narrow the search.
re!(
    WANTED,
    r"(?i)(to maximum (life|mana|energy shield)$|increased maximum (life|mana|energy shield)|resistances?$|spirit|movement speed|rarity of items|to level of|to all attributes|(attack|cast|skill) speed|critical|deflect|damage)"
);
// Contains words from `WANTED`, but few look for it.
re!(
    UNWANTED,
    r"(?i)(thorns|taken|per second|on kill|leech|recouped|duration|reduced|\bwhile\b|\bif you\b|against you)"
);
re!(RESISTANCE, r"^([+-]\d+)% to (.+?) Resistances?$");
// Already part of the armour, evasion and energy shield the item shows, so these start switched off.
re!(
    LOCAL_DEFENCE,
    r"(?i)^(\+\d+ to (armour|evasion rating|maximum energy shield)|\d+% increased (armour|evasion( rating)?|energy shield)((,| and) (armour|evasion( rating)?|energy shield))*)$"
);
// Already part of the DPS, so these do too.
re!(
    LOCAL_DAMAGE,
    r"(?i)^(adds \d+ to \d+ \w+ damage|\d+% increased (physical damage|attack speed))$"
);

// Already part of the critical hit chance the weapon shows.
re!(
    LOCAL_CRITICAL,
    r"(?i)^(\+[\d.]+% to critical hit chance|\d+% increased critical hit chance)$"
);
re!(LOCAL_SPIRIT, r"^\d+% increased Spirit$");

re!(LOWERS, r"(\d%) (reduced|less|slower)\b");
re!(RAISES, r"(#%) (increased|more|faster)\b");

/// The opposite of a modifier that lowers something: "15% increased" for "15% reduced". The site
/// lists most of them only that way, and has "15% reduced" as -15.
fn raised(text: &str) -> Option<String> {
    let opposite = |c: &Captures| {
        let word = match &c[2] {
            "less" => "more",
            "slower" => "faster",
            _ => "increased",
        };
        format!("{} {word}", &c[1])
    };
    // With several, which of them the site turns around isn't certain.
    (LOWERS.find_iter(text).count() == 1).then(|| LOWERS.replace(text, opposite).into_owned())
}

/// The site's text the way the item has it, the other way around from `raised`.
fn lowered(site: &str) -> String {
    let opposite = |c: &Captures| {
        let word = match &c[2] {
            "more" => "less",
            "faster" => "slower",
            _ => "reduced",
        };
        format!("{} {word}", &c[1])
    };
    RAISES.replace(site, opposite).into_owned()
}

/// The text with its numbers taken out, to match modifiers whatever they rolled.
fn shape(text: &str) -> String {
    let words: Vec<_> = text.split_whitespace().collect();
    NUMBER.replace_all(&words.join(" "), "#").to_lowercase()
}

/// The shape without the endings that make a word plural. The site only has "+1 Cooldown Use", and
/// the game writes "+2 Cooldown Uses".
fn loose(text: &str) -> String {
    let shape = shape(text);
    let words = shape.split(' ').map(|w| w.trim_end_matches(['e', 's']));
    words.collect::<Vec<_>>().join(" ")
}

/// The ids of the modifiers that a price check can use for this kind.
fn ids_for(kind: Kind) -> Option<&'static str> {
    match kind {
        Kind::Rune | Kind::Enchant => None, // not part of what the item is
        Kind::Implicit => Some("implicit."),
        _ => Some("explicit."),
    }
}

/// The site's own ids for modifiers that are fractured, by the ones for any other.
static FRACTURED: LazyLock<HashMap<String, &'static str>> = LazyLock::new(|| {
    let ids = TRADE_MODIFIERS.lines().filter_map(|l| l.split('\t').next());
    ids.filter_map(|id| Some((format!("explicit.{}", id.strip_prefix("fractured.")?), id)))
        .collect()
});

/// The most lines the site has in one modifier, and some to spare.
const LONGEST: usize = 8;

/// The item's modifiers, with the lines that are one modifier on the site joined.
fn joined(item: &Item) -> Vec<Modifier> {
    let mut found = vec![];
    let mut rest = &item.mods[..];
    while let Some(first) = rest.first() {
        let alike = rest.iter().take(LONGEST);
        let alike = alike
            .take_while(|m| (m.kind, m.fractured) == (first.kind, first.fractured))
            .count();
        let known = |lines: &usize| {
            let text: Vec<_> = rest[..*lines].iter().map(|m| m.text.as_str()).collect();
            let wanted = shape(&text.join("\n"));
            ids_for(first.kind).is_some_and(|from| {
                STATS
                    .iter()
                    .any(|s| s.id.starts_with(from) && s.shape == wanted)
            })
        };
        let lines = (2..=alike).rev().find(known).unwrap_or(1);
        let (these, others) = rest.split_at(lines);
        let join = |text: fn(&Modifier) -> &String| {
            these
                .iter()
                .map(|m| text(m).as_str())
                .collect::<Vec<_>>()
                .join("\n")
        };
        found.push(Modifier {
            text: join(|m| &m.text),
            ranged: (these.iter().any(|m| m.ranged.is_some()))
                .then(|| join(|m| m.ranged.as_ref().unwrap_or(&m.text))),
            ..first.clone()
        });
        rest = others;
    }
    found
}

/// What `text` rolled where the site's text has a #. The site uses the middle of "# to #".
/// `None` if a number that never changes is different.
fn rolled(text: &str, site: &str) -> Option<Option<f64>> {
    let mut rolls = vec![];
    for (ours, theirs) in NUMBER.find_iter(text).zip(NUMBER.find_iter(site)) {
        let ours = number(ours.as_str().trim_start_matches('+'));
        if theirs.as_str().ends_with('#') {
            rolls.push(ours);
        } else if ours != number(theirs.as_str().trim_start_matches('+')) {
            return None;
        }
    }
    let average = rolls.iter().sum::<f64>() / rolls.len() as f64;
    Some((!rolls.is_empty()).then_some(average))
}

/// How many percent lower than its own roll to accept, where a tier isn't known.
const CLOSE: u32 = 10;

/// The minimums a filter can start with, by the names `src/prices.ts` uses: its own roll, or the
/// lowest of the same tier. Implicits have no tiers, so theirs is their own roll.
fn minimums(filter: &Filter) -> BTreeMap<&'static str, f64> {
    let Some(value) = filter.value.filter(|_| !filter.option) else {
        return BTreeMap::new();
    };
    let tier = match filter.tier {
        _ if filter.kind == Kind::Implicit => value,
        Some((lowest, _)) => lowest,
        None => lower(value, CLOSE),
    };
    BTreeMap::from([("exact", value), ("tier", tier)])
}

/// `value` less a percentage of it, without more decimals than it had.
fn lower(value: f64, percent: u32) -> f64 {
    let decimals = if value.fract() == 0.0 { 1.0 } else { 10.0 };
    let lower = value - value.abs() * f64::from(percent) / 100.0;
    // Without the tiny extra, 72 can come out as 71.99999 and become 71.
    (lower * decimals + 1e-6).floor() / decimals
}

/// `value` of the modifier's text with every number at the bottom of its tier, and at the top.
fn tier_of(m: &Modifier, value: impl Fn(&str) -> Option<f64>) -> Option<(f64, f64)> {
    let ranged = m.ranged.as_ref().filter(|r| RANGED.is_match(r));
    // Some tiers are one number, such as movement speed.
    let ranged = ranged.or(m.tier.map(|_| &m.text))?;
    let end = |which| value(&RANGED.replace_all(ranged, which));
    let (first, last) = (end("$1")?, end("$2")?);
    // The game writes some the other way around: "26(30-25)% less Cooldown Recovery Rate".
    Some((first.min(last), first.max(last)))
}

/// See `Filter::ranges`.
fn ranges(m: &Modifier) -> Vec<(f64, f64)> {
    let ranged = m.ranged.as_deref().unwrap_or_default();
    let each = RANGED.captures_iter(ranged).map(|c| {
        // "-6(12-6)%" rolls from -12 to -6.
        let sign = match ranged[..c.get(0).unwrap().start()].ends_with('-') {
            true => -1.0,
            false => 1.0,
        };
        let (a, b) = (number(&c[1]) * sign, number(&c[2]) * sign);
        // The game writes some the other way around.
        (a.min(b), a.max(b))
    });
    each.filter(|(low, high)| low < high).collect()
}

/// What a modifier adds to total elemental resistance, if that is all it does.
fn elemental_resistance(text: &str) -> Option<f64> {
    let c = RESISTANCE.captures(text)?;
    let elements = match &c[2] {
        "all Elemental" => 3,
        kinds => {
            let kinds: Vec<_> = kinds.split(" and ").collect();
            if !kinds
                .iter()
                .all(|k| matches!(*k, "Fire" | "Cold" | "Lightning"))
            {
                return None;
            }
            kinds.len()
        }
    };
    Some(number(c[1].trim_start_matches('+')) * elements as f64)
}

/// The site's name for a kind of item. Not all of them: others are searched for by type.
fn category(class: &str) -> Option<&'static str> {
    Some(match class {
        "Jewels" => "jewel",
        "Tablet" => "map.tablet",
        "Waystones" => "map.waystone",
        "Relics" => "sanctum.relic",
        "Rings" => "accessory.ring",
        "Amulets" => "accessory.amulet",
        "Belts" => "accessory.belt",
        "Helmets" => "armour.helmet",
        "Body Armours" => "armour.chest",
        "Gloves" => "armour.gloves",
        "Boots" => "armour.boots",
        "Shields" => "armour.shield", // before 1.0 split them
        "Tower Shields" => "armour.towershield",
        "Crest Shields" => "armour.crestshield",
        "Targes" => "armour.targe",
        "Bucklers" => "armour.buckler",
        "Foci" => "armour.focus",
        "Quivers" => "armour.quiver",
        "Bows" => "weapon.bow",
        "Crossbows" => "weapon.crossbow",
        "Quarterstaves" => "weapon.warstaff",
        "Staves" => "weapon.staff",
        "Spears" => "weapon.spear",
        "Flails" => "weapon.flail",
        "Wands" => "weapon.wand",
        "Sceptres" => "weapon.sceptre",
        "Talismans" => "weapon.talisman",
        "Daggers" => "weapon.dagger",
        "Claws" => "weapon.claw",
        "Traps" => "weapon.trap",
        "Fishing Rods" => "weapon.rod",
        "One Hand Maces" => "weapon.onemace",
        "Two Hand Maces" => "weapon.twomace",
        "One Hand Swords" => "weapon.onesword",
        "Two Hand Swords" => "weapon.twosword",
        "One Hand Axes" => "weapon.oneaxe",
        "Two Hand Axes" => "weapon.twoaxe",
        _ => return None,
    })
}

/// Whether an item has armour, damage and so on of its own, which its modifiers can change.
fn has_own_totals(class: &str) -> bool {
    !matches!(class, "Rings" | "Amulets" | "Belts" | "Quivers" | "Jewels")
}

/// Whether the type matters more than any modifier, such as the tier of a waystone.
fn priced_by_type(class: &str) -> bool {
    matches!(class, "Tablet" | "Waystones" | "Relics")
}

/// Buyers look for a waystone's tier. Its modifiers only make the map harder.
fn is_waystone(item: &Item) -> bool {
    item.class == "Waystones"
}

/// Which part of a search a filter belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Place {
    /// One of the modifiers that count towards `Search::need`.
    Stat,
    Equipment,
    Type,
    /// Yes or no.
    Misc(bool),
    /// The exact item type.
    Base,
    /// The same rarity, instead of any but unique.
    Rarity,
    AreaLevel,
    /// The level and attributes it takes to wear it.
    Requirement,
    /// What a waystone shows about its map.
    Map,
    /// What an Inscribed Ultimatum says about its trial.
    Hint(&'static str),
}

/// The tier of a modifier that a filter covers.
#[derive(Debug, Clone, Serialize)]
pub struct Level {
    /// 1 is the best.
    pub tier: usize,
    pub tiers: Option<usize>,
    /// See `Modifier::part`.
    #[serde(skip)]
    part: Option<usize>,
}

/// The tiers of some modifiers. Lines of one modifier share theirs.
fn levels<'a>(mods: impl IntoIterator<Item = &'a Modifier>) -> Vec<Level> {
    let mut found = vec![];
    for m in mods {
        let (tiers, part) = (m.tiers, m.part);
        add_levels(&mut found, m.tier.map(|tier| Level { tier, tiers, part }));
    }
    found
}

fn add_levels(found: &mut Vec<Level>, more: impl IntoIterator<Item = Level>) {
    for level in more {
        if level.part.is_none() || found.iter().all(|l| l.part != level.part) {
            found.push(level);
        }
    }
}

/// One thing to search for, which can be switched off or made less strict.
#[derive(Debug, Clone, Serialize)]
pub struct Filter {
    pub text: String,
    /// What the item has, if it has a number.
    pub value: Option<f64>,
    /// The lowest and highest to accept. `None` accepts any.
    pub min: Option<f64>,
    pub max: Option<f64>,
    /// See `minimums`. Empty for what is about the item itself.
    pub minimums: BTreeMap<&'static str, f64>,
    /// The lowest and highest roll of the modifier's tier, if that is known.
    pub tier: Option<(f64, f64)>,
    /// What each number in it can roll, for uniques. Leaves out those that are always the same.
    pub ranges: Vec<(f64, f64)>,
    /// The tier of each modifier in it, if known.
    pub levels: Vec<Level>,
    /// The kind of modifier, to show it in the same order as the item does.
    pub kind: Kind,
    pub on: bool,
    /// Counts towards `Search::need`. The others are always needed while they are on.
    pub counted: bool,
    /// About the item itself, such as its item level, not what it gives.
    pub option: bool,
    /// What its modifiers add up to, such as its armour, DPS or critical hit chance.
    pub total: bool,
    /// Its number is the highest to accept instead of the lowest.
    pub at_most: bool,
    /// Which row of buttons it is in. Empty for modifiers.
    pub row: &'static str,
    /// Adds up modifiers of any kind, such as every elemental resistance.
    pub sum: bool,
    /// What it would be without quality: the part quality improves, then the rest. Only for totals.
    pub plain: Option<(f64, f64)>,
    /// Whether it has to be fractured, which is always needed while it is on. `None` if the site
    /// can't search for that, such as for a total.
    pub fractured: Option<bool>,
    /// The site's ids for it when it is fractured.
    #[serde(skip)]
    fracture: Vec<&'static str>,
    /// The ids of the modifiers a sum adds up. Empty if one of them isn't certain.
    #[serde(skip)]
    parts: Vec<&'static str>,
    /// The site has it as its opposite, below zero. The numbers here are the item's own: a minimum
    /// of 15 for "15% reduced" is a maximum of -15 there.
    #[serde(skip)]
    negative: bool,
    /// Its id once it is the sum of several modifiers.
    #[serde(skip)]
    total_id: Option<&'static str>,
    #[serde(skip)]
    place: Place,
    /// The site's ids for it. Usually one: when there are more, an item only ever has one of them.
    #[serde(skip)]
    ids: Vec<&'static str>,
}

impl Filter {
    fn is_fractured(&self) -> bool {
        self.on && self.fractured == Some(true)
    }

    /// Whether it is one of those that `Search::need` is about.
    fn is_counted(&self) -> bool {
        self.on && self.counted && !self.is_fractured()
    }
}

/// How sellers trade, named as the player's setting saves it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Listings {
    /// Bought on the site, without the seller.
    #[default]
    Instant,
    InPerson,
    Both,
}

impl Listings {
    /// The site's name for it. Sellers met in person have to be online in the league.
    fn status(self) -> &'static str {
        match self {
            Self::Instant => "securable",
            Self::InPerson => "onlineleague",
            Self::Both => "available",
        }
    }
}

/// A search for items like one the player copied.
#[derive(Debug, Clone, Serialize)]
pub struct Search {
    pub filters: Vec<Filter>,
    /// How many of the counted filters an item needs. All of them would find almost nothing.
    pub need: usize,
    pub listings: Listings,
    /// What an unidentified unique could have: each modifier, and whether it is implicit. Their
    /// filters are only there after `could_have`.
    pub possible: Vec<(String, bool)>,
    /// Asks for the modifiers a sum adds up instead of the sum, unless that has a limit. Items need
    /// all of them. Otherwise any roll of Fire Resistance would find Cold Resistance too.
    #[serde(skip)]
    same_modifiers: bool,
    /// What was done to other items but not to this one, by the site's names. Those are left out.
    #[serde(skip)]
    without: Vec<&'static str>,
    #[serde(skip)]
    name: Option<String>,
    #[serde(skip)]
    base: Option<String>,
    #[serde(skip)]
    category: Option<&'static str>,
    #[serde(skip)]
    unique: bool,
    /// The game doesn't give it a rarity, so the search doesn't either.
    #[serde(skip)]
    no_rarity: bool,
    /// An unidentified unique the player named is worth what identified ones cost.
    #[serde(skip)]
    identified: bool,
}

/// What the player changed in a search. Has every filter, in the same order.
#[derive(Debug, Clone, Deserialize)]
pub struct Choice {
    /// Whether it is on, its minimum and maximum, and whether it has to be fractured.
    pub filters: Vec<(bool, Option<f64>, Option<f64>, bool)>,
    pub need: usize,
    pub listings: Listings,
    /// See `Search::possible`.
    pub possible: Vec<(String, bool)>,
    pub same_modifiers: bool,
}

fn filter(text: &str, value: Option<f64>, ids: Vec<&'static str>) -> Filter {
    Filter {
        text: text.to_string(),
        value,
        min: value,
        max: None,
        minimums: BTreeMap::new(),
        tier: None,
        ranges: vec![],
        levels: vec![],
        kind: Kind::Other,
        on: true,
        counted: true,
        option: false,
        total: false,
        at_most: false,
        row: "",
        sum: false,
        plain: None,
        fractured: None,
        fracture: vec![],
        parts: vec![],
        negative: false,
        total_id: None,
        place: Place::Stat,
        ids,
    }
}

/// A filter for something about the item itself. One with a number has the item's own as its
/// minimum. It starts on if it is `wanted`.
fn option(text: &str, value: Option<f64>, wanted: bool, place: Place, id: &'static str) -> Filter {
    Filter {
        on: wanted,
        counted: false,
        option: true,
        place,
        row: row(place, id),
        ..filter(text, value, vec![id])
    }
}

/// See `Filter::row`.
fn row(place: Place, id: &str) -> &'static str {
    match (place, id) {
        (Place::Requirement, _) => "Requires",
        (Place::Map, _) => "Map",
        (_, "dps" | "pdps" | "edps" | "crit" | "aps") => "Damage",
        (_, "ar" | "ev" | "es" | "ward" | "block") => "Defences",
        _ => "Item",
    }
}

/// See `Extras::shown`.
fn shown(item: &Item, id: &str) -> Option<f64> {
    let mut all = item.extras.shown.iter();
    all.find(|(of, _)| *of == id).map(|(_, value)| *value)
}

/// Whether a modifier is already part of a number the item shows, such as its armour or DPS.
fn in_total(item: &Item, m: &Modifier) -> bool {
    let shows = |names: &[&str]| {
        item.properties
            .iter()
            .any(|(n, _)| names.contains(&n.as_str()))
    };
    item.rarity != Rarity::Unique
        && ((LOCAL_DEFENCE.is_match(&m.text) && shows(&["Armour", "Evasion", "Energy Shield"]))
            || (LOCAL_DAMAGE.is_match(&m.text) && shows(&["DPS"]))
            || (LOCAL_CRITICAL.is_match(&m.text) && shown(item, "crit").is_some())
            || (LOCAL_SPIRIT.is_match(&m.text) && shown(item, "spirit").is_some()))
}

/// The site's own total for a modifier that is on an item more than once, if it has one. It has none
/// for armour or evasion, but it adds up modifiers with the same text by itself.
fn pseudo(site: &str) -> Option<&'static str> {
    Some(match site.trim_start_matches('+') {
        "# to maximum Life" => "pseudo.pseudo_total_life",
        "# to maximum Mana" => "pseudo.pseudo_total_mana",
        "# to Strength" => "pseudo.pseudo_total_strength",
        "# to Dexterity" => "pseudo.pseudo_total_dexterity",
        "# to Intelligence" => "pseudo.pseudo_total_intelligence",
        "# to all Attributes" => "pseudo.pseudo_total_all_attributes",
        "#% to Chaos Resistance" => "pseudo.pseudo_total_chaos_resistance",
        "#% increased Movement Speed" => "pseudo.pseudo_increased_movement_speed",
        "#% increased maximum Energy Shield" => "pseudo.pseudo_increased_energy_shield",
        _ => return None,
    })
}

/// A filter for each modifier the site knows. Ones with the same text are added up.
fn modifiers(item: &Item) -> Vec<Filter> {
    let mut found: Vec<Filter> = vec![];
    let mut add = |new: Filter, site: &str| {
        // A fractured one stays on its own, to search for it as fractured.
        let apart = |f: &Filter| f.fractured == Some(true);
        let alike = |f: &&mut Filter| {
            f.ids == new.ids && f.negative == new.negative && !apart(f) && !apart(&new)
        };
        let Some(same) = found.iter_mut().find(alike) else {
            found.push(new);
            return;
        };
        let total = same.value.zip(new.value).map(|(a, b)| a + b);
        let text = match total {
            Some(total) if site.matches('#').count() == 1 => site.replace('#', &total.to_string()),
            _ => same.text.clone(),
        };
        // One without a known tier counts as what it rolled.
        let tier = |f: &Filter| f.tier.or(f.value.map(|v| (lower(v, CLOSE), v)));
        let tiers = tier(same).zip(tier(&new));
        let known = same.tier.is_some() || new.tier.is_some();
        let mut levels = std::mem::take(&mut same.levels);
        add_levels(&mut levels, new.levels);
        let mut parts = std::mem::take(&mut same.parts);
        if parts.is_empty() || new.parts.is_empty() {
            parts.clear();
        } else {
            parts.extend(new.parts);
            parts.sort_unstable();
            parts.dedup();
        }
        *same = Filter {
            negative: same.negative,
            total_id: pseudo(site),
            levels,
            parts,
            // With an implicit in it, it still belongs with the prefixes or suffixes.
            kind: same.kind.max(new.kind),
            tier: tiers.filter(|_| known).map(|(a, b)| (a.0 + b.0, a.1 + b.1)),
            on: same.on || new.on,
            ..filter(&text, total, std::mem::take(&mut same.ids))
        };
    };
    for m in &joined(item) {
        let Some(from) = ids_for(m.kind) else {
            continue;
        };
        if item.rarity != Rarity::Unique && !m.fractured {
            if let Some(total) = elemental_resistance(&m.text) {
                let site = "+#% Elemental Resistance";
                let text = site.replace('#', &total.to_string());
                let id = "pseudo.pseudo_total_elemental_resistance";
                let own = shape(&m.text);
                let known = STATS
                    .iter()
                    .filter(|s| s.id.starts_with(from) && s.shape == own);
                let parts: Vec<_> = known.map(|s| s.id).collect();
                let new = Filter {
                    parts: if parts.len() == 1 { parts } else { vec![] },
                    tier: tier_of(m, elemental_resistance),
                    levels: levels([m]),
                    kind: m.kind,
                    ..filter(&text, Some(total), vec![id])
                };
                add(new, site);
                continue;
            }
        }
        let fits = |s: &&Stat| {
            s.id.starts_with(from) && s.only.is_none_or(|class| item.class.ends_with(class))
        };
        let known = |text: &str| -> Vec<_> {
            let wanted = shape(text);
            let exact = STATS.iter().filter(fits).filter(|s| s.shape == wanted);
            let exact = exact.filter_map(|s| Some((s, rolled(text, s.text)?)));
            let exact: Vec<_> = exact.collect();
            if !exact.is_empty() {
                return exact;
            }
            let wanted = loose(text);
            let close = STATS.iter().filter(fits).filter(|s| s.loose == wanted);
            close
                .filter_map(|s| Some((s, rolled(text, &s.counted)?)))
                .collect()
        };
        let mut same = known(&m.text);
        let mut negative = false;
        if let Some(text) = raised(&m.text).filter(|_| same.is_empty()) {
            same = known(&text);
            // Only the number that is turned around can be a limit.
            same.retain(|(s, _)| {
                s.counted.matches('#').count() == 1 && RAISES.is_match(&s.counted)
            });
            negative = true;
        }
        // Fewer ids matter: the site refuses a search that is too complex.
        if in_total(item, m) && same.iter().any(|(s, _)| s.local) {
            same.retain(|(s, _)| s.local);
        }
        if !has_own_totals(&item.class) && same.iter().any(|(s, _)| !s.local) {
            same.retain(|(s, _)| !s.local);
        }
        if let Some((stat, value)) = same.first() {
            let ids: Vec<_> = same.iter().map(|(s, _)| s.id).collect();
            let fracture: Vec<_> = ids
                .iter()
                .filter_map(|id| FRACTURED.get(*id).copied())
                .collect();
            // The game can't fracture uniques.
            let can = !fracture.is_empty() && (m.fractured || item.rarity != Rarity::Unique);
            let fractured = can.then_some(m.fractured);
            // The numbers on different lines have nothing to do with each other.
            let one = !m.text.contains('\n') || stat.counted.matches('#').count() == 1;
            // With "an additional", there is no number to compare.
            let site = if stat.shape == shape(&m.text) {
                stat.text
            } else {
                &stat.counted
            };
            let new = Filter {
                tier: tier_of(m, |text| rolled(text, site).flatten()).filter(|_| one),
                ranges: if item.rarity == Rarity::Unique {
                    ranges(m)
                } else {
                    vec![]
                },
                levels: levels([m]),
                kind: m.kind,
                on: fractured == Some(true)
                    || (m.kind != Kind::Implicit
                        && !in_total(item, m)
                        && WANTED.is_match(&m.text)
                        && !UNWANTED.is_match(&m.text)),
                fractured,
                fracture,
                parts: if ids.len() == 1 { ids.clone() } else { vec![] },
                negative,
                ..filter(&m.text, value.filter(|_| one), ids)
            };
            if negative {
                add(new, &lowered(site));
            } else {
                add(new, site);
            }
        }
    }
    for sum in &mut found {
        if let Some(id) = sum.total_id {
            sum.ids = vec![id];
        }
        sum.sum = sum.ids.iter().any(|id| id.starts_with("pseudo."));
    }
    found.sort_by_key(|f| (f.sum, f.kind));
    found
}

/// The quality to compare an item's totals at. The site uses 20%, unless an item is corrupted and
/// can't get it.
fn usual_quality(item: &Item) -> f64 {
    let quality = item.extras.quality;
    if corrupted(item) {
        quality
    } else {
        quality.max(20.0)
    }
}

/// What the item's modifiers add up to, at that quality if it matters. Armour and so on start off:
/// they would leave out too many items.
fn totals(item: &Item) -> Vec<Filter> {
    let now = 1.0 + item.extras.quality / 100.0;
    let usual = 1.0 + usual_quality(item) / 100.0;
    let extras = &item.extras;
    let total = |text: &str, id, on, value| Filter {
        on,
        total: true,
        counted: false,
        place: Place::Equipment,
        row: row(Place::Equipment, id),
        ..filter(text, Some(value), vec![id])
    };
    // The part quality improves, then the rest.
    let improved = |text: &str, id, on, improves: f64, rest: f64| {
        let plain = (improves / now, rest);
        // Without the tiny extra, 240 can come out as 239.99999.
        let value = (plain.0 * usual + plain.1 + 1e-6).floor();
        Filter {
            plain: Some(plain),
            ..total(text, id, on, value)
        }
    };
    let property = |name: &str| {
        let mut all = item.properties.iter();
        all.find(|(n, _)| n == name).map(|(_, value)| number(value))
    };
    let mut found = vec![];
    for (name, id) in [("Armour", "ar"), ("Evasion", "ev"), ("Energy Shield", "es")] {
        found.extend(property(name).map(|value| improved(name, id, false, value, 0.0)));
    }
    found.extend(shown(item, "ward").map(|ward| improved("Runic Ward", "ward", false, ward, 0.0)));
    found.extend(shown(item, "block").map(|block| total("Block", "block", false, block)));
    if let Some(all) = property("DPS") {
        let (physical, elemental) = (extras.physical_dps, extras.elemental_dps);
        // With one kind of damage, the total would say the same.
        let only = |part: f64| all - part < 0.1;
        let mixed = !only(physical) && !only(elemental);
        if mixed {
            found.push(improved("Total DPS", "dps", true, physical, all - physical));
        }
        if physical > 0.0 {
            found.push(improved("Physical DPS", "pdps", !mixed, physical, 0.0));
        }
        if elemental > 0.0 {
            found.push(improved("Elemental DPS", "edps", !mixed, 0.0, elemental));
        }
    }
    // Most weapons of a kind have the same chance, so it matters once a modifier raises it.
    let raised = item.mods.iter().any(|m| LOCAL_CRITICAL.is_match(&m.text));
    found.extend(shown(item, "crit").map(|crit| total("Crit", "crit", raised, crit)));
    found.extend(shown(item, "aps").map(|speed| total("Attacks per Second", "aps", false, speed)));
    found.extend(shown(item, "spirit").map(|spirit| total("Spirit", "spirit", true, spirit)));
    found
}

/// What it takes to wear it, to find items the player can wear too. None of it starts on.
fn requirements(item: &Item) -> impl Iterator<Item = Filter> + '_ {
    item.extras.requires.iter().map(|(id, value)| {
        let name = match *id {
            "lvl" => "Level",
            "str" => "Str",
            "dex" => "Dex",
            _ => "Int",
        };
        let text = format!("Requires {name}");
        Filter {
            at_most: true,
            min: None,
            max: Some(*value),
            ..option(&text, Some(*value), false, Place::Requirement, id)
        }
    })
}

/// What a waystone shows about its map. Its price depends the most on the first two.
fn map(item: &Item) -> impl Iterator<Item = Filter> + '_ {
    let all = [
        ("Waystone Drop Chance", "map_bonus", true),
        ("Pack Size", "map_packsize", true),
        ("Item Rarity", "map_iir", false),
        ("Monster Rarity", "map_rare_monsters", false),
        ("Monster Effectiveness", "map_magic_monsters", false),
        ("Revives", "map_revives", false),
    ];
    let all = all.into_iter().filter(|_| is_waystone(item));
    all.filter_map(|(text, id, on)| {
        let value = Some(shown(item, id)?);
        Some(option(text, value, on, Place::Map, id))
    })
}

/// See `Search::without`.
fn missing(item: &Item) -> Vec<&'static str> {
    let marked = |mark| item.extras.marks.contains(&mark);
    [
        // Players can choose for uniques: see `options`.
        (
            "corrupted",
            corrupted(item) || item.rarity == Rarity::Unique,
        ),
        ("mirrored", marked("Mirrored")),
        ("sanctified", marked("Sanctified")),
        ("fractured_item", item.mods.iter().any(|m| m.fractured)),
    ]
    .into_iter()
    .filter_map(|(id, has)| (!has).then_some(id))
    .collect()
}

fn corrupted(item: &Item) -> bool {
    item.extras.marks.iter().any(|m| m.ends_with("Corrupted"))
}

/// Its type and rarity, what was done to it, then its item level, sockets and quality. Only what it
/// has, and in the order the app shows them.
fn options(item: &Item, quality: f64, base: Option<&str>, category: Option<&str>) -> Vec<Filter> {
    let extras = &item.extras;
    let normal = item.rarity == Rarity::Normal;
    let mut found = vec![];
    if let Some(base) = base.filter(|_| category.is_some()) {
        found.push(option(
            &format!("Base: {base}"),
            None,
            normal || priced_by_type(&item.class),
            Place::Base,
            "",
        ));
    }
    let rarity = match item.rarity {
        // Gems and other things without a rarity count as normal too.
        Rarity::Normal if self::category(&item.class).is_some() => Some(("Normal", "normal")),
        Rarity::Magic => Some(("Magic", "magic")),
        Rarity::Rare => Some(("Rare", "rare")),
        _ => None,
    };
    if let Some((name, id)) = rarity {
        // Some orbs only work on normal items, so those can be worth more than magic ones.
        let text = format!("Rarity: {name}");
        found.push(option(&text, None, true, Place::Rarity, id));
    }
    if item.rarity == Rarity::Unique {
        // Some buy them unidentified, for a chance at better rolls.
        let on = item.unidentified;
        found.push(option(
            "Unidentified",
            None,
            on,
            Place::Misc(false),
            "identified",
        ));
    }
    if corrupted(item) {
        let place = Place::Misc(true);
        found.push(option("Corrupted", None, true, place, "corrupted"));
    } else if item.rarity == Rarity::Unique {
        let place = Place::Misc(false);
        found.push(option("Not Corrupted", None, true, place, "corrupted"));
    }
    for (mark, id) in [
        ("Twice Corrupted", "twice_corrupted"),
        ("Mirrored", "mirrored"),
        ("Sanctified", "sanctified"),
    ] {
        if extras.marks.contains(&mark) {
            found.push(option(mark, None, true, Place::Misc(true), id));
        }
    }
    if extras.desecrated {
        let place = Place::Misc(true);
        found.push(option("Desecrated", None, false, place, "desecrated"));
    }
    if extras.level > 0.0 {
        // It only matters for crafting, which is what normal items are for.
        let level = Some(extras.level);
        let on = normal && !is_waystone(item);
        found.push(option("Item Level", level, on, Place::Type, "ilvl"));
    }
    if extras.sockets > 0 {
        let (value, on) = (Some(extras.sockets as f64), normal);
        let (id, text) = ("rune_sockets", format!("Sockets {}", extras.sockets));
        found.push(option(&text, value, on, Place::Equipment, id));
    }
    if quality > 0.0 {
        let quality = Some(quality);
        found.push(option("Quality", quality, false, Place::Type, "quality"));
    }
    found.extend(requirements(item));
    found.extend(map(item));
    found
}

/// The text of a modifier that isn't rolled yet, with a # for each number that will be.
fn unrolled(m: &Modifier) -> String {
    let ranged = m.ranged.as_deref().unwrap_or(&m.text);
    let text = RANGED.replace_all(ranged, |c: &Captures| {
        if c[1] == c[2] { &c[1] } else { "#" }.to_string()
    });
    text.into_owned()
}

impl Search {
    /// For what opens a trial, such as a Djinn Barya. The game calls its rarity "Currency", but it is
    /// worth more at a higher level, so it has no going price.
    fn trial(item: &Item) -> Option<Self> {
        let extras = &item.extras;
        let level = Some(extras.area_level).filter(|level| *level > 0.0)?;
        let place = Place::AreaLevel;
        let mut filters = vec![option("Area Level", Some(level), true, place, "area_level")];
        if let Some(hint) = extras.hint {
            let (text, place) = (format!("Hint: {hint}"), Place::Hint(hint));
            filters.insert(0, option(&text, None, true, place, "ultimatum_hint"));
        }
        Some(Self {
            filters,
            need: 0,
            listings: Listings::default(),
            possible: vec![],
            same_modifiers: false,
            without: vec![],
            name: None,
            base: Some(item.name.clone()),
            category: None,
            unique: false,
            no_rarity: true,
            identified: false,
        })
    }

    /// `None` if there is no useful search for it.
    pub(crate) fn new(item: &Item) -> Option<Self> {
        if item.extras.currency {
            return Self::trial(item);
        }
        let unique = item.rarity == Rarity::Unique;
        let (name, last) = match item.name.split_once(", ") {
            Some((name, base)) => (Some(name), Some(base)),
            None => (None, None),
        };
        let other = || self::category(&item.class).and_then(|_| type_name(&item.name));
        let base = last.or_else(|| base_name(&item.name)).or_else(other);
        let mut filters = modifiers(item);
        let count = filters.len();
        // Rolls matter more than the exact type, unless there aren't any.
        let category = category(&item.class).filter(|_| !unique && count > 0);
        if category.is_none() && base.is_none() {
            return None;
        }
        let by_name = unique || is_waystone(item);
        if by_name {
            // Every one has the lowest rolls, so it is priced by its name until a roll is chosen.
            filters.iter_mut().for_each(|f| f.on = false);
        }
        let mut totals = totals(item);
        let nothing = |filters: &[Filter]| !filters.iter().any(|f| f.on);
        if !by_name && nothing(&filters) {
            // What few look for is better than nothing. If all it has is armour, that is what counts.
            let own = |f: &Filter| {
                let same = |m: &Modifier| shape(&m.text) == shape(&f.text);
                !item.mods.iter().any(|m| same(m) && in_total(item, m))
            };
            let others = filters.iter_mut().filter(|f| own(f));
            others.for_each(|f| f.on = true);
            if nothing(&filters) {
                let defences = totals.iter_mut();
                let defences = defences.filter(|f| matches!(f.ids[0], "ar" | "ev" | "es"));
                defences.for_each(|f| f.on = true);
            }
        }
        let on = filters.iter().filter(|f| f.is_counted()).count();
        if unique || count == 0 {
            totals.clear();
        }
        // The one its totals are for, or else its own.
        let quality = if totals.is_empty() {
            item.extras.quality
        } else {
            usual_quality(item)
        };
        filters.splice(0..0, totals);
        filters.extend(options(item, quality, base, category));
        for filter in &mut filters {
            filter.minimums = minimums(filter);
        }
        let mut search = Self {
            filters,
            // Up to three are few enough to want them all.
            need: on - on / 4,
            listings: Listings::default(),
            possible: vec![],
            same_modifiers: false,
            without: missing(item),
            name: name.filter(|_| unique).map(str::to_string),
            base: base.map(str::to_string),
            category,
            unique,
            no_rarity: false,
            identified: unique && item.unidentified && name.is_some(),
        };
        let has_tiers = matches!(item.rarity, Rarity::Magic | Rarity::Rare);
        search.accept(if has_tiers { "tier" } else { "exact" });
        Some(search)
    }

    /// For text copied from the game.
    pub fn of(text: &str) -> Option<Self> {
        Self::new(&parse_item(text)?)
    }

    /// Adds what an unidentified unique could have, to search for identified ones with it.
    pub fn could_have(&mut self, text: &str, possible: &[(String, bool)]) {
        let Some(mut item) = parse_item(text).filter(|item| item.unidentified) else {
            return;
        };
        let unrolled_mods = possible.iter().map(|(text, implicit)| {
            let text = text.trim_end_matches(SOMETIMES);
            Modifier {
                // The highest is never below zero, so it reads like one that was rolled.
                text: UNROLLED.replace_all(text, "$1").into_owned(),
                ranged: Some(UNROLLED.replace_all(text, "$1$0").into_owned()),
                kind: if *implicit {
                    Kind::Implicit
                } else {
                    Kind::Unique
                },
                fractured: false,
                part: None,
                tier: None,
                tiers: None,
            }
        });
        item.mods = unrolled_mods.collect();
        for m in joined(&item) {
            item.mods = vec![m.clone()];
            // Those the site can't search for are still worth knowing about.
            let only_text = || Filter {
                kind: m.kind,
                counted: false,
                ranges: ranges(&m),
                ..filter("", None, vec![])
            };
            let mut new = modifiers(&item).pop().unwrap_or_else(only_text);
            // The game already shows some of them.
            if self.filters.iter().any(|f| f.counted && f.ids == new.ids) {
                continue;
            }
            new.on = false;
            new.min = None;
            if new.ranges.is_empty() {
                new.value = None; // always the same
            }
            new.text = unrolled(&m);
            self.filters.push(new);
        }
        self.filters.sort_by_key(|f| (f.option, f.kind));
        self.possible = possible.to_vec();
    }

    /// Sets every minimum to one of `minimums`.
    fn accept(&mut self, values: &str) {
        for filter in &mut self.filters {
            filter.min = filter.minimums.get(values).copied().or(filter.min);
        }
    }

    pub fn choose(&mut self, choice: &Choice) {
        for (filter, (on, min, max, fractured)) in self.filters.iter_mut().zip(&choice.filters) {
            filter.on = *on;
            // Only a number can have a different one.
            filter.min = filter.value.and(*min);
            filter.max = filter.value.and(*max);
            filter.fractured = filter.fractured.and(Some(*fractured));
        }
        self.need = choice.need;
        self.listings = choice.listings;
        self.same_modifiers = choice.same_modifiers;
    }

    /// The search as the site writes it.
    pub fn query(&self) -> Value {
        let rarity = if self.unique { "unique" } else { "nonunique" };
        let mut kind = json!({ "rarity": { "option": rarity } });
        if self.no_rarity {
            kind = json!({});
        }
        // The exact type is enough on its own, and the site refuses a search that is too complex.
        let chosen = |f: &Filter| f.on && f.place == Place::Base;
        let same_base = self.category.is_none() || self.filters.iter().any(chosen);
        let base = self.base.as_ref().filter(|_| same_base);
        if let Some(category) = self.category.filter(|_| base.is_none()) {
            kind["category"] = json!({ "option": category });
        }
        let mut query = json!({
            "status": { "option": self.listings.status() },
            "filters": {
                "type_filters": { "filters": kind },
                // One listing for each seller, so that ten are enough for an estimate.
                "trade_filters": { "filters": { "collapse": { "option": "true" } } },
            },
        });
        if let Some(name) = &self.name {
            query["name"] = json!(name);
        }
        if let Some(base) = base {
            query["type"] = json!(base);
        }

        let fractured = self.filters.iter().any(Filter::is_fractured);
        for id in &self.without {
            if fractured && *id == "fractured_item" {
                continue;
            }
            query["filters"]["misc_filters"]["filters"][*id] = json!({ "option": "false" });
        }

        if self.identified {
            query["filters"]["misc_filters"]["filters"]["identified"] = json!({ "option": "true" });
        }

        let by_parts = |f: &Filter| {
            self.same_modifiers && f.sum && !f.parts.is_empty() && f.min.or(f.max).is_none()
        };
        let counted = || {
            let all = self.filters.iter().filter(|f| f.is_counted());
            all.filter(|f| !by_parts(f))
        };
        let most = counted().count();
        let needed = self.filters.iter().filter(|f| f.is_counted()).count() - most;
        let need = self.need.saturating_sub(needed);
        // The site refuses a search that is too complex, and "count" costs more than "and".
        let need_all = need >= most && counted().all(|f| f.ids.len() == 1);
        // What an item must have, and what it must have some of. Both are in the app's order.
        let mut all = vec![];
        let mut some = vec![];
        let mut groups = vec![];
        for filter in self.filters.iter().filter(|f| f.on) {
            let mut range = json!({});
            let (mut min, mut max) = (filter.min, filter.max);
            if filter.negative {
                let opposite = |value: f64| 0.0 - value;
                // Without a limit, zero still leaves out items that have more of it instead.
                (min, max) = (max.map(opposite), Some(min.map_or(0.0, opposite)));
            }
            for (end, value) in [("min", min), ("max", max)] {
                if let Some(value) = value {
                    range[end] = json!(value);
                }
            }
            let any = range == json!({});
            if filter.is_fractured() {
                let ids = filter.fracture.iter();
                let these: Vec<_> = ids.map(|id| json!({ "id": id, "value": range })).collect();
                if these.len() == 1 {
                    all.extend(these);
                } else {
                    groups
                        .push(json!({ "type": "count", "value": { "min": 1 }, "filters": these }));
                }
                continue;
            }
            if by_parts(filter) {
                all.extend(filter.parts.iter().map(|id| json!({ "id": id })));
                continue;
            }
            let stats = if need_all { &mut all } else { &mut some };
            for id in &filter.ids {
                let group = match filter.place {
                    Place::Stat if any => {
                        stats.push(json!({ "id": id }));
                        continue;
                    }
                    Place::Stat => {
                        stats.push(json!({ "id": id, "value": range }));
                        continue;
                    }
                    Place::Base => continue,
                    Place::Rarity => {
                        range = json!({ "option": id });
                        query["filters"]["type_filters"]["filters"]["rarity"] = range.clone();
                        continue;
                    }
                    Place::Misc(yes) => {
                        range = json!({ "option": yes.to_string() });
                        "misc_filters"
                    }
                    Place::Hint(hint) => {
                        range = json!({ "option": hint });
                        "map_filters"
                    }
                    // Any armour or DPS is the same as not asking.
                    _ if any => continue,
                    Place::AreaLevel => "misc_filters",
                    Place::Map => "map_filters",
                    Place::Requirement => "req_filters",
                    Place::Equipment => "equipment_filters",
                    Place::Type => "type_filters",
                };
                query["filters"][group]["filters"][*id] = range.clone();
            }
        }
        if !all.is_empty() {
            groups.insert(0, json!({ "type": "and", "filters": all }));
        }
        if !some.is_empty() {
            let need = need.clamp(1, most);
            let these = json!({ "type": "count", "value": { "min": need }, "filters": some });
            groups.push(these);
        }
        if groups.is_empty() {
            groups.push(json!({ "type": "and", "filters": [] }));
        }
        query["stats"] = json!(groups);
        query
    }

    /// The address of this search on the site, which reads it from the end of the address.
    pub fn address(&self, league: &str) -> String {
        let search = URL_SAFE.encode(gzip(self.query().to_string().as_bytes()));
        format!("{SITE}/{}/{search}", encode(league))
    }
}

/// Makes a league's name safe to put in an address.
pub fn encode(league: &str) -> String {
    league
        .bytes()
        .map(|b| match b {
            b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => {
                char::from(b).to_string()
            }
            b => format!("%{b:02X}"),
        })
        .collect()
}

fn crc32(data: &[u8]) -> u32 {
    !data.iter().fold(!0, |crc, byte| {
        (0..8).fold(crc ^ u32::from(*byte), |crc, _| {
            (crc >> 1) ^ (0xEDB8_8320 & (crc & 1).wrapping_neg())
        })
    })
}

fn gzip(data: &[u8]) -> Vec<u8> {
    let mut packed = vec![0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 0xff];
    packed.extend(miniz_oxide::deflate::compress_to_vec(data, 9));
    packed.extend(crc32(data).to_le_bytes());
    packed.extend((data.len() as u32).to_le_bytes());
    packed
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::market::{name_unique, unidentified_base, Market};

    fn close(text: &str) -> Search {
        let mut search = Search::of(text).unwrap();
        for filter in search.filters.iter_mut().filter(|f| !f.option) {
            filter.min = filter.value.map(|value| lower(value, CLOSE));
        }
        search
    }

    fn search(text: &str) -> Value {
        close(text).query()
    }

    const RING: &str = "Item Class: Rings\nRarity: Rare\nTest Loop\nSapphire Ring\n--------\nItem Level: 75\n--------\n+25% to Cold Resistance (implicit)\n--------\n+80 to maximum Life\n+10% to all Elemental Resistances\n+20% to Chaos Resistance\nAdds 2 to 6 Physical Damage to Attacks\n+20 to Strength";

    /// The ids and minimums of its modifiers. The items here use the site's own wording.
    fn modifiers_of(item: &str) -> Vec<(String, Vec<&'static str>, Option<f64>)> {
        let filters = modifiers(&parse_item(item).unwrap());
        let all = filters.into_iter().map(|f| (f.text, f.ids, f.value));
        all.collect()
    }

    #[test]
    fn lines_that_are_one_modifier_are_joined() {
        let charm = "Item Class: Charms\nRarity: Unique\nTest\nRuby Charm\n--------\nItem Level: 80\n--------\n+20 to maximum Life\nRequires no charge to use\nCannot be used more than once per second\n+10 to Strength";
        let found = modifiers_of(charm);
        assert_eq!(found.len(), 3);
        assert_eq!(
            found[1],
            (
                "Requires no charge to use\nCannot be used more than once per second".into(),
                vec!["explicit.stat_239702896"],
                None
            )
        );

        // One number is searched for. Several that aren't a range are not averaged.
        let ring = |lines: &str| {
            format!("Item Class: Rings\nRarity: Unique\nTest\nRuby Ring\n--------\nItem Level: 80\n--------\n{lines}")
        };
        let found = modifiers_of(&ring(
            "Spells fire 3 additional Projectiles\nSpells fire Projectiles in a circle",
        ));
        assert_eq!((found.len(), found[0].2), (1, Some(3.0)));
        let found = modifiers_of(&ring(
            "Alternating every 5 seconds:\n40% increased Armour\n20% increased Evasion Rating",
        ));
        assert_eq!((found.len(), found[0].2), (1, None));
        assert_eq!(found[0].1, ["explicit.stat_3686924792"]);
    }

    #[test]
    fn modifiers_picked_from_a_list_are_searched_for() {
        let jewel = "Item Class: Jewels\nRarity: Unique\nTest\nDiamond\n--------\nItem Level: 80\n--------\nUpgrades Radius to Large\nAllocates Barbaric Strength\n+2 to Level of all Tornado Shot Skills\nPassives in Radius of Blood Magic can be Allocated\nwithout being connected to your tree";
        let found: Vec<_> = modifiers_of(jewel)
            .into_iter()
            .map(|(_, ids, value)| (ids, value))
            .collect();
        assert_eq!(
            found,
            [
                (vec!["explicit.stat_3891355829|2"], None),
                (vec!["explicit.stat_2954116742|50562"], None),
                (vec!["explicit.stat_448592698|44"], Some(2.0)),
                (vec!["explicit.stat_2422708892|51749"], None),
            ]
        );
    }

    #[test]
    fn searches_for_similar_rares() {
        let q = search(RING);
        assert_eq!(
            q["filters"]["type_filters"]["filters"]["category"]["option"],
            "accessory.ring"
        );
        assert!(q.get("type").is_none());
        let group = &q["stats"][0];
        assert_eq!(group["type"], "count");
        let min = |id: &str| {
            let filters = group["filters"].as_array().unwrap();
            let found = filters.iter().find(|f| f["id"] == id);
            found.map(|f| f["value"]["min"].as_f64().unwrap())
        };
        assert_eq!(min("explicit.stat_3299347043"), Some(72.0)); // life
        assert_eq!(min("explicit.stat_2923486259"), Some(18.0)); // chaos resistance
        assert_eq!(min("pseudo.pseudo_total_elemental_resistance"), Some(49.0));
        // Life, elemental, chaos and damage: one can be missing. Strength starts off.
        assert_eq!(group["filters"].as_array().unwrap().len(), 4);
        assert_eq!(group["value"]["min"], 3);
    }

    #[test]
    fn uses_totals_instead_of_the_modifiers_in_them() {
        let mut boots = close("Item Class: Boots\nRarity: Rare\nTest Span\nFlexile Sabatons\n--------\nArmour: 200\nEvasion Rating: 100\n--------\nItem Level: 80\n--------\n33% increased Armour and Evasion\n+100 to maximum Life\n30% increased Movement Speed");
        let q = boots.query();
        assert_eq!(q["stats"][0]["filters"].as_array().unwrap().len(), 2);
        assert!(q["filters"].get("equipment_filters").is_none());
        // They are listed, and can be switched on.
        let own = "33% increased Armour and Evasion";
        for text in [own, "Armour", "Evasion"] {
            let filter = boots.filters.iter_mut().find(|f| f.text == text).unwrap();
            assert!(!filter.on, "{text}");
            filter.on = true;
        }
        let q = boots.query();
        let totals = &q["filters"]["equipment_filters"]["filters"];
        // The site compares armour with 20% quality.
        assert_eq!(totals["ar"]["min"], 216.0);
        assert_eq!(totals["ev"]["min"], 108.0);
        assert_eq!(q["stats"][0]["filters"].as_array().unwrap().len(), 3);
    }

    /// Everything the site can search for: group, filter, option and text.
    fn site() -> Vec<[&'static str; 4]> {
        let lines = TRADE_FILTERS.lines();
        lines
            .filter(|l| !l.starts_with('#'))
            .map(|l| {
                let parts: Vec<_> = l.split('\t').collect();
                parts.try_into().unwrap()
            })
            .collect()
    }

    /// Fails when the site adds a kind of gear. Then `category`, and `slots_for` in `item.rs`,
    /// need the "Item Class" that the game copies for it.
    #[test]
    fn every_kind_of_gear_on_the_site_is_known() {
        let source = include_str!("trade.rs");
        let gear = ["weapon.", "armour.", "accessory."];
        for [_, filter, id, text] in site() {
            let one = gear.iter().any(|kind| id.starts_with(kind)) && !text.starts_with("Any ");
            if filter == "category" && one && id != "weapon.unarmed" {
                assert!(source.contains(&format!("=> \"{id}\"")), "{text} ({id})");
            }
        }
    }

    /// Fails when the site drops or renames something the app uses.
    #[test]
    fn the_site_knows_everything_searched_for() {
        let site = site();
        let has = |filter: &str, option: &str| {
            let same = |[_, f, o, _]: &&[&str; 4]| *f == filter && *o == option;
            assert!(site.iter().any(|row| same(&row)), "{filter} {option}");
        };
        let source = include_str!("trade.rs");
        let table = source.split("fn category(").nth(1).unwrap();
        let table = table.split("_ => return None").next().unwrap();
        let used: Vec<_> = table.split("=> \"").skip(1).collect();
        assert!(used.len() > 25);
        for id in used {
            has("category", id.split('"').next().unwrap());
        }
        for id in ["normal", "magic", "rare", "unique", "nonunique"] {
            has("rarity", id);
        }
        for listings in [Listings::Instant, Listings::InPerson, Listings::Both] {
            has("status", listings.status());
        }
        has("collapse", "true");
        for id in [
            "ilvl",
            "quality",
            "ar",
            "ev",
            "es",
            "dps",
            "rune_sockets",
            "area_level",
        ] {
            has(id, "");
        }
        for hint in crate::item::HINTS {
            has("ultimatum_hint", hint);
        }
        for id in [
            "corrupted",
            "mirrored",
            "sanctified",
            "fractured_item",
            "twice_corrupted",
        ] {
            has(id, "true");
            has(id, "false");
        }
        let modifiers = TRADE_MODIFIERS;
        let pseudo = Regex::new(r"pseudo\.pseudo_[a-z_]+").unwrap();
        for id in pseudo.find_iter(source).map(|found| found.as_str()) {
            let known = modifiers.lines().any(|l| l.split('\t').next() == Some(id));
            assert!(known, "{id}");
        }
    }

    #[test]
    fn every_kind_of_shield_is_known() {
        for (class, base, id) in [
            ("Tower Shields", "Stone Tower Shield", "armour.towershield"),
            ("Crest Shields", "Blazon Crest Shield", "armour.crestshield"),
            ("Targes", "Avian Targe", "armour.targe"),
        ] {
            let text = format!("Item Class: {class}\nRarity: Magic\nFecund {base} of the Protector\n--------\nQuality: +8% (augmented)\nBlock chance: 26%\nArmour: 129 (augmented)\n--------\nItem Level: 80\n--------\nGrants Skill: Raise Shield\n--------\n{{ Prefix Modifier \"Fecund\" (Tier: 2) — Life }}\n+176(160-179) to maximum Life\n{{ Suffix Modifier \"of the Protector\" (Tier: 2) — Physical }}\n7% additional Physical Damage Reduction");
            assert_eq!(parse_item(&text).unwrap().slots, ["weapon-2"]);
            let mut search = Search::of(&text).unwrap();
            let query = search.query();
            let category = &query["filters"]["type_filters"]["filters"]["category"];
            assert_eq!(category["option"], id);
            assert!(query.get("type").is_none());
            // Its base can be chosen too.
            let name = format!("Base: {base}");
            let button = search.filters.iter_mut().find(|f| f.text == name).unwrap();
            button.on = true;
            let query = search.query();
            assert_eq!(query["type"], base);
            let kind = &query["filters"]["type_filters"]["filters"];
            assert!(kind.get("category").is_none());
        }
    }

    /// All copied from the game.
    #[test]
    fn jewels_and_what_opens_maps_can_be_searched_for() {
        let jewel = "Item Class: Jewels\nRarity: Magic\nPerforating Emerald of Alacrity\n--------\nItem Level: 79\n--------\n{ Prefix Modifier \"Perforating\" (Tier: 1) — Damage, Attack }\n9(9-12)% increased Damage with Bows\n{ Suffix Modifier \"of Alacrity\" (Tier: 1) — Attack, Speed }\n3(2-4)% increased Attack Speed\n--------\nPlace into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.";
        let unidentified = "Item Class: Jewels\nRarity: Rare\nEmerald\n--------\nItem Level: 81\n--------\nUnidentified\n--------\nPlace into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.";
        let tablet = "Item Class: Tablet\nRarity: Magic\nElevated Irradiated Tablet of Strongboxes\n--------\nItem Level: 79\n--------\n{ Implicit Modifier }\nAdds Irradiated to a Map\n10 uses remaining\n--------\n{ Prefix Modifier \"Elevated\" (Tier: 1) }\n16(12-18)% increased Experience gain in Map\n{ Suffix Modifier \"of Strongboxes\" (Tier: 1) }\nMap has 77(70-100)% increased chance to contain Strongboxes\n--------\nCan be used in a personal Map Device to add modifiers to a Map.";
        let normal_tablet = "Item Class: Tablet\nRarity: Normal\nIrradiated Tablet\n--------\nItem Level: 75\n--------\n{ Implicit Modifier }\nAdds Irradiated to a Map\n10 uses remaining\n--------\nCan be used in a personal Map Device to add modifiers to a Map.";
        let relic = "Item Class: Relics\nRarity: Magic\nReinforced Urn Relic of Dampening\n--------\nItem Level: 22\n--------\n{ Prefix Modifier \"Reinforced\" (Tier: 4) }\n28(20-29)% increased Armour, Evasion and Energy Shield\n{ Suffix Modifier \"of Dampening\" (Tier: 4) }\nMonsters have 5(5-6)% chance to drop double Sacred Water\n--------\nPlace this item on the Relic Altar at the start of the Trial of the Sekhemas";
        for (text, category, base, on) in [
            (jewel, Some("jewel"), None, 2),
            (unidentified, None, Some("Emerald"), 0),
            (tablet, None, Some("Irradiated Tablet"), 2),
            (normal_tablet, None, Some("Irradiated Tablet"), 0),
            (relic, None, Some("Urn Relic"), 1),
        ] {
            let search = Search::of(text).unwrap();
            let query = search.query();
            let kind = &query["filters"]["type_filters"]["filters"]["category"];
            assert_eq!(kind["option"].as_str(), category, "{text}");
            assert_eq!(query["type"].as_str(), base, "{text}");
            let counted = search.filters.iter().filter(|f| f.is_counted());
            assert_eq!(counted.count(), on, "{text}");
        }
    }

    #[test]
    fn reduced_modifiers_are_searched_as_negative_increased_ones() {
        let gloves = |mods: &str| {
            let text = format!("Item Class: Gloves\nRarity: Rare\nTest Grip\nSpined Bracers\n--------\nItem Level: 80\n--------\n{mods}");
            Search::of(&text).unwrap()
        };
        let stats = |search: &Search| search.query()["stats"][0]["filters"].clone();
        let one =
            "{ Suffix Modifier \"of Test\" (Tier: 2) }\n40(36-45)% reduced Poison Duration on you";
        let id = "explicit.stat_3301100256";
        let mut search = gloves(one);
        // Shown the way the item has it.
        let filter = &search.filters[0];
        assert_eq!(filter.text, "40% reduced Poison Duration on you");
        assert_eq!((filter.value, filter.min), (Some(40.0), Some(36.0)));
        assert_eq!(filter.tier, Some((36.0, 45.0)));
        assert_eq!(
            stats(&search),
            json!([{ "id": id, "value": { "max": -36.0 } }])
        );
        search.filters[0].max = Some(45.0);
        let both = json!([{ "id": id, "value": { "min": -45.0, "max": -36.0 } }]);
        assert_eq!(stats(&search), both);
        (search.filters[0].min, search.filters[0].max) = (None, None);
        assert_eq!(
            stats(&search),
            json!([{ "id": id, "value": { "max": 0.0 } }])
        );

        let two = gloves(&format!("{one}\n{one}"));
        assert_eq!(two.filters[0].text, "80% reduced Poison Duration on you");
        assert_eq!(stats(&two)[0]["value"], json!({ "max": -72.0 }));

        // Copied from the game, which starts these with the highest.
        let waystone = "Item Class: Waystones\nRarity: Rare\nFungus Compass\nWaystone (Tier 15)\n--------\nItem Level: 81\n--------\n{ Suffix Modifier \"of Fatigue\" (Tier: 1) }\nPlayers have 26(30-25)% less Cooldown Recovery Rate\n{ Suffix Modifier \"of Hexwarding\" (Tier: 1) }\n47(50-40)% less effect of Curses on Monsters";
        let found = Search::of(waystone).unwrap().filters;
        let ends: Vec<_> = found[..2].iter().map(|f| (f.min, f.tier)).collect();
        let expected = [(25.0, 30.0), (40.0, 50.0)].map(|tier| (Some(tier.0), Some(tier)));
        assert_eq!(ends, expected);

        // The site has some of them as they are.
        let same = gloves("20% reduced Charm Charges used");
        assert_eq!(stats(&same)[0]["id"], "explicit.stat_1570770415");
        assert_eq!(stats(&same)[0]["value"]["min"], 18.0);
    }

    /// All copied from the game.
    #[test]
    fn modifiers_the_site_words_differently_are_searched_for() {
        let find = |text: &str, wanted: &str| {
            let found = Search::of(text).unwrap();
            let mut found = found.filters.into_iter();
            let f = found.find(|f| f.text.contains(wanted)).expect(wanted);
            (f.ids, f.value, f.tier, f.negative)
        };
        let bonemeld = "Item Class: Amulets\nRarity: Unique\nBonemeld\nGold Amulet\n--------\nRequires: Level 45\n--------\nItem Level: 79\n--------\n{ Unique Modifier — Minion }\nMinions Revive 48(50-30)% slower\n--------\nBefore you stands a horde";
        let faster = vec!["explicit.stat_2639966148"];
        let expected = (faster, Some(48.0), Some((30.0, 50.0)), true);
        assert_eq!(find(bonemeld, "slower"), expected);

        let crossbow = "Item Class: Crossbows\nRarity: Rare\nVictory Core\nInfernal Crossbow\n--------\nPhysical Damage: 18-106\nAttacks per Second: 1.50\n--------\nItem Level: 86\n--------\n{ Suffix Modifier \"of Bursting\" (Tier: 1) — Attack }\nLoads 2 additional bolts\n{ Suffix Modifier \"of Ordnance\" (Tier: 2) }\nGrenade Skills have +2 Cooldown Uses";
        let two = |id| (vec![id], Some(2.0), Some((2.0, 2.0)), false);
        let bolts = two("explicit.stat_1967051901");
        assert_eq!(find(crossbow, "bolts"), bolts);
        let uses = two("explicit.stat_2250681686");
        assert_eq!(find(crossbow, "Cooldown Uses"), uses);

        let charm = "Item Class: Charms\nRarity: Magic\nAnalyst's Sapphire Charm of the Endless\n--------\nLasts 4.90 (augmented) Seconds\nConsumes 20 of 40 Charges on use\n--------\nItem Level: 49\n--------\n{ Prefix Modifier \"Analyst's\" (Tier: 4) — Charm }\n23(21-25)% increased Duration\n{ Suffix Modifier \"of the Endless\" (Tier: 4) }\n41(39-46)% increased Charges gained";
        let charms = vec!["explicit.stat_2541588185"];
        let expected = (charms, Some(23.0), Some((21.0, 25.0)), false);
        assert_eq!(find(charm, "Duration"), expected);
        // Flasks have their own.
        let flask = charm.replace("Item Class: Charms", "Item Class: Life Flasks");
        assert_eq!(find(&flask, "Duration").0, ["explicit.stat_1256719186"]);
    }

    /// Both copied from the game.
    #[test]
    fn trials_are_searched_by_area_level() {
        let barya = "Item Class: Trial Coins\nRarity: Currency\nDjinn Barya\n--------\nArea Level: 79\nNumber of Trials: 4\n--------\nItem Level: 79\n--------\n\"Take me to the Trial of the Sekhemas.\nI will serve.\"\n--------\nTake this item to the Relic Altar at the Trial of the Sekhemas.";
        let ultimatum = "Item Class: Inscribed Ultimatum\nRarity: Currency\nInscribed Ultimatum\n--------\nArea Level: 80\nNumber of Trials: 10\nDeadly\n--------\nItem Level: 80\n--------\nMortals spend their lives wondering which\nfate shall be theirs. Chaos takes amusement\nin knowing the answer: all of them.\n--------\nTake this item to The Temple of Chaos to participate in a Trial of Chaos.";
        let query = Search::of(barya).unwrap().query();
        assert_eq!(query["type"], "Djinn Barya");
        assert_eq!(query["filters"]["type_filters"]["filters"], json!({}));
        let level = |query: &Value| query["filters"]["misc_filters"]["filters"].clone();
        assert_eq!(level(&query), json!({ "area_level": { "min": 79.0 } }));
        assert!(query["filters"].get("map_filters").is_none());

        let mut search = Search::of(ultimatum).unwrap();
        let query = search.query();
        assert_eq!(query["type"], "Inscribed Ultimatum");
        assert_eq!(level(&query), json!({ "area_level": { "min": 80.0 } }));
        let hint = &query["filters"]["map_filters"]["filters"]["ultimatum_hint"];
        assert_eq!(hint["option"], "Deadly");
        search.filters.iter_mut().for_each(|f| f.on = false);
        let filters = &search.query()["filters"];
        assert!(filters.get("map_filters").is_none() && filters.get("misc_filters").is_none());
    }

    /// Copied from the game. The rare one is shortened.
    #[test]
    fn waystones_are_searched_by_tier() {
        let rare = "Item Class: Waystones\nRarity: Rare\nForsaken Panorama\nWaystone (Tier 1)\n--------\nMonster Level: 65\nRevives Available: 1 (augmented)\nItem Rarity: +25% (augmented)\nPack Size: +14% (augmented)\nMonster Rarity: +25% (augmented)\nWaystone Drop Chance: +80% (augmented)\n--------\nItem Level: 67\n--------\n{ Prefix Modifier \"Painful\" (Tier: 1) }\n6(5-9)% increased Monster Damage\n{ Suffix Modifier \"of Evasion\" (Tier: 1) }\nMonsters are Evasive\n--------\nCan be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.";
        let magic = "Item Class: Waystones\nRarity: Magic\nPrecise Waystone (Tier 1)\n--------\nMonster Level: 65\nRevives Available: 5\nPack Size: +7% (augmented)\nWaystone Drop Chance: +10% (augmented)\n--------\nItem Level: 60\n--------\n{ Prefix Modifier \"Precise\" (Tier: 1) }\nMonsters have 16(10-20)% increased Accuracy Rating\n--------\nCan be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.";
        let normal = "Item Class: Waystones\nRarity: Normal\nWaystone (Tier 1)\n--------\nMonster Level: 65\nRevives Available: 5\n--------\nItem Level: 65\n--------\nCan be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.";
        for (text, rarity, modifiers) in [
            (rare, "rare", 2),
            (magic, "magic", 1),
            (normal, "normal", 0),
        ] {
            let map = match rarity {
                "rare" => json!({ "map_bonus": { "min": 80.0 }, "map_packsize": { "min": 14.0 } }),
                "magic" => json!({ "map_bonus": { "min": 10.0 }, "map_packsize": { "min": 7.0 } }),
                _ => Value::Null,
            };
            let search = Search::of(text).unwrap();
            assert_eq!(
                search.filters.iter().filter(|f| f.counted).count(),
                modifiers
            );
            let query = search.query();
            assert_eq!(query["type"], "Waystone (Tier 1)");
            assert_eq!(query["stats"][0]["filters"], json!([]));
            let kind = &query["filters"]["type_filters"]["filters"];
            assert_eq!(kind["rarity"]["option"], rarity);
            assert!(kind.get("ilvl").is_none());
            assert_eq!(query["filters"]["map_filters"]["filters"], map);
        }
        let all = Search::of(rare).unwrap().filters;
        let of_map: Vec<_> = all.iter().filter(|f| f.row == "Map").collect();
        let shown: Vec<_> = of_map.iter().map(|f| (&f.text[..], f.value)).collect();
        assert_eq!(
            shown,
            [
                ("Waystone Drop Chance", Some(80.0)),
                ("Pack Size", Some(14.0)),
                ("Item Rarity", Some(25.0)),
                ("Monster Rarity", Some(25.0)),
                ("Revives", Some(1.0)),
            ]
        );
    }

    /// Each button in that row: its name, its value and whether it starts on.
    fn buttons(text: &str, row: &str) -> Vec<(String, f64, bool)> {
        let filters = Search::of(text).unwrap().filters.into_iter();
        let these = filters.filter(|f| f.row == row && f.value.is_some());
        these.map(|f| (f.text, f.value.unwrap(), f.on)).collect()
    }

    fn bow(elemental: &str, modifier: &str) -> String {
        format!("Item Class: Bows\nRarity: Rare\nTest Song\nIronwood Shortbow\n--------\nPhysical Damage: 56-97 (augmented)\n{elemental}Critical Hit Chance: 7.40% (augmented)\nAttacks per Second: 1.25 (augmented)\n--------\nRequires: Level 67, 134 (unmet) Dex\n--------\nItem Level: 80\n--------\n{modifier}")
    }

    #[test]
    fn weapons_are_searched_by_each_kind_of_damage() {
        let named = |all: &[(&str, f64, bool)]| -> Vec<(String, f64, bool)> {
            all.iter()
                .map(|(n, v, on)| (n.to_string(), *v, *on))
                .collect()
        };
        // The site gives a real one with these numbers 273.13, 114.38 and 158.75.
        let elemental = "Elemental Damage: 21-37 (augmented), 3-193 (augmented)\n";
        let accuracy = "+100 to Accuracy Rating";
        assert_eq!(
            buttons(&bow(elemental, accuracy), "Damage"),
            named(&[
                ("Total DPS", 273.0, true),
                ("Physical DPS", 114.0, false),
                ("Elemental DPS", 158.0, false),
                ("Crit", 7.4, false),
                ("Attacks per Second", 1.25, false),
            ])
        );
        // One kind is the total. A modifier for it makes the critical hit chance matter.
        for modifier in [
            "+2.4% to Critical Hit Chance",
            "40% increased Critical Hit Chance",
        ] {
            let text = bow("", modifier);
            assert_eq!(
                buttons(&text, "Damage"),
                named(&[
                    ("Physical DPS", 114.0, true),
                    ("Crit", 7.4, true),
                    ("Attacks per Second", 1.25, false),
                ])
            );
            let filters = Search::of(&text).unwrap().filters;
            let same = filters.iter().find(|f| f.counted).unwrap();
            assert!(!same.on, "it is part of Crit");
        }
        // Chaos damage is only in the total.
        let chaos = bow("Chaos Damage: 10-20\n", accuracy);
        let names: Vec<_> = buttons(&chaos, "Damage").into_iter().map(|b| b.0).collect();
        assert_eq!(names[..2], ["Total DPS", "Physical DPS"]);
        assert!(!names.contains(&"Elemental DPS".to_string()));
    }

    #[test]
    fn requirements_are_at_most() {
        let mut search = Search::of(&bow("", "+100 to Accuracy Rating")).unwrap();
        assert!(search.query()["filters"].get("req_filters").is_none());
        for filter in search.filters.iter_mut().filter(|f| f.row == "Requires") {
            filter.on = true;
        }
        let wanted = json!({ "lvl": { "max": 67.0 }, "dex": { "max": 134.0 } });
        assert_eq!(search.query()["filters"]["req_filters"]["filters"], wanted);
    }

    #[test]
    fn shields_and_sceptres_show_what_they_have() {
        let shield = "Item Class: Tower Shields\nRarity: Rare\nTest Ward\nRuneforged Ancestor Tower Shield\n--------\nBlock chance: 26%\nArmour: 248\nRunic Ward: 42\n--------\nRequires: Level 50, 56 Str\n--------\nItem Level: 80\n--------\n+176 to maximum Life";
        let found = buttons(shield, "Defences");
        // At the usual 20% quality, as on the site.
        let names = [("Armour", 297.0), ("Runic Ward", 50.0), ("Block", 26.0)];
        assert_eq!(found, names.map(|(n, v)| (n.to_string(), v, false)));
        let sceptre = "Item Class: Sceptres\nRarity: Rare\nTest Call\nWrath Sceptre\n--------\nSpirit: 130 (augmented)\n--------\nRequires: Level 54, 87 Int\n--------\nItem Level: 79\n--------\n30% increased Spirit";
        let search = Search::of(sceptre).unwrap();
        let q = search.query();
        assert_eq!(
            q["filters"]["equipment_filters"]["filters"]["spirit"]["min"],
            117.0
        );
        let spirit = search.filters.iter().find(|f| f.text == "Spirit").unwrap();
        assert_eq!((spirit.row, spirit.value), ("Item", Some(130.0)));
    }

    #[test]
    fn only_desecrated_items_can_be_searched_as_such() {
        let text = |header: &str| {
            bow(
                "",
                &format!(
                    "{{ {header}Suffix Modifier \"of Test\" (Tier: 1) }}\n+100 to Accuracy Rating"
                ),
            )
        };
        let find = |text: &str| {
            let filters = Search::of(text).unwrap().filters;
            filters.into_iter().find(|f| f.text == "Desecrated")
        };
        assert!(find(&text("")).is_none());
        assert!(!find(&text("Desecrated ")).unwrap().on);
    }

    #[test]
    fn players_choose_whether_a_unique_is_corrupted() {
        let belt = "Item Class: Belts\nRarity: Unique\nMeginord's Girdle\nRawhide Belt\n--------\nItem Level: 81\n--------\n+44 to Strength";
        let asked = |s: &Search| {
            s.query()["filters"]["misc_filters"]["filters"]["corrupted"]["option"].clone()
        };
        for (text, name, option) in [
            (belt.to_string(), "Not Corrupted", "false"),
            (format!("{belt}\n--------\nCorrupted"), "Corrupted", "true"),
        ] {
            let mut search = Search::of(&text).unwrap();
            assert_eq!(asked(&search), option);
            let button = search.filters.iter_mut().find(|f| f.text == name);
            button.unwrap().on = false;
            assert!(asked(&search).is_null());
        }
    }

    #[test]
    fn the_same_modifiers_are_added_up() {
        let text = "Item Class: Body Armours\nRarity: Rare\nViper Carapace\nTournament Mail\n--------\nArmour: 632\nEvasion Rating: 576\n--------\nItem Level: 81\n--------\n{ Prefix Modifier \"A\" (Tier: 1) }\n+236(225-250) to maximum Life\n{ Prefix Modifier \"B\" (Tier: 1) }\n+43(42-52) to Armour\n+40(40-50) to Evasion Rating\n39(39-42)% increased Armour and Evasion\n{ Prefix Modifier \"C\" (Tier: 5) }\n61(56-67)% increased Armour and Evasion";
        let mut chest = Search::of(text).unwrap();
        chest.accept("tier");
        let rows: Vec<_> = chest
            .filters
            .iter()
            .filter(|f| !f.option && !f.total)
            .map(|f| (f.text.as_str(), f.on, f.min))
            .collect();
        assert_eq!(
            rows,
            [
                ("+236 to maximum Life", true, Some(225.0)),
                ("+43 to Armour", false, Some(42.0)),
                ("+40 to Evasion Rating", false, Some(40.0)),
                ("100% increased Armour and Evasion", false, Some(95.0)),
            ]
        );
        let ids = |text: &str| -> Vec<String> {
            let ring = format!("Item Class: Rings\nRarity: Rare\nTest Loop\nSapphire Ring\n--------\nItem Level: 80\n--------\n{text}");
            let filters = Search::of(&ring).unwrap().filters;
            let ids = filters.iter().filter(|f| f.counted).flat_map(|f| &f.ids);
            ids.map(|id| id.to_string()).collect()
        };
        // One modifier can't be as high as two, so the site's total is used for those.
        let life = "+50 to maximum Life";
        assert_eq!(ids(life), ["explicit.stat_3299347043"]);
        for count in [2, 3] {
            assert_eq!(
                ids(&[life].repeat(count).join("\n")),
                ["pseudo.pseudo_total_life"]
            );
        }
    }

    #[test]
    fn totals_are_compared_at_a_quality() {
        let boots = |more: &str| {
            let text = format!("Item Class: Boots\nRarity: Rare\nTest Span\nFlexile Sabatons\n--------\nQuality: +10%\nArmour: 220\n--------\nItem Level: 80\n--------\n+100 to maximum Life{more}");
            Search::of(&text).unwrap()
        };
        let clean = boots("");
        let quality = |s: &Search| {
            s.filters
                .iter()
                .find(|f| f.text == "Quality")
                .unwrap()
                .clone()
        };
        assert_eq!(quality(&clean).min, Some(20.0));
        assert!(!quality(&clean).on);
        assert_eq!(clean.filters[0].value, Some(240.0));
        let (improves, rest) = clean.filters[0].plain.unwrap();
        assert!((improves - 200.0).abs() < 0.001 && rest == 0.0);
        let corrupted = boots("\n--------\nCorrupted");
        assert_eq!(quality(&corrupted).min, Some(10.0));
        assert_eq!(corrupted.filters[0].value, Some(220.0));
    }

    #[test]
    fn something_is_always_searched_for() {
        let on = |text: &str| -> Vec<String> {
            let filters = Search::of(text).unwrap().filters.into_iter();
            let on = filters.filter(|f| f.on && !f.option);
            on.map(|f| f.text).collect()
        };
        let boots = |mods: &str| {
            format!("Item Class: Boots\nRarity: Rare\nTest Span\nFlexile Sabatons\n--------\nArmour: 200\n--------\nItem Level: 80\n--------\n{mods}")
        };
        let armour = "33% increased Armour and Evasion";
        assert_eq!(on(&boots(armour)), ["Armour"]);
        let light = "10% increased Light Radius";
        assert_eq!(on(&boots(&format!("{armour}\n{light}"))), [light]);
        let sword = "Item Class: One Hand Swords\nRarity: Rare\nTest Edge\nShortsword\n--------\nPhysical Damage: 100-200 (augmented)\nAttacks per Second: 1.50\n--------\nItem Level: 70\n--------\n50% increased Physical Damage\n+100 to Accuracy Rating";
        let on = on(sword);
        assert!(on.iter().any(|text| text.contains("DPS")), "{on:?}");
        assert!(
            !on.iter().any(|text| text.contains("increased Physical")),
            "{on:?}"
        );
    }

    #[test]
    fn searches_for_uniques_by_name() {
        let q = search("Item Class: Helmets\nRarity: Unique\nBlood Price\nFierce Greathelm\n--------\nArmour: 593\n--------\nItem Level: 81\n--------\n+200 to maximum Life");
        assert_eq!(q["name"], "Blood Price");
        assert_eq!(q["type"], "Fierce Greathelm");
        assert_eq!(q["stats"][0]["filters"], json!([]));
        assert!(q["filters"].get("equipment_filters").is_none());
        assert!(q["filters"]["type_filters"]["filters"]
            .get("ilvl")
            .is_none());
    }

    #[test]
    fn uniques_are_searched_by_their_exact_rolls() {
        let mut belt = Search::of("Item Class: Belts\nRarity: Unique\nMeginord's Girdle\nRawhide Belt\n--------\nItem Level: 81\n--------\n{ Implicit Modifier — Life }\n36(30-40)% increased Life Recovery from Flasks\n--------\n{ Unique Modifier — Attribute }\n+44(40-50) to Strength\n{ Unique Modifier }\n100% increased Flask Charges gained").unwrap();
        let on: Vec<_> = belt.filters.iter().filter(|f| f.on).collect();
        assert_eq!(on.len(), 1, "no modifier is chosen yet");
        assert_eq!(on[0].text, "Not Corrupted");
        let rolls: Vec<_> = belt.filters.iter().map(|f| f.min).collect();
        assert_eq!(rolls[..3], [Some(36.0), Some(44.0), Some(100.0)]);
        let ranges: Vec<_> = belt.filters.iter().map(|f| &f.ranges[..]).collect();
        assert_eq!(ranges[..3], [&[(30.0, 40.0)][..], &[(40.0, 50.0)], &[]]);
        belt.filters[1].on = true;
        belt.need = 1;
        let strength = json!({ "id": "explicit.stat_4080418644", "value": { "min": 44.0 } });
        assert_eq!(belt.query()["stats"][0]["filters"], json!([strength]));
    }

    const UNKNOWN_BELT: &str = "Item Class: Belts\nRarity: Unique\nMeginord's Girdle\nRawhide Belt\n--------\nItem Level: 81\n--------\nUnidentified";

    #[test]
    fn unidentified_uniques_are_compared_with_others() {
        let mut belt = Search::of(UNKNOWN_BELT).unwrap();
        let q = belt.query();
        assert_eq!(
            (&q["name"], &q["type"]),
            (&json!("Meginord's Girdle"), &json!("Rawhide Belt"))
        );
        let identified =
            |q: &Value| q["filters"]["misc_filters"]["filters"]["identified"]["option"].clone();
        assert_eq!(identified(&q), "false");
        let tag = belt.filters.iter_mut().find(|f| f.text == "Unidentified");
        tag.unwrap().on = false;
        assert_eq!(identified(&belt.query()), "true");

        // An identified one is not, until the player asks for it.
        let known = UNKNOWN_BELT.replace("Unidentified", "+44 to Strength");
        let mut belt = Search::of(&known).unwrap();
        assert!(identified(&belt.query()).is_null());
        let tag = belt.filters.iter_mut().find(|f| f.text == "Unidentified");
        tag.unwrap().on = true;
        assert_eq!(identified(&belt.query()), "false");
        // Other rarities have no such filter.
        let ring = search("Item Class: Rings\nRarity: Normal\nSapphire Ring\n--------\nItem Level: 80\n--------\nUnidentified");
        assert!(identified(&ring).is_null());
    }

    #[test]
    fn shows_what_an_unidentified_unique_could_have() {
        let possible = [
            ("(30-40)% increased Life Recovery from Flasks", true),
            ("+(40-50) to Strength", false),
            ("+(30-45)% to Cold Resistance (not always)", false),
            ("100% increased Flask Charges gained", false),
            ("Adds (1-3) to (5-8) Fire Damage to Attacks", false),
            ("+(-30-30)% to Fire Resistance", false),
            ("Made up, and worth (1-2) Mirrors", false),
        ];
        let possible = possible.map(|(text, implicit)| (text.to_string(), implicit));
        let mut belt = Search::of(UNKNOWN_BELT).unwrap();
        belt.could_have(UNKNOWN_BELT, &possible);
        let shown: Vec<_> = belt.filters.iter().filter(|f| !f.option).collect();
        let texts: Vec<_> = shown.iter().map(|f| f.text.as_str()).collect();
        assert_eq!(
            texts,
            [
                "#% increased Life Recovery from Flasks",
                "+# to Strength",
                "+#% to Cold Resistance",
                "100% increased Flask Charges gained",
                "Adds # to # Fire Damage to Attacks",
                "+#% to Fire Resistance",
                "Made up, and worth # Mirrors",
            ]
        );
        let ranges: Vec<_> = shown.iter().map(|f| f.ranges.clone()).collect();
        assert_eq!(
            ranges,
            [
                vec![(30.0, 40.0)],
                vec![(40.0, 50.0)],
                vec![(30.0, 45.0)],
                vec![],
                vec![(1.0, 3.0), (5.0, 8.0)],
                vec![(-30.0, 30.0)],
                vec![(1.0, 2.0)],
            ]
        );
        assert!(shown.iter().all(|f| !f.on && f.min.is_none()));
        assert!(
            shown[3].value.is_none(),
            "always the same, so it has no limits"
        );

        let searchable: Vec<_> = shown.iter().map(|f| f.counted).collect();
        assert_eq!(searchable, [true, true, true, true, true, true, false]);

        belt.filters[1].on = true;
        belt.filters[1].min = Some(46.0);
        belt.filters[3].on = true;
        belt.need = 2;
        let strength = json!({ "id": "explicit.stat_4080418644", "value": { "min": 46.0 } });
        let q = belt.query();
        assert_eq!(q["stats"][0]["filters"][0], strength);
        assert!(q["stats"][0]["filters"][1].get("value").is_none());
    }

    /// Names are more than plain letters: every kind of character in the game's own names.
    #[test]
    fn finds_uniques_and_currency_by_any_name() {
        for (name, base) in [
            ("Mjölner", "Torment Club"),
            ("Mjölner", "Runemastered Torment Club"),
            ("Against the Darkness", "Time-Lost Diamond"),
            ("Berek's Grip", "Two-Stone Ring"),
            ("Seven-League Step", "Featherweight Boots"),
            ("The Knight-errant", "Mail Sabatons"),
        ] {
            let text = format!("Item Class: Rings\nRarity: Unique\n{base}\n--------\nItem Level: 80\n--------\nUnidentified");
            let item = parse_item(&text).unwrap();
            assert_eq!(unidentified_base(&item), Some(base));
            let text = name_unique(&text, Some(name)).unwrap();
            let item = parse_item(&text).unwrap();
            assert!(Market::of(&item).unwrap().is(name, Some(base)), "{name}");
            let search = Search::of(&text).unwrap();
            let q = search.query();
            assert_eq!((&q["name"], &q["type"]), (&json!(name), &json!(base)));
            let address = search.address("Test League");
            assert!(address.is_ascii(), "{address}");
        }
        for name in [
            "Mórrigan's Insight",
            "Oisín's Oath",
            "Uul-Netol's Embrace",
            "Raven-Touched Shard",
        ] {
            let text = format!(
                "Item Class: Support Gems\nRarity: Currency\n{name}\n--------\nStack Size: 1/10"
            );
            let item = parse_item(&text).unwrap();
            assert!(Market::of(&item).unwrap().is(name, None), "{name}");
        }
    }

    #[test]
    fn searches_for_plain_items_by_type() {
        let q =
            search("Item Class: Rings\nRarity: Normal\nSapphire Ring\n--------\nItem Level: 80");
        assert_eq!(q["type"], "Sapphire Ring");
        assert_eq!(q["filters"]["type_filters"]["filters"]["ilvl"]["min"], 80.0);
        assert_eq!(rarity(&q), "normal");
        let currency = "Item Class: Stackable Currency\nRarity: Currency\nTest Orb\n--------\nStack Size: 1/10";
        assert!(Search::of(currency).is_none());
    }

    fn rarity(query: &Value) -> &Value {
        &query["filters"]["type_filters"]["filters"]["rarity"]["option"]
    }

    #[test]
    fn normal_items_are_not_compared_with_magic_ones() {
        let mut belt = Search::of("Item Class: Belts\nRarity: Normal\nHeavy Belt\n--------\nItem Level: 80\n--------\n25% increased Stun Threshold (implicit)\nHas 2 Charm Slot (implicit)").unwrap();
        belt.accept("tier");
        let q = belt.query();
        assert_eq!(rarity(&q), "normal");
        assert_eq!(q["type"], "Heavy Belt");
        let implicits = json!([
            { "id": "implicit.stat_680068163", "value": { "min": 25.0 } },
            { "id": "implicit.stat_1416292992", "value": { "min": 2.0 } },
        ]);
        assert_eq!(q["stats"][0]["filters"], implicits);
        assert_eq!(q["stats"][0]["type"], "and");
        // Both can be switched off.
        for filter in &mut belt.filters {
            filter.on &= !filter.text.starts_with("Rarity: ") && !filter.text.starts_with("Base: ");
        }
        let q = belt.query();
        assert_eq!(rarity(&q), "nonunique");
        assert!(q.get("type").is_none());
    }

    #[test]
    fn items_are_compared_with_their_own_rarity_unless_asked() {
        let mut ring = Search::of(RING).unwrap();
        assert_eq!(rarity(&ring.query()), "rare");
        let same = ring.filters.iter_mut().find(|f| f.text == "Rarity: Rare");
        same.unwrap().on = false;
        assert_eq!(rarity(&ring.query()), "nonunique");
        let magic = "Item Class: Belts\nRarity: Magic\nStout Heavy Belt\n--------\nItem Level: 80\n--------\n+50 to maximum Life";
        assert_eq!(rarity(&Search::of(magic).unwrap().query()), "magic");
        let gem = "Item Class: Support Gems\nRarity: Gem\nTest Support\n--------\nLevel: 1";
        let gem = parse_item(gem).unwrap();
        let options = options(&gem, 0.0, None, None);
        assert!(options.iter().all(|f| !f.text.starts_with("Rarity")));
    }

    #[test]
    fn filters_can_be_changed() {
        let mut ring = Search::of(RING).unwrap();
        let on: Vec<_> = ring.filters.iter().map(|f| f.text.as_str()).collect();
        assert_eq!(on[0], "+80 to maximum Life");
        assert_eq!(on[4], "+55% Elemental Resistance", "totals come last");
        assert!(ring.filters[4].sum && !ring.filters[0].sum);
        let choice = Choice {
            possible: vec![],
            filters: vec![
                (true, Some(60.0), Some(99.0), false),
                (false, None, None, false),
                (false, None, None, false),
                (false, None, None, false),
                (true, Some(30.0), None, false),
                (true, None, None, false),
                (true, None, None, false),
            ],
            need: 4, // more than are on
            listings: Listings::Both,
            same_modifiers: false,
        };
        assert_eq!(ring.query()["status"]["option"], "securable");
        ring.choose(&choice);
        assert_eq!(ring.query()["status"]["option"], "available");
        let group = &ring.query()["stats"][0];
        assert_eq!(group["type"], "and", "all of them, in the simplest way");
        assert_eq!(group["filters"].as_array().unwrap().len(), 2);
        assert_eq!(
            group["filters"][0]["value"],
            json!({ "min": 60.0, "max": 99.0 })
        );
        assert_eq!(
            ring.query()["type"],
            "Sapphire Ring",
            "the base was switched on"
        );
    }

    #[test]
    fn item_level_starts_on_only_for_normal_items() {
        let level = |rarity: &str| {
            let text = format!("Item Class: Belts\nRarity: {rarity}\nHeavy Belt\n--------\nItem Level: 80\n--------\n+50 to maximum Life");
            let filters = Search::of(&text).unwrap().filters;
            filters.iter().find(|f| f.text == "Item Level").unwrap().on
        };
        assert!(level("Normal"));
        assert!(!level("Magic") && !level("Rare"));
    }

    /// The site refuses a search that is too complex, so each modifier is only searched for once.
    #[test]
    fn jewellery_has_no_local_modifiers() {
        let ids = |class: &str, base: &str| {
            let text = format!("Item Class: {class}\nRarity: Rare\nTest Loop\n{base}\n--------\nItem Level: 75\n--------\n+227 to Evasion Rating\n+120 to Accuracy Rating");
            let mut search = Search::of(&text).unwrap();
            search.filters.iter_mut().for_each(|f| f.on = !f.option);
            search.need = 1;
            let filters = search.query()["stats"][0]["filters"].clone();
            let ids = filters.as_array().unwrap().iter();
            ids.map(|f| f["id"].as_str().unwrap().to_string())
                .collect::<Vec<_>>()
        };
        let global = ["explicit.stat_2144192055", "explicit.stat_803737631"];
        assert_eq!(ids("Rings", "Amethyst Ring"), global);
        // It isn't clear which of the two these are.
        assert_eq!(ids("Gloves", "Suede Bracers").len(), 4);
    }

    #[test]
    fn any_roll_needs_the_same_modifiers() {
        let mut ring = Search::of("Item Class: Rings\nRarity: Rare\nTest Loop\nSapphire Ring\n--------\nItem Level: 75\n--------\n+25% to Cold Resistance (implicit)\n--------\n+80 to maximum Life\n+32% to Fire Resistance\n+30% to Lightning Resistance\n+20 to Strength").unwrap();
        let ids = |ring: &Search| -> Vec<String> {
            let query = ring.query();
            let groups = query["stats"].as_array().unwrap();
            let filters = groups.iter().flat_map(|g| g["filters"].as_array().unwrap());
            filters
                .map(|f| f["id"].as_str().unwrap().to_string())
                .collect()
        };
        for filter in ring.filters.iter_mut().filter(|f| !f.option) {
            (filter.on, filter.min) = (true, None);
        }
        ring.need = 3;
        let total = "pseudo.pseudo_total_elemental_resistance".to_string();
        assert!(ids(&ring).contains(&total));
        ring.same_modifiers = true;
        let own = ids(&ring);
        assert!(!own.contains(&total));
        // Life, Strength, Fire and Lightning, then the implicit Cold.
        assert_eq!(own.len(), 5);
        assert_eq!(
            own.iter().filter(|id| id.starts_with("implicit.")).count(),
            1
        );
        // With fewer needed, its resistances still are.
        ring.need = 2;
        let stats = &ring.query()["stats"];
        assert_eq!(stats[0]["type"], "and");
        assert_eq!(stats[0]["filters"].as_array().unwrap().len(), 3);
        assert_eq!(stats[1]["value"]["min"], 1);
        // A number is for the total.
        let sum = ring.filters.iter_mut().find(|f| f.sum).unwrap();
        sum.min = Some(60.0);
        assert!(ids(&ring).contains(&total));
    }

    #[test]
    fn accepts_the_same_tier() {
        let mut ring = Search::of(RING).unwrap();
        let find = |ring: &Search, text: &str| {
            let found = ring.filters.iter().find(|f| f.text.ends_with(text));
            found.unwrap().clone()
        };
        ring.accept("tier");
        assert_eq!(find(&ring, "Life").tier, Some((80.0, 99.0)));
        assert_eq!(find(&ring, "Life").min, Some(80.0));
        assert_eq!(find(&ring, "Life").max, None);
        assert_eq!(find(&ring, "Chaos Resistance").min, Some(20.0));
        // The implicit's range isn't known, so it counts as 22-25. The other is three
        // elements of its own tier.
        let total = find(&ring, "Elemental Resistance");
        let (low, high) = total.tier.unwrap();
        assert!(low > 22.0 && low < 55.0 && high >= 55.0, "{low}-{high}");

        ring.accept("exact");
        assert_eq!(find(&ring, "Elemental Resistance").min, Some(55.0));
        assert_eq!(find(&ring, "Item Level").min, Some(75.0), "not a roll");
        // An empty box accepts any.
        ring.filters.iter_mut().for_each(|f| f.min = None);
        let filters = &ring.query()["stats"][0]["filters"];
        let life = json!({ "id": "explicit.stat_3299347043" });
        assert!(filters.as_array().unwrap().contains(&life));

        let ranged = Modifier {
            ranged: Some("Adds 2(1-3) to 6(5-8) Fire Damage".into()),
            ..Modifier::default()
        };
        let middle = |text: &str| rolled(text, "Adds # to # Fire Damage").flatten();
        assert_eq!(tier_of(&ranged, middle), Some((3.0, 5.5)));
    }

    #[test]
    fn searches_by_what_was_done_to_an_item() {
        let boots = "Item Class: Boots\nRarity: Rare\nTest Span\nFlexile Sabatons\n--------\nQuality: +25% (augmented)\nArmour: 200\n--------\nSockets: S S \n--------\nItem Level: 80\n--------\n+100 to maximum Life\n30% increased Movement Speed (desecrated)\n10% increased Light Radius\n--------\nCorrupted";
        let search = Search::of(boots).unwrap();
        let on = |text: &str| search.filters.iter().find(|f| f.text == text).map(|f| f.on);
        assert_eq!(on("Armour"), Some(false));
        assert_eq!(on("Quality"), Some(false));
        assert_eq!(on("Corrupted"), Some(true));
        let found = |text: &str| search.filters.iter().find(|f| f.text == text).unwrap();
        assert_eq!(found("Item Level").min, Some(80.0));
        assert_eq!(found("Sockets 2").min, Some(2.0));
        assert_eq!(on("Sockets 2"), Some(false));
        assert_eq!(on("Base: Flexile Sabatons"), Some(false));
        let mut same_tier = search.clone();
        same_tier.accept("tier");
        let speed = same_tier.filters.iter().find(|f| f.text.ends_with("Speed"));
        assert_eq!(speed.unwrap().min, Some(30.0), "a tier of one number");
        assert_eq!(on("10% increased Light Radius"), Some(false));
        let filters = &search.query()["filters"];
        assert_eq!(filters["type_filters"]["filters"]["quality"], Value::Null);
        let corrupted = &filters["misc_filters"]["filters"]["corrupted"];
        assert_eq!(corrupted["option"], "true");

        let clean = Search::of(RING).unwrap();
        let option = clean.filters.iter().find(|f| f.text == "Corrupted");
        assert!(option.is_none(), "only shown on corrupted items");
        assert!(clean.filters.iter().all(|f| !f.text.starts_with("Quality")));
        let query = clean.query();
        let others = &query["filters"]["misc_filters"]["filters"];
        for mark in ["corrupted", "mirrored", "sanctified", "fractured_item"] {
            assert_eq!(others[mark]["option"], "false", "{mark}");
        }
    }

    /// Two fractured modifiers, one of them part of the evasion.
    const FRACTURED_BOOTS: &str = "Item Class: Boots\nRarity: Rare\nTest Trail\nCinched Boots\n--------\nQuality: +20% (augmented)\nEvasion Rating: 438 (augmented)\n--------\nRequires: Level 65, 86 Dex\n--------\nSockets: S S \n--------\nItem Level: 83\n--------\n{ Fractured Prefix Modifier \"Phased\" (Tier: 2) — Evasion }\n+143(117-146) to Evasion Rating\n{ Fractured Prefix Modifier \"Cheetah's\" (Tier: 2) — Speed }\n30% increased Movement Speed\n{ Prefix Modifier \"Cobalt\" (Tier: 8) — Mana }\n+21(15-24) to maximum Mana\n{ Suffix Modifier \"of the Volcano\" (Tier: 3) — Elemental, Fire, Resistance }\n+32(31-35)% to Fire Resistance\n{ Suffix Modifier \"of Diversion\" (Tier: 2) — Evasion }\nGain Deflection Rating equal to 20(18-20)% of Evasion Rating\n{ Suffix Modifier \"of Granite Skin\" (Tier: 6) }\n+114(98-124) to Stun Threshold\n--------\nFractured Item";

    #[test]
    fn fractured_modifiers_are_searched_as_fractured() {
        let item = parse_item(FRACTURED_BOOTS).unwrap();
        assert_eq!(item.mods.len(), 6, "\"Fractured Item\" is not one");
        let mut search = Search::new(&item).unwrap();
        search.accept("tier");
        let of = |search: &Search, end: &str| {
            let place = search.filters.iter().position(|f| f.text.ends_with(end));
            place.unwrap()
        };
        let speed = of(&search, "Movement Speed");
        for place in [speed, of(&search, "to Evasion Rating")] {
            let filter = &search.filters[place];
            assert_eq!((filter.on, filter.fractured), (true, Some(true)));
        }
        let mana = of(&search, "maximum Mana");
        assert_eq!(search.filters[mana].fractured, Some(false));
        let resistance = of(&search, "Elemental Resistance");
        assert_eq!(search.filters[resistance].fractured, None, "a total");
        let groups = |search: &Search| search.query()["stats"].as_array().unwrap().clone();
        let has = |groups: &[Value], id: &str| groups.iter().any(|g| g.to_string().contains(id));
        let before = groups(&search);
        // More groups make it too complex for the site.
        assert_eq!(before.len(), 1);
        assert_eq!(before[0]["type"], "and");
        let ids = |group: &Value| {
            let filters = group["filters"].as_array().unwrap().iter();
            let ids = filters.map(|f| f["id"].as_str().unwrap().to_string());
            ids.collect::<Vec<_>>()
        };
        let shown = search.filters.iter().filter(|f| f.on && f.counted);
        let shown = shown.map(|f| {
            if f.is_fractured() {
                f.fracture[0]
            } else {
                f.ids[0]
            }
        });
        assert_eq!(
            ids(&before[0]),
            shown.collect::<Vec<_>>(),
            "in the app's order"
        );
        assert_eq!(ids(&before[0]).len(), 5);
        assert!(ids(&before[0])[0].starts_with("fractured."));
        assert!(
            has(
                &before,
                r#"{"id":"fractured.stat_53045048","value":{"min":117.0}}"#
            ),
            "its own evasion only"
        );
        assert!(has(
            &before,
            r#"{"id":"fractured.stat_2250533757","value":{"min":30.0}}"#
        ));
        assert!(!has(&before, "explicit.stat_2250533757"));

        // The fractured ones are needed even when not all of the others are.
        search.need = 2;
        let some = groups(&search);
        assert_eq!(some.len(), 2);
        assert_eq!(
            (&some[0]["type"], &some[1]["type"]),
            (&json!("and"), &json!("count"))
        );
        assert!(!has(&some[1..], "fractured."));
        assert_eq!(some[0]["filters"].as_array().unwrap().len(), 2);
        search.need = 3;

        // Any other can be marked, and these can be searched like any other.
        search.filters[speed].fractured = Some(false);
        search.filters[mana].fractured = Some(true);
        search.filters[mana].on = true;
        let after = groups(&search);
        assert!(has(&after, "explicit.stat_2250533757"));
        assert!(has(&after, "fractured.stat_1050105434"));

        // With nothing else on.
        search
            .filters
            .iter_mut()
            .for_each(|f| f.on = f.text.ends_with("maximum Mana"));
        assert_eq!(groups(&search).len(), 1);
    }

    #[test]
    fn a_fractured_resistance_stays_out_of_the_total() {
        let text = FRACTURED_BOOTS.replace("{ Suffix Modifier \"of the Volcano\"", "{ Suffix Modifier \"of Ice\" (Tier: 7) }\n+13(11-15)% to Cold Resistance\n{ Fractured Suffix Modifier \"of the Volcano\"");
        let search = Search::of(&text).unwrap();
        let fractured = |text: &str| {
            search
                .filters
                .iter()
                .find(|f| f.text == text)
                .map(|f| f.fractured)
        };
        assert_eq!(fractured("+32% to Fire Resistance"), Some(Some(true)));
        assert_eq!(fractured("+13% Elemental Resistance"), Some(None));
    }

    #[test]
    fn marking_one_finds_fractured_items() {
        let mut search = Search::of(RING).unwrap();
        let without = |search: &Search| {
            let query = search.query();
            query["filters"]["misc_filters"]["filters"]["fractured_item"].clone()
        };
        assert_eq!(without(&search)["option"], "false");
        let place = search
            .filters
            .iter()
            .position(|f| f.fractured.is_some())
            .unwrap();
        let filters = search.filters.iter().enumerate();
        let filters = filters.map(|(i, f)| (f.on || i == place, f.min, f.max, i == place));
        let choice = Choice {
            possible: vec![],
            filters: filters.collect(),
            need: search.need,
            listings: search.listings,
            same_modifiers: false,
        };
        search.choose(&choice);
        assert_eq!(without(&search), Value::Null);
        assert!(search.query()["stats"].to_string().contains("fractured."));
    }

    #[test]
    fn lists_modifiers_in_order_with_their_tiers() {
        let line = |text: &str, kind, tier, part| Modifier {
            text: text.into(),
            kind,
            tier: Some(tier),
            part: Some(part),
            ..Modifier::default()
        };
        let mut item = parse_item("Item Class: Boots\nRarity: Rare\nTest Span\nFlexile Sabatons\n--------\nArmour: 200\nEvasion Rating: 100\n--------\nItem Level: 80").unwrap();
        let implicit = Modifier {
            tier: None,
            ..line("+10% to Fire Resistance", Kind::Implicit, 0, 0)
        };
        item.mods = vec![
            implicit,
            line("30% increased Armour and Evasion", Kind::Prefix, 5, 1),
            line("+20 to maximum Life", Kind::Prefix, 5, 1),
            line("+90 to maximum Life", Kind::Prefix, 2, 2),
            line("+30% to Cold Resistance", Kind::Suffix, 3, 3),
            line("+20% to Fire Resistance", Kind::Suffix, 6, 4),
        ];
        let search = Search::new(&item).unwrap();
        let rows: Vec<_> = search
            .filters
            .iter()
            .filter(|f| !f.option)
            .map(|f| {
                let tiers: Vec<_> = f.levels.iter().map(|l| l.tier).collect();
                (f.text.as_str(), f.kind, tiers)
            })
            .collect();
        // The first two are its armour and evasion.
        let hybrid = "30% increased Armour and Evasion";
        assert_eq!(rows[2], (hybrid, Kind::Prefix, vec![5]));
        assert_eq!(rows[3], ("110 to maximum Life", Kind::Prefix, vec![5, 2]));
        let total = "+60% Elemental Resistance";
        assert_eq!(rows[4], (total, Kind::Suffix, vec![3, 6]));
    }

    #[test]
    fn any_armour_is_not_searched_for() {
        let mut helmet = Search::of("Item Class: Helmets\nRarity: Rare\nTest Crown\nFierce Greathelm\n--------\nArmour: 300\n--------\nItem Level: 81\n--------\n+100 to maximum Life").unwrap();
        helmet.filters.iter_mut().for_each(|f| f.min = None); // any
        assert!(helmet.query()["filters"].get("equipment_filters").is_none());
    }

    #[test]
    fn adds_up_modifiers_with_the_same_text() {
        let text = "Item Class: Belts\nRarity: Rare\nTest Coil\nOrnate Belt\n--------\nItem Level: 75\n--------\n+49 to maximum Life\n+100 to maximum Life";
        let belt = close(text);
        assert_eq!(belt.filters.iter().filter(|f| f.counted).count(), 1);
        assert_eq!(belt.filters[0].text, "149 to maximum Life");
        assert_eq!(belt.filters[0].min, Some(134.0));
    }

    #[test]
    fn numbers_that_never_change_must_match() {
        assert_eq!(rolled("5% per 10 Life", "#% per 10 Life"), Some(Some(5.0)));
        assert_eq!(rolled("5% per 20 Life", "#% per 10 Life"), None);
        assert_eq!(lower(-10.0, 10), -11.0);
        assert_eq!(lower(80.0, 10), 72.0);
        assert_eq!(lower(7.3, 0), 7.3);
    }

    #[test]
    fn address_holds_the_search() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
        let address = close(RING).address("Test League");
        let packed = address
            .strip_prefix("https://www.pathofexile.com/trade2/search/poe2/Test%20League/")
            .unwrap();
        let packed = URL_SAFE.decode(packed).unwrap();
        let json = miniz_oxide::inflate::decompress_to_vec(&packed[10..packed.len() - 8]).unwrap();
        assert_eq!(
            serde_json::from_slice::<Value>(&json).unwrap(),
            search(RING)
        );
    }
}
