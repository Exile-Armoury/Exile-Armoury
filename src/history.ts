// The History tab: the items copied last, and the one that is open.

import { invoke } from "@tauri-apps/api/core";
import { el } from "./dom";
import { itemTitle, mainProperties, propertyText, slotLabel, titleCase } from "./item";
import { keyWordText } from "./keywords";
import { $, arrowKeys, attempt, markCard, openCard, say, sidePanel, textButton } from "./page";
import { itemPicture } from "./pictures";
import { type Checked, checkedList, hasPrice, lastPrice, pricePanel } from "./prices";
import { mainReason, type Report, reportDetails, reportHead, verdictLine } from "./report";
import { age } from "./time";

/** Mirrors the Rust type in src-tauri/src/history.rs. */
export interface Logged {
  id: number;
  report: Report;
  prices: Checked[];
}
interface Entry extends Logged {
  card: HTMLButtonElement;
  /** Its price check, which stays as it was when another item is looked at. */
  priceCheck?: HTMLElement;
  showsPrice: boolean;
}
interface Options {
  compare: boolean;
  priceCheck: boolean;
  league: string;
}

/** The same as in src-tauri/src/history.rs. */
const SIZE = 100;
const section = $("#history");
const cards = $("#cards");
const showPanel = sidePanel(section);
arrowKeys(section.querySelector<HTMLElement>(".list")!);
/** Newest first. */
let entries: Entry[] = [];
let shown: Entry | undefined;
let options: Options = { compare: true, priceCheck: true, league: "" };
let askForLeague = () => {};

/** Its armour or DPS, or else what its type gives. */
function summary(report: Report) {
  const line = el("div", "sum");
  const properties = mainProperties(report);
  const implicit = report.mods.find(({ kind }) => kind === "implicit");
  if (properties.length) line.append(...properties.map(propertyText));
  else if (implicit) line.append(keyWordText(implicit.text));
  return line.childNodes.length ? [line] : [];
}

function smallCard({ report, prices }: Logged) {
  const { verdict, rarity, slots } = report;
  const card = el("button", `small ${options.compare ? verdict : ""} ${rarity}`) as HTMLButtonElement;
  card.type = "button";
  const text = el("div", "text");
  const first = el("div", "line");
  if (options.compare) first.append(verdictLine(report));
  const price = lastPrice(prices);
  if (price) {
    price.classList.add("price");
    first.append(price);
  }
  const reason = options.compare || !slots.length ? mainReason(report) : null;
  text.append(first, itemTitle(report), ...summary(report));
  if (reason) {
    reason.classList.add("reason");
    text.append(reason);
  }
  card.append(itemPicture(report, true), text);
  return card;
}

function draw(entry: Entry) {
  const card = smallCard(entry);
  card.addEventListener("click", () => {
    show(entry);
    openCard(section, card);
  });
  markCard(card, entry === shown);
  const hadFocus = !!entry.card && entry.card === document.activeElement;
  entry.card?.replaceWith(card);
  entry.card = card;
  if (hadFocus) card.focus();
  return card;
}

const canPrice = ({ report }: Entry) => options.priceCheck && hasPrice(report);

/** The buttons that change what the panel shows. */
function switches(entry: Entry) {
  const row = el("div", "switches");
  for (const [label, isPrice] of [
    ["Details", false],
    ["Price Check", true],
  ] as const) {
    const button = textButton(label, () => {
      if (isPrice && !options.league) return askForLeague();
      entry.showsPrice = isPrice;
      show(entry);
    });
    button.ariaPressed = String(entry.showsPrice === isPrice);
    row.append(button);
  }
  return row;
}

function setButtons({ slots, name, text }: Report) {
  if (!slots.length) return [];
  const actions = el("div", "actions");
  for (const slot of slots) {
    const set = async () => {
      await invoke("equip", { slot, text });
      say(`${name} is now your ${slotLabel(slot)}.`);
    };
    actions.append(textButton(`Set as ${titleCase(slotLabel(slot))}`, () => attempt(set)));
  }
  return [actions];
}

function show(entry: Entry | undefined) {
  if (shown) markCard(shown.card, false);
  shown = entry;
  if (!entry) return showPanel(null);
  markCard(entry.card, true);
  const { report, prices } = entry;
  const card = el("article", `card ${options.compare ? `report ${report.verdict}` : `item ${report.rarity}`}`);
  card.append(reportHead(report, options.compare));
  const priced = canPrice(entry) && entry.showsPrice && !!options.league;
  if (canPrice(entry)) card.append(switches(entry));
  if (priced) {
    entry.priceCheck ??= pricePanel(report, options.league);
    card.append(entry.priceCheck);
  } else {
    card.append(...reportDetails(report, options.compare), checkedList(prices), ...setButtons(report));
  }
  showPanel(card);
}

function showEmpty() {
  const empty = !entries.length;
  $("#no-history").hidden = !empty;
  for (const part of ["#clear-history", "#history .view", "#history .split"]) $(part).hidden = empty;
  if (empty) section.classList.remove("open");
}

/** Adds an item that was just copied and opens it, with its price check if that shows nowhere else. */
export function addReport(logged: Logged, isShownHere: boolean, showsPrice: boolean) {
  const entry = { ...logged, showsPrice } as Entry;
  entries.unshift(entry);
  cards.prepend(draw(entry));
  for (const { card } of entries.splice(SIZE)) card.remove();
  cards.scrollTop = 0;
  if (isShownHere) section.classList.add("open");
  show(entry);
  showEmpty();
}

/** The items from before the app was started. */
export async function loadHistory() {
  const logged = await invoke<Logged[]>("get_history");
  // One copied while they loaded is there already.
  const older = logged.reverse().filter(({ id }) => !entries.some((entry) => entry.id === id));
  for (const each of older) {
    const entry = { ...each, showsPrice: false } as Entry;
    entries.push(entry);
    cards.append(draw(entry));
  }
  if (!shown) show(entries[0]);
  showEmpty();
}

export function setPrices(id: number, prices: Checked[]) {
  const entry = entries.find((entry) => entry.id === id);
  if (!entry) return;
  entry.prices = prices;
  draw(entry);
  if (entry === shown) $("#history .side .checked")?.replaceWith(checkedList(prices));
}

/** The player said which unique an unidentified one is. */
export function setPicked({ id, report, prices }: Logged) {
  const entry = entries.find((entry) => entry.id === id);
  if (!entry) return;
  Object.assign(entry, { report, prices });
  draw(entry);
  if (entry === shown) show(entry);
}

/** Draws everything again if a setting changes how it looks. */
export function setOptions({ compare, priceCheck, league }: Options) {
  const before = JSON.stringify(options);
  options = { compare, priceCheck, league };
  if (JSON.stringify(options) === before) return;
  for (const entry of entries) {
    entry.priceCheck = undefined; // it was for another league
    draw(entry);
  }
  show(shown);
}

export function setView(view: string) {
  section.classList.toggle("tiles", view === "tiles");
  for (const button of section.querySelectorAll<HTMLElement>(".view button")) {
    button.ariaPressed = String(button.dataset.view === view);
  }
}

/** What the buttons do outside of History. */
export function startHistory(chooseView: (view: string) => void, chooseLeague: () => void) {
  askForLeague = chooseLeague;
  for (const button of section.querySelectorAll<HTMLElement>(".view button")) {
    button.addEventListener("click", () => chooseView(button.dataset.view!));
  }
  $("#clear-history").addEventListener("click", () =>
    attempt(async () => {
      await invoke("clear_history");
      entries = [];
      cards.replaceChildren();
      show(undefined);
      showEmpty();
    }),
  );
  setInterval(() => {
    for (const time of section.querySelectorAll("time")) time.textContent = age(time.dateTime).toLowerCase();
  }, 60_000);
}
