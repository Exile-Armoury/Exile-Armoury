import { deflateSync } from "node:zlib";

/** The code Path of Building 2 has for a build. */
export const pack = (xml) => deflateSync(xml).toString("base64").replaceAll("+", "-").replaceAll("/", "_");

// Items as the game copies them.
export const boots = `Item Class: Boots
Rarity: Rare
Carrion Span
Flexile Sabatons
--------
Quality: +20% (augmented)
Armour: 180 (augmented)
Evasion Rating: 163 (augmented)
--------
Sockets: S S 
--------
Item Level: 82
--------
+18% to Fire Resistance (rune)
--------
+148 to maximum Life (fractured)
30% increased Movement Speed
+39% to Cold Resistance
+50 to Armour
--------
Corrupted`;

/** Two fractured modifiers, one of them part of the evasion. */
export const fracturedBoots = `Item Class: Boots
Rarity: Rare
Test Trail
Cinched Boots
--------
Quality: +20% (augmented)
Evasion Rating: 438 (augmented)
--------
Requires: Level 65, 86 Dex
--------
Sockets: S S 
--------
Item Level: 83
--------
{ Fractured Prefix Modifier "Phased" (Tier: 2) — Evasion }
+143(117-146) to Evasion Rating
{ Fractured Prefix Modifier "Cheetah's" (Tier: 2) — Speed }
30% increased Movement Speed
{ Prefix Modifier "Cobalt" (Tier: 8) — Mana }
+21(15-24) to maximum Mana
{ Suffix Modifier "of the Volcano" (Tier: 3) — Elemental, Fire, Resistance }
+32(31-35)% to Fire Resistance
{ Suffix Modifier "of Diversion" (Tier: 2) — Evasion }
Gain Deflection Rating equal to 20(18-20)% of Evasion Rating
{ Suffix Modifier "of Granite Skin" (Tier: 6) }
+114(98-124) to Stun Threshold
--------
Fractured Item`;

export const ring = `Item Class: Rings
Rarity: Rare
Test Loop
Sapphire Ring
--------
Item Level: 75
--------
+25% to Cold Resistance (implicit)
--------
+92 to maximum Life
+32% to Fire Resistance`;

export const currency = `Item Class: Stackable Currency
Rarity: Currency
Chaos Orb
--------
Stack Size: 10/20
--------
Removes a random modifier and augments a Rare item with a new random modifier`;

export const build = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
<Build level="82" className="Duelist" ascendClassName="Master at Arms">
  <PlayerStat stat="FireResist" value="75"/><PlayerStat stat="FireResistOverCap" value="4"/>
</Build>
<Items activeItemSet="1">
<Item id="1">
Rarity: RARE
Loath Clasp
Lunar Amulet
Implicits: 0
{suffix}{range:0.75}+(26-30)% to Cold Resistance
</Item>
<ItemSet id="1"><Slot name="Amulet" itemId="1"/></ItemSet>
</Items>
</PathOfBuilding2>`;

/** Has weapons in its first and third set. */
export const armedBuild = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
<Build level="82" className="Duelist" ascendClassName="Master at Arms"/>
<Items activeItemSet="1">
<Item id="1">
Rarity: RARE
Test Skewer
Greatsword
Implicits: 0
{prefix}{range:0.5}(110-134)% increased Physical Damage
</Item>
<Item id="2">
Rarity: RARE
Test String
Warden Bow
Implicits: 0
</Item>
<Item id="3">
Rarity: MAGIC
Transcendent Life Flask
Implicits: 0
</Item>
<ItemSet id="1"><Slot name="Weapon 1" itemId="1"/><Slot name="Weapon 1 Set 3" itemId="2"/><Slot name="Flask 1" itemId="3"/></ItemSet>
</Items>
</PathOfBuilding2>`;

export const normalBelt = `Item Class: Belts
Rarity: Normal
Heavy Belt
--------
Item Level: 80
--------
25% increased Stun Threshold (implicit)`;

/** Copied with modifier details on. The second prefix has three lines. */
export const hybrid = `Item Class: Body Armours
Rarity: Rare
Viper Carapace
Tournament Mail
--------
Armour: 632 (augmented)
Evasion Rating: 576 (augmented)
--------
Item Level: 81
--------
{ Implicit Modifier — Resistance }
+20(20-25)% to Lightning Resistance
--------
{ Prefix Modifier "First" (Tier: 1) — Life }
+236(225-250) to maximum Life
{ Prefix Modifier "Second" (Tier: 1) — Defences }
+43(42-52) to Armour
+40(40-50) to Evasion Rating
39(39-42)% increased Armour and Evasion
{ Prefix Modifier "Third" (Tier: 5) — Defences }
61(56-67)% increased Armour and Evasion
{ Suffix Modifier "of Test" (Tier: 3) — Defences }
+34(32-37)% of Armour also applies to Elemental Damage`;

/** The trade site has its last two lines as one modifier. Made up from the site's own wording. */
export const twoLines = `Item Class: Charms
Rarity: Unique
Nascent Hope
Thawing Charm
--------
Item Level: 80
--------
Upgrades Radius to Large
Requires no charge to use
Cannot be used more than once per second
--------
Flavour text.`;

/** Copied from the game. */
export const jewel = `Item Class: Jewels
Rarity: Magic
Perforating Emerald of Alacrity
--------
Item Level: 79
--------
{ Prefix Modifier "Perforating" (Tier: 1) — Damage, Attack }
9(9-12)% increased Damage with Bows
{ Suffix Modifier "of Alacrity" (Tier: 1) — Attack, Speed }
3(2-4)% increased Attack Speed
--------
Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.`;

/** Copied from the game. */
export const waystone = `Item Class: Waystones
Rarity: Magic
Precise Waystone (Tier 1)
--------
Monster Level: 65
Revives Available: 5
Pack Size: +7% (augmented)
Waystone Drop Chance: +10% (augmented)
--------
Item Level: 60
--------
{ Prefix Modifier "Precise" (Tier: 1) }
Monsters have 16(10-20)% increased Accuracy Rating
--------
Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.`;

/** Copied from the game. */
export const ultimatum = `Item Class: Inscribed Ultimatum
Rarity: Currency
Inscribed Ultimatum
--------
Area Level: 80
Number of Trials: 10
Deadly
--------
Item Level: 80
--------
Mortals spend their lives wondering which
fate shall be theirs. Chaos takes amusement
in knowing the answer: all of them.
--------
Take this item to The Temple of Chaos to participate in a Trial of Chaos.`;

/** Shields have three classes since 1.0. */
export const towerShield = `Item Class: Tower Shields
Rarity: Magic
Fecund Stone Tower Shield of the Protector
--------
Quality: +8% (augmented)
Block chance: 26%
Armour: 129 (augmented)
--------
Requires: Level 52, 52 Str
--------
Sockets: S
--------
Item Level: 80
--------
Grants Skill: Raise Shield
--------
{ Prefix Modifier "Fecund" (Tier: 2) — Life }
+176(160-179) to maximum Life
{ Suffix Modifier "of the Protector" (Tier: 2) — Physical }
7% additional Physical Damage Reduction`;

/** Has both kinds of damage. The numbers are from a real listing. */
export const bow = `Item Class: Bows
Rarity: Rare
Test Song
Ironwood Shortbow
--------
Physical Damage: 56-97 (augmented)
Elemental Damage: 21-37 (augmented), 3-193 (augmented)
Critical Hit Chance: 7.40% (augmented)
Attacks per Second: 1.25 (augmented)
--------
Requires: Level 67, 134 Dex
--------
Item Level: 80
--------
{ Prefix Modifier "Test" (Tier: 1) — Damage }
Adds 21 to 37 Cold Damage
{ Desecrated Suffix Modifier "of Testing" (Tier: 1) — Critical }
+2.4% to Critical Hit Chance
--------
Corrupted`;

export const unique = `Item Class: Bows
Rarity: Unique
Test Bow
Warden Bow
--------
Item Level: 80`;

/** A unique with ranges, copied with modifier details on. */
export const rolledUnique = `Item Class: Belts
Rarity: Unique
Meginord's Girdle
Rawhide Belt
--------
Item Level: 81
--------
{ Implicit Modifier — Life }
36(30-40)% increased Life Recovery from Flasks
--------
{ Unique Modifier — Attribute }
+44(40-50) to Strength
{ Unique Modifier }
100% increased Flask Charges gained`;

/** The game doesn't say which unique it is. */
export const unidentified = (
  base,
) => `Item Class: ${base.endsWith("Belt") ? "Belts" : base.endsWith("Club") ? "Two Hand Maces" : "Rings"}
Rarity: Unique
${base}
--------
Item Level: 80
--------
Unidentified`;
