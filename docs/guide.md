# User Guide

- [Common tasks](#common-tasks)
- [Import a build](#import-a-build)
- [Item comparison](#item-comparison)
- [Price checks](#price-checks)
- [Data folder](#data-folder)

## Common Tasks

| Task                            | Steps                                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| Evaluate an item                | Hover over it in game and press `Ctrl+C`                                                    |
| Close the overlay               | Press `Esc` or click outside it                                                             |
| Review recent items and prices  | Open **History**, which keeps the last 100 items and their price checks                     |
| Update equipped gear            | Copy the item in game, then select **Set as …** in **History**                              |
| Add, change or remove an item   | Open **Gear**                                                                               |
| Choose what is shown, and where | **Settings** → **Item Results** and **Price Checks**                                        |
| Install an update               | **Settings** → **Startup and Updates**. A green dot on **Settings** indicates a new version |
| Exit the app                    | Use the tray or menu bar icon. Closing the window keeps the app running                     |

## Import a Build

Paste one of the following into **Settings** → **Import Code**:

| Source                                                            | What to paste                                                           |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Path of Building 2                                                | The code from **Import/Export Build** → **Generate**                    |
| [pobb.in](https://pobb.in) or [poe.ninja](https://poe.ninja/poe2) | The link to a shared Path of Building build                             |
| Mobalytics                                                        | The Path of Building code, if the build page provides one               |
| Maxroll                                                           | Import the link in Path of Building 2, then paste the code it generates |

Import the build again whenever it changes. This replaces the character's current build.

### Characters

The first build you import creates a character named after its class. To add another, select **New Character…** under **Character** in **Settings**, enter a name, then import that character's build. Use the same list to switch between them. Each has its own build and gear.

To rename or delete a character, rename or delete its folder in the data folder.

## Item Comparison

| Verdict   | Meaning                                                                                             |
| --------- | --------------------------------------------------------------------------------------------------- |
| Upgrade   | Scored stats only increase                                                                          |
| Sidegrade | Some scored stats increase and others decrease                                                      |
| Risky     | Loses chaos resistance, may uncap an elemental resistance, or has a dangerous map or trial modifier |
| Skip      | Scored stats only decrease                                                                          |

The overlay gives the reason for **Risky** below the verdict, then lists what is worse and what is better. **Capped** lists elemental resistances that change but stay at their cap.

**Scored stats:** resistances, life, mana, energy shield, armour, evasion, spirit, attributes, movement speed and weapon DPS. Other modifiers are shown but do not affect the verdict.

**Weapon damage:** builds do not include it, so the app estimates it from the weapon's type, quality and modifiers. Differences under 3% are ignored. For exact values, copy the weapon in game and select **Set as …**.

**Modifier tiers:** T1 is the highest.

## Price Checks

Select a league in **Settings** → **Price Checks**. Copying an item then also shows a price check. Select **Search** to find similar items on the [trade site](https://www.pathofexile.com/trade2). Copying an item never searches by itself, because the trade site limits how often searches can be made.

| Item                                         | Search                                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Unique                                       | Name and type. Select the modifiers that matter to search for the item's exact rolls or better. |
| Unidentified unique                          | Name and type, unidentified only. If it could be several uniques, select its picture first.     |
| Magic or rare                                | Item type, rarity and commonly sought modifiers, each at the same tier or better                |
| Normal                                       | Item type, rarity, item level, sockets and implicit modifiers                                   |
| Waystone                                     | Tier and rarity                                                                                 |
| Djinn Barya or Inscribed Ultimatum           | Name, area level and the Ultimatum's hint                                                       |
| Currency, runes, essences, omens and similar | No search. Shows the current price from [poe.ninja](https://poe.ninja/poe2/economy)             |

Unique items also show a poe.ninja price without a search. It does not account for rolls.

The source is shown below each price: **poe.ninja** is updated about every hour, and **Trade Site** is from current listings.

The bottom of **Settings** shows when the poe.ninja prices were last updated. They are collected about every hour, and the app checks for newer ones when it starts and every 15 minutes.

### Adjust a Search

- **Names with a number**, such as **Item Level** or **Armour:** select the name to include or exclude it, or edit its number. Item level and sockets start included only for normal items, and spirit only for sceptres.
- **Requires:** the highest level and attributes an item may require, to find gear you can wear. Starts excluded.
- **Damage:** a weapon's DPS starts included. If it has both physical and elemental damage, that is **Total DPS**. **Crit** starts included if a modifier raises it.
- **Map:** what a waystone shows about its map. **Waystone Drop Chance** and **Pack Size** start included.
- **Modifiers:** select one to include or exclude it. Those that are part of a number above them, such as the armour or DPS, start excluded.
- **Tier:** select a modifier's tier to only find items where that modifier is fractured. It turns gold, and is always needed. Modifiers that are fractured on the copied item start that way. Combined modifiers cannot be fractured.
- **Needed:** sets how many of the included modifiers an item must have. Shown when there are two or more.
- **Min and Max:** select a box, enter a number and press `Enter`. An empty box accepts any value. The overlay receives keyboard input until you finish.
- **Item type**, such as **Sapphire Ring:** select it when the type itself is valuable. On by default for normal items, tablets, waystones and relics.
- **Normal**, **Magic** or **Rare:** the item's own rarity. On by default, to find only items of the same rarity. Select it to find any rarity except unique, then select **Search**.
- **Instant Buyout:** select it to change between instant buyout, in-person and both, then select **Search**. This applies to the current search only. The default is in **Settings**.
- **Unidentified:** select it to find only unidentified uniques. On by default when yours is unidentified. Turn it off to see the modifiers it could have, and to select the ones you hope for.
- **Range:** what each modifier of a unique can roll. Empty if it is always the same.
- **Corrupted**, **Mirrored** or **Sanctified:** on by default if the copied item is, to find only others like it. Turn it off to find both. Uniques that are not corrupted have **Not Corrupted** instead. For other items, those that are corrupted, mirrored, sanctified or fractured are excluded unless the copied item is.
- **Desecrated:** shown if the copied item is. Select it to find only desecrated items.
- **Search:** highlighted when the search has changed since the results were found.
- **Values:** sets every minimum at once, except those you entered. Uniques and normal items only have **Exact Roll**.
  - **Exact Roll:** selects every modifier, at the item's own rolls or better.
  - **Same Tier:** accepts the lowest roll of each modifier's tier. Magic and rare items start with it.
  - **Any Roll:** selects the item type and every modifier, without minimums, to show how many similar items are listed. Each elemental resistance must match.

Elemental resistances are combined into one total, and so are modifiers with the same text. These use the trade site's pseudo modifiers where it has one. It has none for armour or evasion.

The trade site compares armour, evasion, energy shield, runic ward and DPS at 20% quality, so an item's own are worked out for that, unless it is corrupted. Include **Quality** to work them out for another, and to only find items with at least that quality.

### Results

The **estimated price**, marked with **~**, is based on the 10 cheapest listings, one for each seller. It excludes your own listings and outliers priced far below the rest. **Rough** indicates few listings or widely varying prices. Listings show asking prices, not completed sales.

Listings at the same price share a row. Select it to show each one. Point to a listing to view the full item, or select **Open in Browser** to continue on the trade site. When the search limit is reached, the app waits up to 10 seconds, or indicates how long to wait. The same search shows the same results for 15 minutes.

## Data Folder

Characters are stored in `Exile Armoury` in Documents. **Open Folder** under **Settings** → **Data and Integrations** shows the folder, and **Choose Folder…** changes it. If the new folder has no characters, yours are copied there.

To use an AI assistant, open the folder in one that works with folders, such as Claude Code or Antigravity. The app keeps its rules for the assistant up to date in `RULES.md`, and leaves `AGENTS.md` to you and your assistant.

If you changed `AGENTS.md` before version 0.8.1, ask your assistant to follow `RULES.md` and to keep only your own rules in `AGENTS.md`.

Each character has a folder in `characters`:

| File                      | Purpose                                                                                  |
| ------------------------- | ---------------------------------------------------------------------------------------- |
| `notes/current-build.xml` | The imported build. Path of Building 2 can open it                                       |
| `notes/current-build.md`  | A summary of the build and gear, for the assistant to read                               |
| `notes/gear/`             | Equipped items, one file for each slot                                                   |
| `notes/character.md`      | Optional. Resistance totals to use when no build is imported. The app does not change it |
| `guides/`                 | Build guides you add, for the assistant to read                                          |

Two more folders are for the assistant, and the app keeps them up to date:

| Folder    | Purpose                                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------------- |
| `prices/` | What currency and uniques cost, from poe.ninja. Needs **Price Check** and a league, and is updated about every hour |
| `trade/`  | How to write trade site searches. The assistant gives you a link, and you open it                                   |

For example, ask "What should I upgrade with 5 Divine Orbs?" or "Write a search for crafting bases in my public stash tabs."

If you chose a folder in version 0.3.0 or earlier, your first character stays directly in it. To add the instructions for an assistant, choose the folder again.

Resistance totals use this format:

```markdown
| Stat          | Value  |
| ------------- | ------ |
| Fire res      | 80%    |
| Cold res      | Capped |
| Lightning res | 75%    |
| Chaos res     | 19%    |
```
