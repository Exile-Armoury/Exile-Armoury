// The Gear tab: what the character wears, and the slot that is open.

import { invoke } from "@tauri-apps/api/core";
import { asHeading, el } from "./dom";
import { defences, itemDetails, itemHead, itemTitle, propertyText, type ShownItem, slotLabel, titleCase } from "./item";
import { keyWordText } from "./keywords";
import { $, arrowKeys, attempt, markCard, openCard, say, sidePanel, textButton } from "./page";
import { itemPicture } from "./pictures";

/** Mirrors the Rust type in src-tauri/src/data.rs. */
interface GearSlot extends Omit<ShownItem, "name"> {
  slot: string;
  /** Null if nothing is worn there. */
  name: string | null;
  estimated: boolean;
  /** The build has an item for it, even if it isn't worn now. */
  inBuild: boolean;
  /** Flasks, charms and other weapon sets only come from a build. */
  canAdd: boolean;
}
type Worn = GearSlot & ShownItem;

const section = $("#gear");
const list = $("#gear .list");
const showPanel = sidePanel(section);
arrowKeys(section.querySelector<HTMLElement>(".list")!);
let slots: GearSlot[] = [];
/** The slot that is open. */
let shown = "";
let weaponSet = 1;
/** The text of items removed since the app started, to put them back. */
const removed = new Map<string, string>();
/** Another character's items must not be put back on this one. */
export const forgetRemoved = () => removed.clear();

const isWeapon = ({ slot }: GearSlot) => slot.startsWith("weapon");
/** "weapon-1-set-3" is in the third weapon set. The first has the usual names. */
const setOf = ({ slot }: GearSlot) => Number(slot.match(/-set-(\d)$/)?.[1] ?? 1);
/** Without its weapon set, which has a button of its own. */
const plainLabel = (slot: string) => slotLabel(slot.replace(/-set-\d$/, ""));
const slotTitle = (slot: string) => titleCase(plainLabel(slot));
const isWorn = (slot: GearSlot): slot is Worn => !!slot.name;
/** Empty weapon slots only show if something can be done with them. */
const isListed = (slot: GearSlot) =>
  !isWeapon(slot) || slot.slot === "weapon-1" || isWorn(slot) || slot.inBuild || removed.has(slot.slot);

/** Changes a slot, then shows what is in it now. */
const change = (action: () => Promise<string>) =>
  attempt(async () => {
    const done = await action();
    await loadGear();
    say(done);
  });

/** A box in the slot's panel to paste an item in. */
function pasteItem(card: HTMLElement, slot: string) {
  if (card.querySelector("form")) return;
  const form = el("form", "paste") as HTMLFormElement;
  const box = document.createElement("textarea");
  box.rows = 6;
  box.spellcheck = false;
  box.placeholder = "Paste an item";
  box.ariaLabel = `Item for ${slotTitle(slot)}`;
  const problem = el("div", "bad");
  problem.setAttribute("role", "alert");
  const save = el("button", "", "Save") as HTMLButtonElement;
  save.disabled = true;
  box.addEventListener("input", () => {
    save.disabled = !box.value.trim();
    problem.textContent = "";
  });
  const actions = el("div", "actions");
  actions.append(
    save,
    textButton("Cancel", () => form.remove()),
  );
  form.append(box, problem, actions);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await invoke("equip", { slot, text: box.value.trim() });
    } catch (error) {
      problem.textContent = String(error);
      return;
    }
    await change(async () => `Saved as your ${plainLabel(slot)}.`);
  });
  card.append(form);
  box.focus();
}

function emptyPanel({ slot, inBuild, canAdd }: GearSlot) {
  const card = el("article", "card");
  const actions = el("div", "actions");
  const old = removed.get(slot);
  if (canAdd) actions.append(textButton("Add Item", () => pasteItem(card, slot)));
  const restore = (label: string, command: string, args: object) => {
    const action = async () => {
      await invoke(command, { slot, ...args });
      return `${slotTitle(slot)} restored.`;
    };
    actions.append(textButton(label, () => change(action)));
  };
  if (old) restore("Undo Remove", "equip", { text: old });
  if (inBuild) restore("Use Build's Item", "use_build_item", {});
  card.append(asHeading(el("div", "big", slotTitle(slot)), 2), el("div", "muted", "Empty"), actions);
  return card;
}

function wornPanel(worn: Worn) {
  const { slot, properties, estimated, canAdd } = worn;
  const remove = async () => {
    const text = await invoke<string | null>("unequip", { slot });
    if (text) removed.set(slot, text);
    else removed.delete(slot);
    return `Removed your ${plainLabel(slot)}.`;
  };
  const named = properties.map(([property, value]): [string, string] => [
    property === "DPS" && estimated ? "DPS (Estimated)" : property,
    value,
  ]);
  const card = el("article", `card item ${worn.rarity}`);
  const actions = el("div", "actions");
  if (canAdd) actions.append(textButton("Change Item", () => pasteItem(card, slot)));
  actions.append(textButton("Remove Item", () => change(remove)));
  card.append(
    itemHead(worn, el("div", "big", slotTitle(slot))),
    ...itemDetails({ ...worn, properties: named }),
    actions,
  );
  return card;
}

function tile(slot: GearSlot) {
  const card = el("button", isWorn(slot) ? `small item ${slot.rarity}` : "small") as HTMLButtonElement;
  card.type = "button";
  card.dataset.slot = slot.slot;
  card.addEventListener("click", () => {
    show(slot.slot);
    openCard(section, card);
  });
  const label = el("div", "muted", slotTitle(slot.slot));
  if (!isWorn(slot)) {
    card.append(label, el("div", "muted", "Empty"));
    return card;
  }
  const text = el("div", "text");
  text.append(label, itemTitle(slot));
  // Only what its type gives. The panel has the rest.
  const stats = el("div", "stats");
  const implicits = slot.mods.filter(({ kind }) => kind === "implicit");
  stats.append(...defences(slot).map(propertyText), ...implicits.map(({ text }) => keyWordText(text, "implicit")));
  card.append(itemPicture(slot, true), text);
  if (stats.children.length) card.append(stats);
  return card;
}

function show(name: string) {
  const listed = slots.filter((slot) => isListed(slot) && (!isWeapon(slot) || setOf(slot) === weaponSet));
  const slot = listed.find(({ slot }) => slot === name) ?? listed[0];
  shown = slot?.slot ?? "";
  for (const card of list.querySelectorAll<HTMLElement>(".small")) {
    markCard(card, card.dataset.slot === shown);
  }
  showPanel(slot ? (isWorn(slot) ? wornPanel(slot) : emptyPanel(slot)) : null);
}

/** A row over the tiles with their heading, and the weapon sets if there is more than one. */
function heading(text: string, sets: number[] = []) {
  const row = el("div", "bar");
  row.append(el("h2", "", text));
  if (sets.length < 2) return row;
  for (const set of sets) {
    const button = textButton(`Set ${set}`, () => {
      weaponSet = set;
      // The panel goes from a weapon in one set to the first in the other.
      if (shown.startsWith("weapon")) shown = slots.find((slot) => isWeapon(slot) && setOf(slot) === set)!.slot;
      draw();
      list.querySelector<HTMLElement>(`[data-set="${set}"]`)?.focus();
    });
    button.dataset.set = String(set);
    button.ariaPressed = String(set === weaponSet);
    row.append(button);
  }
  return row;
}

function draw() {
  const listed = slots.filter(isListed);
  const weapons = listed.filter(isWeapon);
  const sets = [...new Set(weapons.map(setOf))].sort();
  if (!sets.includes(weaponSet)) weaponSet = 1;
  const small = listed.filter(({ slot }) => /^(flask|charm)/.test(slot));
  const others = listed.filter((slot) => !weapons.includes(slot) && !small.includes(slot));
  list.replaceChildren(
    heading("Weapons", sets),
    ...weapons.filter((slot) => setOf(slot) === weaponSet).map(tile),
    heading("Equipment"),
    ...others.map(tile),
    ...(small.length ? [heading("Flasks and Charms"), ...small.map(tile)] : []),
  );
  show(shown);
}

export async function loadGear() {
  slots = await invoke<GearSlot[]>("get_gear");
  draw();
}
