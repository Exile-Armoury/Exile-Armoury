import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { el } from "./dom";
import { itemHead } from "./item";
import { explainKeywords } from "./keywords";
import { hasButtons, hasPrice, pricePanel } from "./prices";
import { overlayCard, type Report } from "./report";

const root = document.getElementById("report")!;
const self = getCurrentWebviewWindow();
let settings = { textSize: "medium", league: "", compare: true, priceCheck: true };

async function loadSettings() {
  ({ settings } = await invoke<{ settings: typeof settings }>("get_status"));
  document.documentElement.dataset.textSize = settings.textSize;
}

/** What to say when there are no prices, and how to close the overlay. */
function notes(report: Report) {
  const texts = ["Press Esc or click elsewhere to close."];
  if (settings.priceCheck && !hasPrice(report)) texts.unshift("Price check unavailable for this item.");
  else if (settings.priceCheck && !settings.league) {
    texts.unshift("Select a league in Settings to view prices.");
  }
  return texts.map((text) => el("div", "muted closing", text));
}

/** The size of the overlay's window, once it has its place. */
let resize = () => {};
explainKeywords((height) => {
  root.style.minHeight = `${height}px`;
  resize();
});

// The window is hidden until place_popup gives it this size and a position.
void self.listen<Report>("report", async ({ payload }) => {
  let id: number | undefined;
  const size = () => {
    const { width, height } = root.getBoundingClientRect();
    return { width, height };
  };
  resize = () => {
    if (id !== undefined) void invoke("resize_popup", { id, ...size() });
  };
  const { league, compare } = settings;
  const priced = settings.priceCheck && hasPrice(payload) && !!league;
  root.replaceChildren();
  let card: HTMLElement | undefined;
  if (compare || !priced) {
    card = overlayCard(payload, compare, !priced);
    card.append(...notes(payload));
    root.append(card);
  }
  root.style.minHeight = "";
  // Nothing in a price from poe.ninja can be clicked.
  const buttons = priced && hasButtons(payload);
  if (priced) {
    // A listing's details cover the item's card, or go beside the prices. The window is made tall enough for the
    // longest one first, so nothing moves while the player points at them.
    const all = el("div", card ? "all-details" : "all-details beside");
    const panel = pricePanel(payload, league, {
      showsItem: !!card,
      resized: () => resize(),
      allowTyping: (allowed) => void invoke("allow_typing", { allowed }),
      startTyping: () => invoke("start_typing"),
      stopTyping: () => void invoke("stop_typing"),
      details: (cards) => {
        all.replaceChildren(...cards);
        card?.classList.remove("covered");
        root.style.minHeight = cards.length ? `${all.offsetHeight}px` : "";
        return (shown) => {
          for (const each of cards) each.classList.toggle("shown", each === shown);
          card?.classList.toggle("covered", !!shown);
        };
      },
    });
    panel.classList.add("card", payload.rarity);
    panel.style.maxHeight = `${screen.availHeight}px`; // scrolls if there is even more
    if (!card) {
      // The prices list what else there is to know about the item.
      panel.prepend(itemHead(payload));
      panel.append(...notes(payload));
    }
    root.append(panel);
    if (buttons) root.append(all);
  }
  // The game gets every click, unless there is something to click or explain.
  const clickable = buttons || !!root.querySelector("[data-keyword]");
  root.classList.remove("flipped");
  // The window shows before the page knows which side it is on. Until then, prices could be on the wrong one.
  root.style.visibility = "hidden";
  // Whether it is to the left of the pointer. Prices then go on the near side.
  const before = size();
  const [placed, flipped] = await invoke<[number, boolean]>("place_popup", { ...before, clickable });
  id = placed;
  root.classList.toggle("flipped", flipped);
  root.style.visibility = "";
  // Prices can arrive before the overlay has its place.
  const now = size();
  if (now.width !== before.width || now.height !== before.height) void invoke("resize_popup", { id, ...now });
});
// The empty part under a shorter card counts as somewhere else.
document.addEventListener("pointerdown", ({ target }) => {
  if (!(target as Element).closest(".card")) void invoke("close_popup");
});
void self.listen("settings-changed", loadSettings);
void loadSettings();
