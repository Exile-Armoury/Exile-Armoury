// Pictures of items and currency. src-tauri/src/pictures.rs gets them.

import { invoke } from "@tauri-apps/api/core";
import { el } from "./dom";
import { type ItemName, splitName } from "./item";

/** How many are loaded at once. A full History needs up to a hundred. */
const AT_ONCE = 6;
const waiting: (() => void)[] = [];
let loading = 0;

async function load(name: string, base: string | null) {
  if (loading >= AT_ONCE) await new Promise<void>((turn) => waiting.push(turn));
  loading++;
  try {
    const data = await invoke<ArrayBuffer>("item_picture", { name, base });
    return data.byteLength ? URL.createObjectURL(new Blob([data])) : null;
  } finally {
    loading--;
    waiting.shift()?.();
  }
}

const loaded = new Map<string, Promise<string | null>>();
/** The address of a picture, or null if there is none. */
async function addressOf(name: string, base: string | null) {
  const key = `${name}, ${base ?? ""}`;
  if (!loaded.has(key)) loaded.set(key, load(name, base));
  const address = await loaded.get(key)!.catch(() => null);
  if (!address) loaded.delete(key); // it may be there next time
  return address;
}

/** The first of these pictures there is, in a box of its own size, so nothing moves when it loads. */
function pictureBox(choices: [name: string, base: string | null][], onMissing: (box: HTMLElement) => void) {
  const box = el("span", "picture");
  void (async () => {
    for (const [name, base] of choices) {
      const address = await addressOf(name, base);
      if (!address) continue;
      const image = new Image();
      image.src = address;
      image.alt = "";
      box.append(image);
      return;
    }
    onMissing(box);
  })();
  return box;
}

/** The picture of a unique, or of currency if there is no `base`. Its box goes if there is none. */
export const pictureOf = (name: string, base: string | null, onMissing = () => {}) =>
  pictureBox([[name, base]], (box) => {
    box.remove();
    onMissing();
  });

/** The picture of any item. A unique without its own has the one of its type. With `keepBox`, there is a gap if
 * there is none, so that items under each other line up. */
export function itemPicture({ name, rarity }: ItemName, keepBox = false) {
  const [title, type] = splitName(name);
  const choices: [string, string | null][] = [[type ?? title, null]];
  if (rarity === "unique" && type) choices.unshift([title, type]);
  return pictureBox(choices, (box) => keepBox || box.remove());
}
