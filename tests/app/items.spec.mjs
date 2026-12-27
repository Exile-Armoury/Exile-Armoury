import { copy, copyInSteps, expect, test } from "./app.mjs";
import { armedBuild, boots, fracturedBoots, pack, ring } from "./items.mjs";

/** What every view must show for the boots. */
const details = [
  "Sockets",
  "+148 to maximum Life",
  "Fractured",
  "140-159",
  "T1",
  "+39% to Cold Resistance",
  "Corrupted",
];

test("an item looks the same in the overlay, History and Gear", async ({ app: { main, overlay, tab } }) => {
  copy(boots);
  const views = [overlay.locator(".card"), main.locator("#history .side .card")];
  for (const view of views) for (const text of details) await expect(view).toContainText(text);

  await tab("history");
  await main.getByRole("button", { name: "Set as Boots" }).click();
  await expect(main.locator("#message")).toContainText("is now your boots");
  await tab("gear");
  await main.locator("#gear .small", { hasText: "Boots" }).click();
  const worn = main.locator("#gear .side .card");
  for (const text of details) await expect(worn).toContainText(text);
  // The same rows, in the same order.
  const rows = await worn.locator(".by-kind > *").allTextContents();
  for (const view of views) expect(await view.locator(".by-kind > *").allTextContents()).toEqual(rows);
});

test("only the fractured modifiers are marked as fractured", async ({ app: { main, overlay, tab } }) => {
  copy(fracturedBoots);
  await tab("history");
  for (const view of [overlay.locator(".card"), main.locator("#history .side .card")]) {
    const marked = view.locator(".by-kind > *", { has: view.page().locator(".badge.fractured") });
    await expect(marked).toHaveText(["+143 to Evasion Rating Fractured", "30% increased Movement Speed Fractured"]);
    // The line the game adds at the end isn't a modifier.
    await expect(view).not.toContainText("Fractured Item");
  }
});

test("one copy is only listed once", async ({ app: { main } }) => {
  copyInSteps(boots);
  await expect(main.locator("#cards .small").first()).toContainText("Carrion Span");
  await main.waitForTimeout(500);
  expect(await main.locator("#cards .small").count()).toBe(1);
});

test("an item is compared with what is worn", async ({ app: { main, overlay, tab } }) => {
  copy(ring);
  await tab("history");
  await main.getByRole("button", { name: "Set as Ring 1" }).click();
  copy(ring.replace("+92", "+60").replace("Test Loop", "Worse Loop"));
  await expect(overlay.locator(".verdict")).toHaveText("Skip");
  await expect(overlay.locator(".card")).toContainText("Compared With Ring 1 - Test Loop");
});

test("a risky item says why", async ({ app: { main, overlay, tab } }) => {
  copy(`${ring}\n+20% to Chaos Resistance`);
  await tab("history");
  await main.getByRole("button", { name: "Set as Ring 1" }).click();
  copy(ring.replace("+92", "+99"));
  await expect(overlay.locator(".report .verdict")).toHaveText("Risky");
  await expect(overlay.locator(".report .notes")).toContainText("Lowers Chaos Resistance");
  await expect(main.locator("#cards .reason").first()).toContainText("⚠ Lowers Chaos Resistance");
  // The row for it is enough.
  await expect(overlay.locator(".report")).not.toContainText("No Chaos Resistance on this item");
});

test("gear can be pasted in, removed and restored", async ({ app: { main, tab } }) => {
  await tab("gear");
  await main.locator("#gear .small", { hasText: "Ring 1" }).click();
  const card = main.locator("#gear .side .card");
  await card.getByRole("button", { name: "Add Item" }).click();
  await card.getByRole("textbox").fill("not an item");
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card.getByRole("alert")).toHaveText("Invalid item.");
  await card.getByRole("textbox").fill(ring);
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card).toContainText("Test Loop");
  await card.getByRole("button", { name: "Remove Item" }).click();
  await expect(card).toContainText("Empty");
  await card.getByRole("button", { name: "Undo Remove" }).click();
  await expect(card).toContainText("Test Loop");
});

test("each weapon set of a build has a button", async ({ app: { main, tab } }) => {
  await tab("settings");
  await main.locator("#code").fill(pack(armedBuild));
  await main.getByRole("button", { name: "Import", exact: true }).click();
  await expect(main.locator("#import-message")).toContainText("Build imported");
  await tab("gear");
  const tiles = main.locator("#gear .small", { hasText: "Weapon" });
  const card = main.locator("#gear .side .card");
  const sets = main.getByRole("button", { name: /^Set \d$/ });
  await expect(sets).toHaveText(["Set 1", "Set 3"]);
  // The second weapon slot is empty, so it isn't there.
  await expect(tiles).toHaveText(["Weapon 1Test Skewer, Greatsword (Two-Handed)"]);
  await expect(card).toContainText("Damage");
  await sets.last().click();
  await expect(tiles).toHaveText(["Weapon 1Test String, Warden Bow"]);
  await expect(card).toContainText("Test String");
  // These only come from the build, so there is nothing to add.
  await expect(card.getByRole("button")).toHaveText(["Remove Item"]);
  await card.getByRole("button", { name: "Remove Item" }).click();
  await expect(card).toContainText("Empty");
  await expect(card.getByRole("button")).toHaveText(["Use Build's Item"]);

  // A flask stays removed too.
  await main.locator("#gear .small", { hasText: "Flask 1" }).click();
  await card.getByRole("button", { name: "Remove Item" }).click();
  await expect(card).toContainText("Empty");
  await tab("history");
  await tab("gear");
  await expect(main.locator("#gear .small", { hasText: "Flask 1" })).toContainText("Empty");
});

test("a tile in Gear only shows what the item's type gives", async ({ app: { main, tab } }) => {
  copy(boots);
  await tab("history");
  await main.getByRole("button", { name: "Set as Boots" }).click();
  copy(ring);
  await main.getByRole("button", { name: "Set as Ring 1" }).click();
  await tab("gear");
  const stats = (slot) => main.locator("#gear .small", { hasText: slot }).locator(".stats > *");
  await expect(stats("Boots")).toHaveText(["Armour 180", "Evasion 163"]);
  await expect(stats("Ring 1")).toHaveText(["+25% to Cold Resistance"]);
});

test("pointing at a keyword explains it", async ({ app: { main, overlay, tab } }) => {
  copy(boots);
  const tip = (page) => page.getByRole("tooltip");
  await expect(overlay.locator(".report")).toContainText("Cold Resistance");
  const words = overlay.locator(".report [data-keyword]", { hasText: "Cold Resistance" });
  await words.first().dispatchEvent("mouseover");
  await expect(tip(overlay)).toContainText("Resistances reduce damage taken");
  // It all fits in the overlay's window.
  const fits = () => tip(overlay).evaluate((node) => node.getBoundingClientRect().bottom <= innerHeight);
  await expect.poll(fits).toBe(true);
  await overlay.locator(".report .title").dispatchEvent("mouseover");
  await expect(tip(overlay)).toHaveCount(0);

  await tab("history");
  await main.locator("#history .side .badge.fractured").hover();
  await expect(tip(main)).toContainText("Fracture");
});

test.describe("with comparisons off", () => {
  test.use({ settings: { compare: false } });

  test("the overlay shows the whole item", async ({ app: { overlay } }) => {
    copy(boots);
    const card = overlay.locator(".card");
    for (const text of details) await expect(card).toContainText(text);
    await expect(card).toHaveClass(/item rare/);
    await expect(card.locator(".verdict")).toHaveCount(0);
  });
});

test.describe("with everything off", () => {
  test.use({ settings: { compare: false, priceCheck: false } });

  test("copying only adds the item to History", async ({ app: { main, overlay } }) => {
    copy(boots);
    await expect(main.locator("#cards .small")).toContainText("Carrion Span");
    await main.waitForTimeout(500);
    await expect(overlay.locator(".card")).toHaveCount(0);
  });
});
