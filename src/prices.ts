// Searches the trade site for items like one you copied, and gets going prices from poe.ninja.
// Shown in the overlay and History.

import { Channel, invoke } from "@tauri-apps/api/core";
import { el } from "./dom";
import {
  fracturedBadge,
  itemCard,
  itemTitle,
  kindCell,
  type Modifier,
  type ShownItem,
  sectionHeading,
  splitName,
  titleCase,
} from "./item";
import { keyWordText } from "./keywords";
import { itemPicture, pictureOf } from "./pictures";
import type { Report } from "./report";
import { age, timeAgo } from "./time";

// Mirrors the Rust types in src-tauri/core/src/trade.rs, listing.rs and src-tauri/src/prices.rs.
interface Filter {
  text: string;
  /** What the item has, if it has a number. */
  value: number | null;
  /** The lowest and highest to accept. Null accepts any. */
  min: number | null;
  max: number | null;
  /** The minimums it can start with. Empty for what isn't a roll. */
  minimums: Partial<Record<"exact" | "tier", number>>;
  /** The lowest and highest roll of the modifier's tier, if that is known. */
  tier: [number, number] | null;
  /** What each number in it can roll, for uniques. Empty for those that are always the same. */
  ranges: [number, number][];
  /** The tier of each modifier it adds up, if known. 1 is the best. */
  levels: { tier: number; tiers: number | null }[];
  kind: Modifier["kind"];
  on: boolean;
  /** Counts towards `need`. The others are always needed while they are on. */
  counted: boolean;
  /** About the item itself, such as its item level. */
  option: boolean;
  /** What its modifiers add up to, such as its armour, DPS or critical hit chance. */
  total: boolean;
  /** Its number is the highest to accept instead of the lowest. */
  at_most: boolean;
  /** Which row of buttons it is in. Empty for modifiers. */
  row: "" | (typeof ROWS)[number];
  /** Adds up modifiers of any kind, such as every elemental resistance. */
  sum: boolean;
  /** What it would be without quality: the part quality improves, then the rest. Only for totals. */
  plain: [number, number] | null;
  /** Whether it has to be fractured, which is always needed. Null if the site can't search for that. */
  fractured: boolean | null;
}
/** How close to the item's own rolls to search. */
type Values = keyof typeof VALUES;
/** How sellers trade. */
export type Listings = "instant" | "inPerson" | "both";
export interface Search {
  filters: Filter[];
  /** How many of the counted filters an item needs. */
  need: number;
  listings: Listings;
  /** What an unidentified unique could have: each modifier, and whether it is implicit. */
  possible: [string, boolean][];
}
export interface Market {
  unique: boolean;
  /** How many there are in the stack. */
  count: number;
  name: string;
  /** The type of a unique. */
  base: string | null;
}
interface Amount {
  amount: number;
  currency: string;
}
interface Listing extends Amount {
  itemLevel: number;
  listed: string;
  count: number;
  mine: boolean;
  tooCheap: boolean;
  item: ShownItem;
}
interface Prices {
  total: number;
  listings: Listing[];
  /** In each currency. The first is the one most listings ask for. */
  estimate: { prices: Amount[]; rough: boolean; ignored: number } | null;
}
/** Mirrors src-tauri/src/ninja.rs. */
interface Going {
  /** In each currency, the main one first. */
  price: Amount[];
  stack: Amount[] | null;
  /** Over a week, as a percentage. */
  change: number | null;
  listed: number | null;
}
/** A unique that an unidentified one could be. */
interface Possible {
  name: string;
  base: string;
  modifiers: string[];
  /** How to look for one. Has all it could have. */
  search: Search | null;
}
/** Mirrors src-tauri/src/history.rs. */
export interface Checked {
  /** Milliseconds since 1970. */
  at: number;
  /** In each currency, the main one first. */
  prices: Amount[];
  /** Only for the trade site. The others are from poe.ninja. */
  search: {
    league: string;
    total: number;
    rough: boolean;
    listings: Listings;
    filters: [text: string, min: number | null, max: number | null, fractured: boolean][];
    need: [number, number];
  } | null;
}
/** What the overlay does differently. */
export interface Place {
  /** Whether it shows the item's picture, next to the first price. */
  showsItem: boolean;
  /** The panel's size may have changed. */
  resized(): void;
  /** Whether the pointer is on a box to type in. A click there takes the keyboard from the game. */
  allowTyping(allowed: boolean): void;
  /** Takes the keyboard, and gives it back. */
  startTyping(): Promise<unknown>;
  stopTyping(): void;
  /** Gets the details of every listing, to show the one pointed at. */
  details: Details;
}
type Details = (cards: HTMLElement[]) => (card: HTMLElement | null, row: HTMLElement) => void;

/** The trade site stops counting here. */
const MOST_COUNTED = 10_000;
const SHOWN = 10;
/** Some uniques have one of dozens of modifiers. */
const MOST_MODIFIERS = 12;
/** Only finds unidentified ones, by the name its filter has. */
const UNIDENTIFIED = "Unidentified";
/** The rows of buttons, in order. */
const ROWS = ["Item", "Requires", "Defences", "Damage", "Map"] as const;
/** What a search can ask to be the same. The overlay only shows what comes after it. */
const CHOICE = /^(Rarity|Base|Hint): /;
/** About how long a browser takes to open. */
const OPENING = 2000;
const VALUES = { exact: "Exact Roll", tier: "Same Tier", any: "Any Roll" };
const LISTINGS: [Listings, string][] = [
  ["instant", "Instant Buyout"],
  ["inPerson", "In Person"],
  ["both", "Instant Buyout and In Person"],
];

/** Without the "ago", for a column that says what it is. */
const shortAge = (date: string) => age(date).replace(" ago", "").replace("Just now", "Now");

/** The currencies the trade site has prices in, by its short names for them. */
const CURRENCIES: Record<string, string> = {
  alch: "Orb of Alchemy",
  annul: "Orb of Annulment",
  aug: "Orb of Augmentation",
  chaos: "Chaos Orb",
  divine: "Divine Orb",
  exalted: "Exalted Orb",
  mirror: "Mirror of Kalandra",
  regal: "Regal Orb",
  transmute: "Orb of Transmutation",
  vaal: "Vaal Orb",
};
const currencyName = (currency: string) => CURRENCIES[currency] ?? titleCase(currency.replaceAll("-", " "));
const numberText = ({ amount }: Amount) => amount.toLocaleString("en", { maximumSignificantDigits: 6 });
/** The currency's name, such as "Exalted Orbs" or "Orbs of Alchemy" for anything but one. */
function unitText({ amount, currency }: Amount) {
  const name = currencyName(currency);
  return amount === 1 || !CURRENCIES[currency] ? name : name.replace(/(\S+?)( of .*)?$/, "$1s$2");
}

/** A price with the picture of its currency. An estimate starts with "~". */
function priceText(price: Amount, isEstimate = false, className = "") {
  const text = el("span", `money ${className}`, `${isEstimate ? "~" : ""}${numberText(price)} `);
  text.append(pictureOf(currencyName(price.currency), null), ` ${unitText(price)}`);
  return text;
}
/** The same price in the other currencies. */
const otherPrices = (prices: Amount[], isEstimate = false) =>
  prices.map((price) => {
    const line = el("div");
    line.append(priceText(price, isEstimate));
    return line;
  });
/** The answer, in large text. */
function bigLine(...nodes: (HTMLElement | string)[]) {
  const line = el("div", "big");
  line.append(...nodes);
  return line;
}

/** Next to the row in the main window, on whichever side has more room. */
const floating: Details = () => {
  let shown: HTMLElement | null = null;
  return (card, row) => {
    shown?.remove();
    shown = card;
    if (!card) return;
    card.classList.add("floating");
    document.body.append(card);
    const place = row.getBoundingClientRect();
    const below = innerHeight - place.bottom > place.top;
    const top = below ? place.bottom + 4 : place.top - card.offsetHeight - 4;
    card.style.top = `${Math.max(4, Math.min(top, innerHeight - card.offsetHeight - 4))}px`;
    card.style.left = `${Math.max(4, Math.min(place.left, innerWidth - card.offsetWidth - 4))}px`;
  };
};
const inWindow: Place = {
  showsItem: false,
  resized() {},
  allowTyping() {},
  startTyping: async () => {},
  stopTyping() {},
  details: floating,
};

function detailsCard(listing: Listing) {
  const notes = el("div", "muted notes", `Listed ${timeAgo(listing.listed)}`);
  const card = itemCard(listing.item, bigLine(priceText(listing)), notes);
  card.classList.add("details");
  return card;
}

const found = (total: number, league: string) =>
  `${total.toLocaleString()}${total >= MOST_COUNTED ? "+" : ""} found in ${league}`;

/** An item's price checks for History: each price, where and when it is from, then what was searched for. */
export function checkedList(checks: Checked[]) {
  const list = el("div", "checked");
  if (checks.length) list.append(sectionHeading("Price Checks"));
  for (const { at, prices, search } of checks) {
    const row = el("div");
    const price = el("strong", "", prices.length ? "" : search?.total ? "No Estimate" : "No Results");
    if (prices.length) price.append(priceText(prices[0], !!search));
    row.append(price, " ");
    if (search?.rough) row.append(el("span", "badge warn", "Rough"), " ");
    const time = el("time", "", age(at).toLowerCase()) as HTMLTimeElement;
    time.dateTime = new Date(at).toISOString();
    const source = el("span", "muted", search ? "Trade Site, " : "poe.ninja, ");
    source.append(time);
    if (search) source.append(`, ${found(search.total, search.league)}`);
    row.append(source);
    list.append(row);
    if (search) list.append(el("div", "muted", searchedFor(search)));
  }
  return list;
}

/** What an item cost when it was last checked. */
export function lastPrice(checks: Checked[]) {
  const last = checks.findLast(({ prices }) => prices.length);
  return last ? priceText(last.prices[0], !!last.search) : null;
}

/** Such as "Rare, Item Level (75+), Instant Buyout". */
function searchedFor({ filters, listings, need: [need, counted] }: NonNullable<Checked["search"]>) {
  const texts = filters.map(([text, min, max, fractured]) => {
    // The buttons don't say these either.
    const name = min === null ? text.replace(CHOICE, "") : text.replace(/^(Sockets|Quality) [\d.]+$/, "$1");
    const limits =
      max === null ? (min === null ? "" : ` (${min}+)`) : min === null ? ` (≤ ${max})` : ` (${min}-${max})`;
    return `${name}${limits}${fractured ? " Fractured" : ""}`;
  });
  if (need < counted) texts.push(`${need} of ${counted} modifiers`);
  texts.push(LISTINGS.find(([id]) => id === listings)![1]);
  return texts.join(", ");
}

/** The estimated price, then what it is based on. */
function estimateRows({ total, estimate }: Prices, league: string) {
  const notes = [`Trade Site, ${found(total, league)}`];
  const about = () => el("div", "muted", notes.join(", "));
  if (!estimate) {
    if (total) return [bigLine("No Estimate"), about()];
    return [bigLine("No Results"), el("div", "", "Try fewer filters."), about()];
  }
  const { prices, rough, ignored } = estimate;
  const answer = bigLine(priceText(prices[0], true, "estimate"));
  if (rough) answer.append(" ", el("span", "badge warn", "Rough"));
  if (ignored) notes.push(`${ignored} ${ignored === 1 ? "outlier" : "outliers"} excluded`);
  return [answer, ...otherPrices(prices.slice(1), true), about()];
}

/** The lowest and highest, such as "81-82", or just one if they are the same. */
const range = (low: string, high: string) => (low === high ? low : `${low}-${high}`);

/** The cheapest listings. Those at the same price share a row, which opens when it is clicked. */
function listingRows({ total, listings }: Prices, { details, resized }: Place) {
  if (!total) return [];
  const table = el("div", "table listings");
  table.append(sectionHeading("Cheapest Listings", "Item Level", "Listed"));
  const shown = listings.slice(0, SHOWN);
  const cards = shown.map(detailsCard);
  const point = details(cards);
  const label = (listing: Listing) =>
    JSON.stringify([listing.amount, listing.currency, listing.count, listing.mine, listing.tooCheap]);
  const groups: { listing: Listing; card: HTMLElement }[][] = [];
  for (const [i, listing] of shown.entries()) {
    const last = groups.at(-1);
    if (last && label(last[0].listing) === label(listing)) last.push({ listing, card: cards[i] });
    else groups.push([{ listing, card: cards[i] }]);
  }

  const row = (group: Listing[], card: HTMLElement) => {
    const [listing] = group;
    const node = el("div", listing.tooCheap ? "listing off" : "listing");
    node.tabIndex = 0;
    const price = el("div");
    price.append(priceText(listing, false, "strong"));
    if (listing.count > 1) price.append(el("span", "muted", ` ×${listing.count}`));
    if (group.length > 1) price.append(el("span", "muted", ` ${group.length} listings`));
    if (listing.mine) price.append(" ", el("span", "badge good", "You"));
    if (listing.tooCheap) price.append(" ", el("span", "badge", "Outlier"));
    const levels = group.map(({ itemLevel }) => itemLevel);
    const dates = group.map(({ listed }) => listed).sort();
    node.append(
      el("div", "kind"),
      price,
      el("div", "range", range(String(Math.min(...levels)), String(Math.max(...levels)))),
      el("div", "range", range(shortAge(dates[dates.length - 1]), shortAge(dates[0]))),
    );
    for (const type of ["mouseenter", "focus"]) node.addEventListener(type, () => point(card, node));
    for (const type of ["mouseleave", "blur"]) node.addEventListener(type, () => point(null, node));
    return node;
  };
  for (const group of groups) {
    const first = row(
      group.map(({ listing }) => listing),
      group[0].card,
    );
    table.append(first);
    if (group.length === 1) continue;
    const each = group.map(({ listing, card }) => row([listing], card));
    for (const node of each) node.hidden = true;
    first.setAttribute("role", "button");
    first.ariaExpanded = "false";
    const toggle = () => {
      const open = first.ariaExpanded === "false";
      first.ariaExpanded = String(open);
      for (const node of each) node.hidden = !open;
      resized();
    };
    first.addEventListener("click", toggle);
    first.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggle();
    });
    table.append(...each);
  }
  return [table];
}

/** The tier of a filter's modifier, or of each one it adds up. */
function tierCell({ levels }: Filter) {
  const all = levels.map(({ tier }) => tier);
  const cell = el("div", all.length && all.every((tier) => tier === 1) ? "tier top" : "tier");
  cell.textContent = all.map((tier) => `T${tier}`).join(", ");
  if (all.length > 1) cell.title = `Adds up modifiers of tiers ${all.join(", ")}. Tier 1 is the best.`;
  else if (all.length) {
    const of = levels[0].tiers ? ` of ${levels[0].tiers}` : "";
    cell.title = `Tier ${all[0]}${of}. Tier 1 is the best.`;
  }
  return cell;
}

/** What a unique's modifier can roll. Uniques have no tiers. */
function rangeCell({ ranges }: Filter) {
  const texts = ranges.map(([low, high]) => (low < 0 ? `${low} to ${high}` : `${low}-${high}`));
  return el("div", "range", texts.join(", "));
}

/** The numbers for "Modifiers Needed", which has only a few choices. */
function stepper(name: string, show: () => string, change: (direction: number) => void) {
  const value = el("span", "", show());
  const button = (label: string, title: string, direction: number) => {
    const node = el("button", "", label) as HTMLButtonElement;
    node.type = "button";
    node.title = title;
    node.setAttribute("aria-label", `${title}: ${name}`);
    node.addEventListener("click", () => {
      change(direction);
      value.textContent = show();
    });
    return node;
  };
  const node = el("div", "stepper");
  node.append(button("−", "Less", -1), value, button("+", "More", 1));
  return node;
}

/**
 * The going price on poe.ninja. Fills in when it arrives.
 * `showIn` shows it in the currency the listings use, so the two are easy to compare.
 */
function goingPrice(report: Report, market: Market, league: string, place: Place, about: HTMLElement[]) {
  const section = el("div", "answer");
  // The trade site's part says it too.
  const from = report.search ? "poe.ninja" : `poe.ninja, ${league}`;
  const say = (text: string, className = "") => [
    bigLine("poe.ninja Price"),
    el("div", className, text),
    ...(report.search ? [] : [el("div", "muted", league)]),
  ];
  const text = el("div");
  text.append(...say("Loading…"));
  // The item's own card doesn't say which one was picked.
  const picked = isUnidentified(report);
  if (picked) {
    const row = el("div", "head");
    const name = el("div");
    name.append(itemTitle({ name: [market.name, market.base].filter(Boolean).join(", "), rarity: "unique" }));
    name.append(text);
    row.append(pictureOf(market.name, market.base, place.resized), name);
    section.append(row);
  } else {
    section.append(text);
  }
  section.append(...about);
  let latest = 0;
  const answer = async (currency?: string) => {
    try {
      const going = await invoke<Going | null>("going_price", { text: report.text, currency });
      if (!going) return say(`poe.ninja has no price for this ${market.unique ? "unique" : "item"}.`);
      const { price, stack, change, listed } = going;
      const row = bigLine(priceText(price[0], false, "estimate"));
      if (stack) row.append(el("span", "muted", " each"));
      const notes = [from];
      if (change !== null && Math.abs(change) >= 1) {
        notes.push(`${change > 0 ? "up" : "down"} ${Math.round(Math.abs(change)).toLocaleString("en")}% this week`);
      }
      if (listed !== null) notes.push(`${listed.toLocaleString("en")} listed`);
      const rows = [row, ...otherPrices(price.slice(1))];
      if (stack) {
        const total = el("div", "", `Your stack of ${market.count.toLocaleString("en")}: `);
        total.append(priceText(stack[0]));
        rows.push(total, ...otherPrices(stack.slice(1)));
      }
      rows.push(el("div", "muted", notes.join(", ")));
      return rows;
    } catch (error) {
      return say(String(error), "bad");
    }
  };
  const showIn = async (currency?: string) => {
    const mine = ++latest;
    const rows = await answer(currency);
    if (mine !== latest) return; // asked again since
    text.replaceChildren(...rows);
    place.resized();
  };
  void showIn();
  return { section, showIn };
}

const isUnidentified = ({ verdict, rarity }: Report) => verdict === "unidentified" && rarity === "unique";

/** Whether there is any way to price it. */
export const hasPrice = (report: Report) => !!(report.search || report.market || isUnidentified(report));
/** Whether its prices have anything to click. */
export const hasButtons = (report: Report) => !!report.search || isUnidentified(report);

/** What it is worth: from poe.ninja, the trade site or both. */
export function pricePanel(report: Report, league: string, place: Place = inWindow) {
  return isUnidentified(report) ? unidentifiedPanel(report, league, place) : knownPanel(report, league, place);
}

/** Lets the player say which unique an unidentified one is, by its picture. Then it is priced like any other. */
function unidentifiedPanel(report: Report, league: string, place: Place) {
  const panel = el("section", "prices");
  const show = (...nodes: HTMLElement[]) => {
    panel.replaceChildren(...nodes);
    place.resized();
  };
  const section = (...nodes: HTMLElement[]) => {
    const node = el("div", "answer");
    node.append(bigLine("Unidentified Unique"), ...nodes);
    return node;
  };

  async function pick(possible: Possible[], name: string | null) {
    const picked = await invoke<Report | null>("pick_unique", { text: report.text, name });
    if (!picked) return;
    report = picked;
    place.details([]);
    if (name) known(possible);
    else choose(possible);
  }

  function known(possible: Possible[]) {
    const search = possible.find(({ name }) => name === report.market?.name)?.search;
    if (search) report = { ...report, search };
    const about = [el("div", "muted", "Price of identified items.")];
    if (possible.length === 1) about.unshift(el("div", "muted", "The only unique listed for this base type."));
    if (possible.length > 1) {
      const change = el("button", "primary", "Change");
      change.addEventListener("click", () => void pick(possible, null));
      const actions = el("div", "actions");
      actions.append(change);
      about.push(actions);
    }
    show(knownPanel(report, league, place, about));
  }

  function choose(possible: Possible[]) {
    const choices = el("div", "choices");
    const cards = possible.map(({ name, base, modifiers }) => {
      const card = el("article", "card unique details");
      const lines = el("div", "notes");
      lines.append(...modifiers.slice(0, MOST_MODIFIERS).map((text) => keyWordText(text)));
      if (modifiers.length > MOST_MODIFIERS) lines.append(el("div", "muted", "…"));
      card.append(itemTitle({ name: `${name}, ${base}`, rarity: "unique" }), lines);
      return card;
    });
    const point = place.details(cards);
    for (const [i, { name, base }] of possible.entries()) {
      const button = el("button", "choice") as HTMLButtonElement;
      button.type = "button";
      button.append(pictureOf(name, base, place.resized), el("b", "rarity unique", name));
      for (const type of ["mouseenter", "focus"]) button.addEventListener(type, () => point(cards[i], button));
      for (const type of ["mouseleave", "blur"]) button.addEventListener(type, () => point(null, button));
      button.addEventListener("click", () => {
        point(null, button);
        void pick(possible, name);
      });
      choices.append(button);
    }
    show(section(el("div", "", "Select the picture that matches the item."), choices));
  }

  async function start() {
    const named = splitName(report.name).length > 1;
    try {
      const possible = await invoke<Possible[]>("possible_uniques", { text: report.text });
      if (named) known(possible);
      else if (possible.length === 1) await pick(possible, possible[0].name);
      else if (possible.length) choose(possible);
      else show(section(el("div", "", "No uniques are listed for this base type.")), knownPanel(report, league, place));
    } catch (error) {
      if (named) known([]);
      else show(section(el("div", "bad", String(error))), knownPanel(report, league, place));
    }
  }
  panel.append(section(el("div", "", "Loading…")));
  void start();
  return panel;
}

/** `about` goes under the price from poe.ninja. */
function knownPanel(report: Report, league: string, place: Place, about: HTMLElement[] = []) {
  const panel = pricesPanel(report, league, place, about);
  const first = panel.querySelector(".answer");
  // One that was picked from the pictures has its own.
  if (!place.showsItem || !first || (isUnidentified(report) && report.market)) return panel;
  const head = el("div", "head");
  first.before(head);
  head.append(itemPicture(report), first);
  return panel;
}

function pricesPanel(report: Report, league: string, place: Place, about: HTMLElement[]) {
  if (!report.search) {
    const panel = el("section", "prices");
    if (report.market) panel.append(goingPrice(report, report.market, league, place, about).section);
    return panel;
  }
  const going = report.market && goingPrice(report, report.market, league, place, about);
  const panel = searchPanel(report, league, place, ({ estimate }) => {
    if (estimate) void going?.showIn(estimate.prices[0].currency);
  });
  if (going) panel.prepend(going.section);
  return panel;
}

/** What to search for, and what it found. Only searches when asked to, because the trade site limits how often. */
function searchPanel(report: Report, league: string, place: Place, onFound: (prices: Prices) => void) {
  const search = structuredClone(report.search!);
  const { filters } = search;
  const unique = report.rarity === "unique";
  /** Uniques and implicit modifiers don't have tiers. */
  const hasTiers = report.rarity === "magic" || report.rarity === "rare";
  let values: Values = hasTiers ? "tier" : "exact";
  const quality = filters.find((filter) => filter.option && filter.text === "Quality");
  /** The quality the armour and so on in the boxes are for. */
  let shownQuality = quality?.value ?? 0;
  /** Those whose minimum the player typed, which only the player changes. */
  const typedMinimums = new Set<Filter>();
  const counted = () => filters.filter((filter) => filter.on && filter.counted && !filter.fractured).length;
  const modifiers = filters.filter((filter) => !filter.option && !filter.total);
  const unidentified = filters.find((filter) => filter.option && filter.text === UNIDENTIFIED);
  /** Such as its item level and armour. */
  const numbers = filters.filter((filter) => filter.total || (filter.option && filter.value !== null));
  const base = filters.find((filter) => filter.text.startsWith("Base: "));
  const chosen = () => ({ values, need: search.need, on: filters.map((filter) => filter.on) });
  const start = chosen();
  /** What was chosen before Exact Roll or Any Roll, which a second click brings back. */
  let earlier = start;

  const panel = el("section", "prices");
  const answer = el("div", "answer");
  answer.setAttribute("role", "status");
  const list = el("div", "table filters");
  const results = el("div");
  const searchButton = el("button", "", "Search") as HTMLButtonElement;
  const browserButton = el("button", "end", "Open in Browser") as HTMLButtonElement;
  const actions = el("div", "actions");
  actions.append(searchButton, browserButton);

  /** A box to type a minimum or maximum in. Empty accepts any. */
  function limit(filter: Filter, end: "min" | "max") {
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "decimal";
    input.placeholder = "Any";
    input.setAttribute("aria-label", `${end === "min" ? "Minimum" : "Maximum"}: ${filter.text}`);
    if (filter.tier && hasTiers) input.title = `Its tier rolls ${filter.tier[0]}-${filter.tier[1]}. Empty accepts any.`;
    const show = () => (input.value = filter[end] === null ? "" : String(filter[end]));
    show();
    input.addEventListener("pointerenter", () => place.allowTyping(true));
    input.addEventListener("pointerleave", () => place.allowTyping(false));
    input.addEventListener("pointerdown", async (event) => {
      if (document.activeElement === input && document.hasFocus()) return; // already typing
      event.preventDefault();
      await place.startTyping();
      // The top of the tier is the usual maximum, so it is there to keep or type over.
      if (end === "max" && !input.value && filter.tier) input.value = String(filter.tier[1]);
      input.focus();
      input.select();
    });
    input.addEventListener("input", () => end === "min" && typedMinimums.add(filter));
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      input.blur();
      void run();
    });
    input.addEventListener("blur", ({ relatedTarget: next }) => {
      const before = [filter.min, filter.max].join();
      const typed = input.value.trim().replace(",", ".");
      const number = Number(typed);
      if (!typed) filter[end] = null;
      else if (Number.isFinite(number)) filter[end] = number;
      const { min, max } = filter;
      // The one just typed wins.
      if (min !== null && max !== null && min > max) {
        filter[end === "min" ? "max" : "min"] = filter[end];
        typedMinimums.add(filter);
      }
      for (const other of list.querySelectorAll<HTMLInputElement>(`[data-filter="${input.dataset.filter}"]`)) {
        const value = filter[other.dataset.end as "min" | "max"];
        other.value = value === null ? "" : String(value);
      }
      if (filter === quality) changeQuality();
      // Typing in the box of one that is off means it is wanted.
      if (!filter.on && [filter.min, filter.max].join() !== before) {
        switchTo(filter, true);
        // The boxes are new, so the one typed in next is too.
        if (next instanceof HTMLInputElement && next.dataset.end) {
          const { filter: at, end } = next.dataset;
          setTimeout(() => {
            const box = list.querySelector<HTMLInputElement>(`[data-filter="${at}"][data-end="${end}"]`);
            box?.focus();
            box?.select();
          });
        }
      }
      showChanged();
    });
    input.dataset.end = end;
    input.dataset.filter = String(filters.indexOf(filter));
    return input;
  }
  // Moving to another box keeps the keyboard.
  panel.addEventListener("focusout", () =>
    setTimeout(() => {
      if (!(document.activeElement instanceof HTMLInputElement && document.activeElement.type === "text")) {
        place.stopTyping();
      }
    }),
  );

  /** The minimum for the values and quality chosen. Null accepts any. Undefined for what isn't a roll. */
  function minimum({ minimums, plain, value, total: isTotal }: Filter) {
    if (values === "any" && !isTotal && minimums.exact !== undefined) return null;
    const min = minimums[values === "any" ? "tier" : values];
    if (!plain || min === undefined || shownQuality === quality?.value) return min;
    const total = plain[0] * (1 + shownQuality / 100) + plain[1];
    return Math.floor((min * total) / value! + 1e-6);
  }

  /** Works out every minimum again, except those the player typed. */
  function refill() {
    for (const [i, filter] of filters.entries()) {
      const min = minimum(filter);
      if (min === undefined || typedMinimums.has(filter)) continue;
      if (min !== null && filter.max !== null && filter.max < min) continue; // a maximum was typed
      filter.min = min;
      const box = list.querySelector<HTMLInputElement>(`[data-filter="${i}"][data-end="min"]`);
      if (box) box.value = min === null ? "" : String(min);
    }
  }

  /** While Quality is off, the armour and so on are for the usual one. */
  function changeQuality() {
    shownQuality = (quality?.on ? quality.min : null) ?? quality?.value ?? 0;
    refill();
  }

  /** The boxes to type in, each in its own column. One that is off still shows its minimum. */
  const limits = (filter: Filter) => {
    if (filter.value === null) return [el("div"), el("div")];
    const min = limit(filter, "min");
    if (!filter.on) min.classList.add("off");
    return [min, filter.on ? limit(filter, "max") : el("div")];
  };

  function switchTo(filter: Filter, on: boolean, fractured = filter.fractured) {
    // Whatever is switched on for a unique matters. For others, needing all of them stays that way.
    const all = unique || search.need >= counted();
    filter.on = on;
    filter.fractured = fractured;
    // An unidentified item has no modifiers to look for.
    if (on && filter === unidentified) for (const other of modifiers) other.on = false;
    if (on && unidentified && modifiers.includes(filter)) unidentified.on = false;
    if (filter.counted) search.need = all ? counted() : Math.max(1, Math.min(search.need, counted()));
    if (filter === quality) changeQuality();
    drawFilters();
    showChanged();
    place.resized();
  }

  function row(filter: Filter) {
    const last = filter.fractured !== null ? fractureButton(filter) : unique ? rangeCell(filter) : tierCell(filter);
    // The trade site can't search for it, so it is only there to read.
    if (!filter.counted) return [keyWordText(filter.text, "muted"), el("div"), el("div"), last];
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = filter.on;
    box.addEventListener("change", () => switchTo(filter, box.checked));
    const label = el("label", filter.on ? "" : "off");
    const text = keyWordText(filter.text);
    if (filter.fractured) text.append(" ", fracturedBadge());
    label.append(box, text);
    return [label, ...limits(filter), last];
  }

  /** The tier, which can be clicked to only find items with the modifier fractured. */
  function fractureButton(filter: Filter) {
    const cell = tierCell(filter);
    const button = el("button", "", cell.textContent || "–") as HTMLButtonElement;
    button.type = "button";
    button.title = "Fracture";
    button.setAttribute("aria-label", `Fracture: ${filter.text}`);
    button.ariaPressed = String(filter.fractured);
    button.addEventListener("click", () => {
      switchTo(filter, true, !filter.fractured);
      // Drawing them again replaced the button.
      const place = filters.filter((other) => other.fractured !== null).indexOf(filter);
      list.querySelectorAll<HTMLElement>(".tier button")[place]?.focus({ preventScroll: true });
    });
    cell.replaceChildren(button);
    cell.removeAttribute("title");
    if (filter.fractured) cell.className = "tier fractured";
    return cell;
  }

  /** A button for a number about the item itself, with its minimum or maximum inside. */
  function valueButton(filter: Filter) {
    const node = el("div", filter.on ? "value on" : "value");
    // "Sockets 2" has its number in the box.
    const button = el("button") as HTMLButtonElement;
    const name = filter.at_most ? `${filter.text.replace("Requires ", "")} ≤` : filter.text.replace(/ [\d.]+$/, "");
    button.append(...keyWordText(name).childNodes);
    button.type = "button";
    button.ariaPressed = String(filter.on);
    button.addEventListener("click", () => switchTo(filter, !filter.on));
    const box = limit(filter, filter.at_most ? "max" : "min");
    if (filter.total) box.title = `This item: ${filter.value}`;
    node.append(button, box);
    return node;
  }

  /** Whether that button selects a filter. Undefined if it leaves it as it is. */
  function selects(to: Values, filter: Filter) {
    if (to === "tier") return undefined; // only sets the minimums
    if (modifiers.includes(filter)) return true;
    if (filter === unidentified) return false;
    if (to === "exact") return undefined;
    if (filter === base) return true;
    return numbers.includes(filter) ? false : undefined;
  }

  /** Whether everything is as that button leaves it. */
  const isChosen = (to: Values) =>
    values === to && filters.every((filter) => (selects(to, filter) ?? filter.on) === filter.on);

  function chooseValues(to: Values) {
    const back = to !== "tier" && isChosen(to) ? earlier : null;
    if (back) {
      for (const [i, filter] of filters.entries()) filter.on = back.on[i];
      search.need = back.need;
      earlier = start;
    } else if (to !== "tier") {
      earlier = chosen();
      for (const filter of filters) filter.on = selects(to, filter) ?? filter.on;
      search.need = counted();
    }
    values = back?.values ?? to;
    changeQuality(); // which sets every minimum
    drawFilters();
    list.querySelector<HTMLElement>(`[data-values="${to}"]`)?.focus({ preventScroll: true });
    showChanged();
    place.resized();
  }

  /** How close to the item's own rolls to search, for every modifier at once. */
  function valuesRow() {
    const row = el("div", "options");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Values");
    const shown = hasTiers ? (["exact", "tier", "any"] as const) : (["exact"] as const);
    for (const to of shown) {
      const button = el("button", "", VALUES[to]) as HTMLButtonElement;
      button.type = "button";
      button.dataset.values = to;
      button.addEventListener("click", () => chooseValues(to));
      row.append(button);
    }
    return row;
  }

  /** Which listings to look at, for this search only. A click changes to the next. */
  function listingsButton() {
    const button = el("button", "on") as HTMLButtonElement;
    button.type = "button";
    const at = () => LISTINGS.findIndex(([id]) => id === search.listings);
    const show = () => {
      button.textContent = LISTINGS[at()][1];
      button.setAttribute("aria-label", `Listings: ${button.textContent}`);
    };
    show();
    button.addEventListener("click", () => {
      search.listings = LISTINGS[(at() + 1) % LISTINGS.length][0];
      show();
      showChanged();
      place.resized();
    });
    return button;
  }

  /** Such as the item's base, "Rare" or "Corrupted", which has to be the same while it is pressed. */
  function sameButton(filter: Filter) {
    const button = el("button", "", filter.text.replace(CHOICE, "")) as HTMLButtonElement;
    button.type = "button";
    button.setAttribute("aria-label", filter.text);
    button.ariaPressed = String(filter.on);
    button.addEventListener("click", () => {
      if (filter === unidentified) return switchTo(filter, !filter.on);
      filter.on = !filter.on;
      button.ariaPressed = String(filter.on);
      showChanged();
    });
    return button;
  }

  function drawFilters() {
    // What an unidentified one could have only matters when looking for identified ones.
    const shown = search.possible.length && unidentified?.on ? [] : modifiers;
    const last = unique ? (shown.length ? "Range" : "") : "Tier";
    // In the same order as the item's own card.
    list.replaceChildren(sectionHeading("Search For", "Min", "Max", last));
    for (const name of ROWS) {
      const these = filters.filter((filter) => filter.row === name);
      if (!these.length) continue;
      // Totals come first in the list, but after what the item is.
      these.sort((a, b) => Number(a.total) - Number(b.total));
      const options = el("div", "options");
      options.append(...these.map((filter) => (filter.value === null ? sameButton(filter) : valueButton(filter))));
      list.append(el("div", "kind first", name), options);
    }
    for (const [i, filter] of shown.entries()) {
      const last = shown[i - 1];
      if (!filter.sum) list.append(kindCell(filter.kind, last?.kind));
      else list.append(last?.sum ? el("div", "kind") : el("div", "kind first", "Total"));
      list.append(...row(filter));
    }
    if (shown.some(({ minimums }) => minimums.exact !== undefined)) {
      list.append(el("div", "kind first", "Values"), valuesRow());
    }
    if (!unique && counted() > 1) {
      const needed = stepper(
        "modifiers needed",
        () => `${search.need} of ${counted()}`,
        (direction) => {
          search.need = Math.max(1, Math.min(search.need + direction, counted()));
          showChanged();
        },
      );
      list.append(el("div", "kind first", "Needed"), el("div", "muted", "Modifiers an item must have"), needed);
    }
    const from = el("div", "options");
    from.append(listingsButton());
    list.append(el("div", "kind first", "Listings"), from);
  }

  const request = () => ({
    text: report.text,
    choice: {
      filters: filters.map(({ on, min, max, fractured }) => [on, min, max, fractured === true]),
      need: search.need,
      listings: search.listings,
      possible: search.possible,
      same_modifiers: values === "any",
    },
  });
  /** The search the results are for. */
  let searched = "";
  /** Shows which values are chosen, and makes Search stand out while the results are for something else. */
  function showChanged() {
    for (const button of list.querySelectorAll<HTMLElement>("[data-values]")) {
      button.ariaPressed = String(isChosen(button.dataset.values as Values));
    }
    searchButton.classList.toggle("primary", JSON.stringify(request()) !== searched);
  }
  function show(...nodes: HTMLElement[]) {
    answer.replaceChildren(...nodes);
    results.replaceChildren();
    place.resized();
  }
  const say = (text: string, kind = "") =>
    show(bigLine("Trade Site Price"), el("div", kind, text), el("div", "muted", league));
  async function run() {
    if (searchButton.disabled) return;
    searchButton.disabled = true;
    place.details([]);
    say("Searching…");
    try {
      const choice = request();
      searched = JSON.stringify(choice);
      showChanged();
      const waiting = new Channel(() => say("Waiting for the trade site…"));
      const prices = await invoke<Prices>("check_price", { ...choice, waiting });
      show(...estimateRows(prices, league));
      results.replaceChildren(...listingRows(prices, place));
      place.resized();
      onFound(prices);
    } catch (error) {
      say(String(error), "bad");
    }
    searchButton.disabled = false;
  }
  searchButton.addEventListener("click", () => void run());
  browserButton.addEventListener("click", async () => {
    // Shows that it was clicked while the browser opens, and stops a second click from opening it twice.
    browserButton.disabled = true;
    try {
      await invoke("open_trade_site", request());
      await new Promise((resolve) => setTimeout(resolve, OPENING));
    } catch (error) {
      say(String(error), "bad");
    }
    browserButton.disabled = false;
  });

  drawFilters();
  panel.append(answer, list, actions, results);
  say(report.market ? "Select Search for current listings." : "Select Search to check the price.");
  showChanged();
  return panel;
}
