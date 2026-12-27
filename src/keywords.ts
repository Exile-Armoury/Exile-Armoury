// The game's keywords: their colours in modifiers, and what each means when the pointer rests on it.

import { el } from "./dom";
import glossary from "./keywords.json";

const ids: Record<string, string> = glossary.ids;
const meanings = glossary.meanings as unknown as Record<string, [term: string, meaning: string]>;

/** What shares a colour: the first that fits. The colours are in style.css. Each attribute's also goes to what it
 * gives, and to the kind of armour that needs it. */
const families: [string, RegExp][] = [
  ["critical", /^Critical/],
  ["speed", /[Ss]peed$|^Onslaught$/],
  ["ward", /Block|Runic Ward|^Guard$|^Fortified$/],
  ["poison", /^Poison/],
  ["spirit", /^Spirit$/],
  ["elemental", /^Elemental ([Dd]amage|Resist|Ailment|Infusion|Weakness|Ground)|^Exposure$/],
  ["fire", /^Fire\b|^Ignit|^Flammab/],
  ["cold", /^Cold\b|^Chill|^Fr(eeze|ozen)/],
  ["lightning", /^Lightning\b|^Shock|^Electrocut/],
  ["chaos", /^Chaos($| [Dd]amage| Resistance)|^Unholy Might$|^Decay$/],
  ["physical", /^Physical|^Bleeding|^Blood Loss|^Corrupted Blood|^Impale/],
  ["strength", /^Strength$|Armour$|^(Low |Full )?[Ll]ife( Leech| Loss)?$|^Stun Threshold$/],
  ["dexterity", /^Dexterity$|^Accuracy|^Evasion|^Deflect/],
  ["intelligence", /^Intelligence$|Energy Shield|^(Low |Full )?[Mm]ana( Leech)?$/],
];
const familyOf = (word: string) => families.find(([, test]) => test.test(word))?.[0] ?? "keyword";

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const phrases = [
  "(?:(?:Attack|Cast|Movement|Skill|Projectile|Reload|Warcry|Weapon Swap)(?:, | and | or | ))+[Ss]peed",
  "Critical (?:Hit|Strike|Spell|Damage)(?:s| Chance| chance| Damage)?(?: Bonus)?",
  "Critical Chance",
  // "Cold and Lightning Resistances" only colours the elements.
  "(?:Fire|Cold|Lightning|Chaos|Elemental) (?:[Dd]amage|Resistance(?!s))",
  "Elemental Resistances",
  "Physical (?:Attack |Thorns )?[Dd]amage",
  "Block [Cc]hance|[Cc]hance to Block",
  "(?:Attack|Melee|Projectile|Minion|Totem|Parry|Hazard|Trap|Grenade|Thorns|Unarmed) [Dd]amage",
  "Evasion Rating|Accuracy Rating|Deflection Rating|Stun Threshold|Body Armour|Armour Items",
  ...glossary.terms.filter((term) => !/^(Fire|Cold|Lightning|Chaos|Spirit)$/.test(term)).map(escaped),
  // Not a Chaos Orb, and not "Projectiles Fire an additional".
  "(?:Fire|Cold|Lightning|Chaos)(?! Orb| an? | \\d| #)",
  "Spirit(?! [Oo]f)",
  "Ignite[ds]?|Chill(?:ed|s)?|Freeze|Frozen|Shock(?:ed|s)?|Electrocut(?:e|ed|ion)|Poison(?:ed|s)?",
  "(?:Low |Full )?(?:Life|Mana)|life|mana",
  "Armour|Evasion|Energy Shield|Strength|Dexterity|Intelligence|Block|Runic Ward",
];
const keyword = new RegExp(`\\b(?:${phrases.join("|")})\\b`, "g");
/** Lines that name a passive or a skill, which only sounds like it is about something. */
const naming = /^(?:Bonded: )?(?:Allocates|Grants Skill)\b/;
const itemKinds = ["Body Armour", "Armour Items"];

const known = new Map<string, string | undefined>();
/** Which keyword explains some words: their own, or the longest one inside them. */
function idOf(words: string) {
  const text = words.toLowerCase();
  if (!known.has(text)) {
    let best = "";
    // "Movement Speed" would only find Movement.
    if (!ids[text] && !/(^|\s)(life|mana|speed)$/.test(text)) {
      for (const name in ids) {
        if (name.length <= Math.max(3, best.length)) continue;
        if (new RegExp(`\\b${escaped(name)}\\b`).test(text)) best = name;
      }
    }
    known.set(text, ids[text] ?? ids[best]);
  }
  return known.get(text);
}

interface Piece {
  text: string;
  /** Its colour, if it is a keyword. */
  family?: string;
  id?: string;
}

function split(text: string): Piece[] {
  if (naming.test(text)) return [{ text }];
  // In "Level of all Lightning Arrow Skills", the skill's name isn't about its element.
  const skill = / of all (.+?) Skills/.exec(text);
  const start = skill ? skill.index + " of all ".length : 0;
  const isInName = (at: number, word: string) => {
    if (!skill || at < start || at + word.length > start + skill[1].length) return false;
    const rest = skill[1].replace(word, "").trim();
    return !!rest && !/^(Spell|Attack|Melee|Projectile)$/.test(rest);
  };
  const pieces: Piece[] = [];
  let end = 0;
  for (const { 0: word, index } of text.matchAll(keyword)) {
    if (itemKinds.includes(word) || isInName(index, word)) continue;
    if (index > end) pieces.push({ text: text.slice(end, index) });
    pieces.push({ text: word, family: familyOf(word), id: idOf(word) });
    end = index + word.length;
  }
  if (end < text.length) pieces.push({ text: text.slice(end) });
  return pieces;
}

const source =
  /^(?:Attack|Spell|Melee|Projectile|Minion|Thorns|Totem|Hazard|Parry|Trap|Grenade|Monster|Banner|Companion)$/;
/** "Attack Cold Damage" is one stat, so its words share a colour. Each keeps its own meaning. */
function coloured(text: string) {
  const pieces = split(text);
  for (let i = pieces.length - 3; i >= 0; i--) {
    const [first, space, next] = pieces.slice(i, i + 3);
    if (first.family !== "keyword" || !source.test(first.text) || space.text !== " ") continue;
    if (next.family && next.family !== "keyword") first.family = next.family;
  }
  return pieces;
}

/** Marks something as a keyword, so that pointing to it explains it. `sidePanel` lets the keyboard reach it. */
export function explain(node: HTMLElement, id: string) {
  if (meanings[id]) node.dataset.keyword = id;
  return node;
}

/** Text with its keywords in their colours. */
export function keyWordText(text: string, className = "") {
  const line = el("div", className);
  for (const { text: words, family, id } of coloured(text)) {
    if (!family) line.append(words);
    else line.append(id ? explain(el("span", `${family} word`, words), id) : el("span", `${family} word`, words));
  }
  return line;
}

/** How long the pointer has to rest on a keyword. */
const REST = 250;

/** The game's own explanation of a keyword. */
function explanation(id: string, family: string) {
  const [term, meaning] = meanings[id];
  const tip = el("div", "tip");
  tip.setAttribute("role", "tooltip");
  tip.id = "tip";
  tip.append(el("div", `${family} title`, term));
  // [Id|text] and [Id] link to other keywords.
  const plain = meaning.replace(
    /\[(\w+)(?:\|([^\]]+))?\]/g,
    (_, id: string, text?: string) => text ?? id.replace(/([a-z])([A-Z])/g, "$1 $2"),
  );
  tip.append(...plain.split(/\n+/).map((line) => keyWordText(line.trim())));
  return tip;
}

/** Explains the keyword the pointer rests on, or the keyboard is at. `makeRoom` is for a window that can be too low for it. */
export function explainKeywords(makeRoom?: (height: number) => void) {
  let waiting = 0;
  let tip: HTMLElement | undefined;
  let explained: HTMLElement | undefined;
  const hide = () => {
    clearTimeout(waiting);
    tip?.remove();
    explained?.removeAttribute("aria-describedby");
    tip = explained = undefined;
  };
  const show = (word: HTMLElement) => {
    if (!word.isConnected) return;
    const family = [...word.classList].find((name) => name !== "word" && name !== "badge") ?? "";
    tip = explanation(word.dataset.keyword!, family);
    document.body.append(tip);
    explained = word;
    word.setAttribute("aria-describedby", tip.id); // screen readers read it too
    const { offsetWidth: width, offsetHeight: height } = tip;
    if (height + 8 > innerHeight) makeRoom?.(height + 8);
    const { left, top, bottom } = word.getBoundingClientRect();
    const below = bottom + 6 + height <= innerHeight - 4 || top < innerHeight - bottom;
    const place = below ? bottom + 6 : top - height - 6;
    tip.style.left = `${Math.max(4, Math.min(left, innerWidth - width - 4))}px`;
    tip.style.top = `${Math.max(4, Math.min(place, Math.max(innerHeight, height + 8) - height - 4))}px`;
  };
  const wait = (word: HTMLElement | null) => {
    hide();
    if (word) waiting = setTimeout(show, REST, word);
  };
  const atKeyboard = () => document.querySelector<HTMLElement>("[data-keyword]:focus-visible");
  document.addEventListener("mouseover", ({ target }) =>
    wait((target as Element).closest<HTMLElement>("[data-keyword]")),
  );
  document.addEventListener("focusin", () => {
    hide();
    const word = atKeyboard();
    if (word) show(word);
  });
  document.addEventListener("keydown", ({ key }) => {
    if (key === "Escape") hide();
  });
  // Moving to a keyword can scroll to it, so its explanation comes back in the right place.
  addEventListener("scroll", () => wait(atKeyboard()), { capture: true, passive: true });
  for (const type of ["mousedown", "blur"]) addEventListener(type, hide, { capture: true, passive: true });
  document.documentElement.addEventListener("mouseleave", hide);
}
