// What the parts of the main window share.

import { el } from "./dom";

export const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const message = $("#message");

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

/** Shows one item next to the others, or instead of them in a narrow window. */
export function sidePanel(section: HTMLElement) {
  const side = section.querySelector<HTMLElement>(".side")!;
  const back = textButton("Back", () => {
    section.classList.remove("open");
    section.querySelector<HTMLElement>(".small[aria-current=true]")?.focus();
  });
  back.className = "back";
  return (card: HTMLElement | null) => {
    if (card) side.replaceChildren(back, card);
    else side.replaceChildren();
    side.scrollTop = 0;
  };
}
