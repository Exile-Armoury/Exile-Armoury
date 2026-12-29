// What the parts of the main window share.

import { el } from "./dom";

export const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const message = $("#message");
export const isMac = navigator.userAgent.includes("Macintosh");

export function say(text: string, isError = false, place = message) {
  place.textContent = text;
  place.className = isError ? "error" : "";
  place.hidden = !text;
}

/** Runs an action and shows any error instead of failing silently. */
export async function attempt(action: () => Promise<void>, place = message) {
  try {
    await action();
  } catch (error) {
    say(String(error), true, place);
  }
}

export function textButton(label: string, action: () => void) {
  const button = el("button", "", label) as HTMLButtonElement;
  button.type = "button";
  button.addEventListener("click", action);
  return button;
}

/** Shows which card of a list is open. It is also the one that Tab stops at. */
export function markCard(card: HTMLElement, isOpen: boolean) {
  card.ariaCurrent = String(isOpen);
  card.tabIndex = isOpen ? 0 : -1;
}

/** Opens a card's item. In a narrow window it hides the card, so the keyboard goes along. */
export function openCard(section: HTMLElement, card: HTMLElement) {
  section.classList.add("open");
  if (!card.checkVisibility()) section.querySelector<HTMLElement>(".back")?.focus();
}

/** The nearest card in the row over or under this one. */
function inNextRow(cards: HTMLElement[], from: HTMLElement, isDown: boolean) {
  const { top, left } = from.getBoundingClientRect();
  let best: { card: HTMLElement; down: number; across: number } | undefined;
  for (const card of cards) {
    const box = card.getBoundingClientRect();
    const down = isDown ? box.top - top : top - box.top;
    const across = Math.abs(box.left - left);
    if (down < 1) continue;
    if (!best || down < best.down - 1 || (down < best.down + 1 && across < best.across)) best = { card, down, across };
  }
  return best?.card;
}

/** Moves between a list's cards with the arrow keys, Home and End. Tab goes past them all. */
export function arrowKeys(list: HTMLElement) {
  const all = () => [...list.querySelectorAll<HTMLElement>(".small")];
  list.addEventListener("keydown", (event) => {
    const cards = all();
    const at = cards.indexOf(document.activeElement as HTMLElement);
    if (at < 0 || event.altKey || event.ctrlKey || event.shiftKey || event.metaKey) return;
    const next = {
      ArrowLeft: () => cards[at - 1],
      ArrowRight: () => cards[at + 1],
      ArrowUp: () => inNextRow(cards, cards[at], false),
      ArrowDown: () => inNextRow(cards, cards[at], true),
      Home: () => cards[0],
      End: () => cards[cards.length - 1],
    }[event.key];
    if (!next) return;
    event.preventDefault(); // it would scroll
    next()?.focus();
  });
  // Shift+Tab from the open item goes back to its card, not to the last one looked at.
  list.addEventListener("focusin", ({ target }) => {
    if (all().includes(target as HTMLElement)) for (const card of all()) card.tabIndex = card === target ? 0 : -1;
  });
  list.addEventListener("focusout", ({ relatedTarget }) => {
    if (list.contains(relatedTarget as Node | null)) return;
    for (const card of all()) card.tabIndex = card.ariaCurrent === "true" ? 0 : -1;
  });
}

/** Shows one item next to the others, or instead of them in a narrow window. */
export function sidePanel(section: HTMLElement) {
  const side = section.querySelector<HTMLElement>(".side")!;
  const back = textButton("Back", () => {
    section.classList.remove("open");
    section.querySelector<HTMLElement>(".small[aria-current=true]")?.focus();
  });
  back.className = "back";
  return (card: HTMLElement | null) => {
    // Buttons and labels are already a stop for the keyboard.
    for (const word of card?.querySelectorAll<HTMLElement>("[data-keyword]") ?? []) {
      if (!word.closest("button, label")) word.tabIndex = 0;
    }
    if (card) side.replaceChildren(back, card);
    else side.replaceChildren();
    side.scrollTop = 0;
  };
}
