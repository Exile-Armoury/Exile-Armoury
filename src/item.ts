// How items look, wherever they are shown.

import { asHeading, el } from "./dom";
import { explain, keyWordText } from "./keywords";
import { itemPicture } from "./pictures";

export type Rarity = "normal" | "magic" | "rare" | "unique";
export interface Modifier {
  text: string;
  /** With what each number could have rolled: "+43(40-59) to maximum Life". */
  ranged: string | null;
  kind: "rune" | "enchant" | "implicit" | "prefix" | "suffix" | "unique" | "other";
  fractured: boolean;
  /** Lines with the same number are one modifier. */
  part: number | null;
  /** 1 is the best. */
  tier: number | null;
  tiers: number | null;
}

export interface ItemName {
  /** Its own name if it has one, then its type. */
  name: string;
  rarity: Rarity;
  /** Only for weapons that can take one hand or two. */
  hands?: number | null;
}
/** What every view shows about an item. */
export interface ShownItem extends ItemName {
  properties: [string, string][];
  mods: Modifier[];
  /** What was done to it, such as "Corrupted". */
  marks: string[];
}

export const slotLabel = (slot: string) => slot.replaceAll("-", " ");
export const titleCase = (text: string) => text.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());

/** An item's own name and its type. Types never have a comma. */
export const splitName = (name: string) => name.split(/, (?=[^,]*$)/);

/** The item's name in the colour of its rarity, then its type. */
export function itemTitle({ name, rarity, hands }: ItemName) {
  const [title, type] = splitName(name);
  const line = el("div", rarity);
  line.append(el("span", "title rarity", title));
  const about = [type, hands && (hands === 2 ? "(Two-Handed)" : "(One-Handed)")].filter(Boolean).join(" ");
  if (about) {
    const rest = el("span", "muted type");
    if (type) rest.append(el("span", "comma", ", "));
    else rest.append(" ");
    rest.append(about);
    line.append(rest);
  }
  return line;
}

/** What every panel about an item starts with: its picture, then the answer, if any, over its name. */
export function itemHead(item: ItemName, answer?: HTMLElement, picture = true) {
  const head = el("div", "head");
  const text = el("div");
  if (answer) text.append(answer);
  text.append(asHeading(itemTitle(item), 2));
  if (picture) head.append(itemPicture(item));
  head.append(text);
  return head;
}

/** The heading of a section, with what its columns on the right are. */
export function sectionHeading(text: string | HTMLElement, ...columns: string[]) {
  const heading = el("div", "group");
  heading.append(asHeading(text instanceof HTMLElement ? text : el("div", "", text), 3));
  for (const column of columns) heading.append(el("div", "column", column));
  return heading;
}

type Property = ShownItem["properties"][number];
const isDefence = ([name]: Property) => /^(Armour|Evasion|Energy Shield)$/.test(name);
const isDamage = ([name]: Property) => name.startsWith("DPS");

/** Its armour, evasion and energy shield. */
export const defences = ({ properties }: ShownItem) => properties.filter(isDefence);
/** What a weapon does, or how a piece of armour protects. */
export const mainProperties = ({ properties }: ShownItem) => properties.filter((p) => isDefence(p) || isDamage(p));

/** A property's name and its value. */
export function propertyText([name, value]: Property) {
  const property = keyWordText(name);
  // "1680" is harder to read than "1,680".
  property.append(
    " ",
    el(
      "b",
      "",
      value.replace(/^\d{4,}$/, (digits) => Number(digits).toLocaleString("en")),
    ),
  );
  return property;
}

/** What is known about the item itself, by kind. */
function propertyRows({ properties, marks }: ShownItem) {
  const about = properties.filter((p) => !isDefence(p) && !isDamage(p));
  const groups: [string, HTMLElement[]][] = [
    ["Item", [...about.map(propertyText), ...marks.map((mark) => el("span", "badge bad", mark))]],
    ["Defences", properties.filter(isDefence).map(propertyText)],
    ["Damage", properties.filter(isDamage).map(propertyText)],
  ];
  return groups
    .filter(([, shown]) => shown.length)
    .flatMap(([kind, shown]) => {
      const list = el("div", "rest properties");
      list.append(...shown);
      return [el("div", "kind first", kind), list];
    });
}

export const fracturedBadge = () => explain(el("span", "badge fractured", "Fractured"), "Fracture");

function modifierText({ text, fractured }: Modifier) {
  const line = keyWordText(text);
  if (fractured) line.append(" ", fracturedBadge());
  return line;
}

/** What each number could have rolled, in green if it rolled near the top. */
function modifierRange({ text, ranged }: Modifier) {
  const rolls = [...(ranged ?? "").matchAll(/([\d.]+)\(([\d.]+)-([\d.]+)\)/g)].map((m) => m.slice(1).map(Number));
  const cell = el("div", "range", rolls.map(([, min, max]) => `${min}-${max}`).join(", "));
  const spread = rolls.filter(([, min, max]) => max > min);
  const average = spread.reduce((sum, [roll, min, max]) => sum + (roll - min) / (max - min), 0) / spread.length;
  // More of these can be worse, so they aren't judged.
  const unclear = /\b(reduced|less|lose)\b/i.test(text);
  if (average >= 0.75 && !unclear) cell.classList.add("top");
  return cell;
}

const kindNames: Record<Modifier["kind"], string> = {
  rune: "Rune",
  enchant: "Enchant",
  implicit: "Implicit",
  prefix: "Prefix",
  suffix: "Suffix",
  unique: "Unique",
  other: "Other",
};

/** What kind a modifier is, to the left of the first one of each kind. */
export const kindCell = (kind: Modifier["kind"], last?: Modifier["kind"]) =>
  kind === last ? el("div", "kind") : el("div", "kind first", kindNames[kind]);

/** Modifiers by kind, with what they could have rolled and their tier on the right. */
function modifierTable(item: ShownItem) {
  const { mods } = item;
  const table = el("div", "table by-kind");
  if (mods.length) table.append(sectionHeading("Modifiers", "Range", "Tier"));
  table.append(...propertyRows(item));
  for (const [i, mod] of mods.entries()) {
    const last = mods[i - 1];
    table.append(kindCell(mod.kind, last?.kind));
    const joined = mod.part !== null && last?.part === mod.part;
    const tier = el("div", mod.tier === 1 ? "tier top" : "tier");
    // The lines of one modifier share its tier.
    if (mod.tier && !joined) {
      tier.textContent = `T${mod.tier}`;
      tier.title = mod.tiers ? `Tier ${mod.tier} of ${mod.tiers}. Tier 1 is the best.` : "Tier 1 is the best.";
    }
    const line = modifierText(mod);
    const range = modifierRange(mod);
    if (range.textContent || tier.textContent) {
      table.append(line, range, tier);
    } else {
      line.className = "rest";
      table.append(line);
    }
    // Set in a little, under the first line of the same modifier.
    if (joined) line.classList.add("joined");
  }
  return table;
}

/** What an item is and its modifiers. */
export const itemDetails = (item: ShownItem) => {
  const table = modifierTable(item);
  return table.children.length ? [table] : [];
};

/** An item by itself. The Gear tab, the overlay and trade listings all use this. */
export function itemCard(item: ShownItem, answer?: HTMLElement, ...notes: HTMLElement[]) {
  const card = el("article", `card item ${item.rarity}`);
  card.append(itemHead(item, answer), ...notes, ...itemDetails(item));
  return card;
}
