import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copy, expect, test } from "./app.mjs";
import { ring, unique } from "./items.mjs";

const league = "Test League";
const exalted = (amount) => ({ amount, currency: "exalted" });
/** Two items from before the app was started, the older one with a price. */
const before = [
  {
    id: 1,
    text: ring,
    prices: [
      {
        at: Date.now() - 3 * 3_600_000,
        prices: [[exalted(20), exalted(25)]],
        search: {
          league,
          total: 12,
          rough: true,
          listings: "inPerson",
          filters: [
            ["Rarity: Rare", null, null, false],
            ["Item Level", 75, null, false],
            ["+92 to maximum Life", 80, 99, true],
          ],
          need: [1, 2],
        },
      },
    ],
  },
  { id: 2, text: unique, prices: [] },
];

test.use({ settings: { league } });

test("price checks are added to the item's entry", async ({ app: { main, overlay, tab, folder } }) => {
  await tab("history");
  await expect(main.locator("#no-history")).toBeVisible();
  copy(ring);
  const search = overlay.getByRole("button", { name: "Search", exact: true });
  await search.click();
  const log = main.locator("#history .side .checked");
  await expect(log).toContainText("Trade Site, just now, 10 found in Test League");
  await expect(log).toContainText("Rare, ");
  await expect(log).toContainText("Instant Buyout");
  await expect(log.locator("strong")).toHaveText(["~22 Exalted Orbs"]);

  // Another search goes below. The same one again doesn't.
  await overlay.getByRole("button", { name: "Listings: " }).click();
  await search.click();
  await expect(log.locator("strong")).toHaveCount(2);
  await expect(log).toContainText("In Person");
  await search.click();
  await expect(overlay.locator(".estimate")).toBeVisible();
  await expect(log.locator("strong")).toHaveCount(2);

  // A unique keeps the price from poe.ninja, without a search.
  copy(unique);
  await expect(log).toContainText("2 Divine Orbs poe.ninja, just now");
  await expect(main.locator("#cards .price")).toHaveText(["2 Divine Orbs", "~22 Exalted Orbs"]);
  const saved = JSON.parse(readFileSync(join(folder, "history.json"), "utf8"));
  expect(saved.map(({ prices }) => prices.length)).toEqual([2, 1]);
});

test.describe("after a restart", () => {
  test.use({ files: { "history.json": JSON.stringify(before) } });

  test("the open item is next to the others, or instead of them in a narrow window", async ({ app: { main, tab } }) => {
    await tab("history");
    const cards = main.locator("#cards .small");
    const open = main.locator("#history .side .card");
    await expect(cards).toHaveCount(2);
    await expect(open).toContainText("Test Bow");
    await cards.nth(1).click();
    await expect(open).toContainText("Test Loop");
    await expect(cards.nth(1)).toHaveAttribute("aria-current", "true");
    await expect(cards.first()).toBeVisible();

    await main.setViewportSize({ width: 480, height: 700 });
    await expect(open).toBeVisible();
    await expect(cards.first()).toBeHidden();
    await main.getByRole("button", { name: "Back" }).click();
    await expect(open).toBeHidden();
    await expect(cards.nth(1)).toBeFocused();
  });

  test("List or Tiles is remembered", async ({ app: { main, tab, saved } }) => {
    await tab("history");
    const [list, tiles] = ["List", "Tiles"].map((name) => main.getByRole("button", { name, exact: true }));
    await expect(tiles).toHaveAttribute("aria-pressed", "true");
    const picture = main.locator("#cards .small > .picture").first();
    const width = async () => Math.round((await picture.boundingBox()).width);
    expect(await width()).toBe(120);
    await list.click();
    await expect(list).toHaveAttribute("aria-pressed", "true");
    expect(await width()).toBe(80);
    expect((await saved()).historyView).toBe("list");
  });

  test("a price check stays when another item is looked at", async ({ app: { main, tab } }) => {
    await tab("history");
    const cards = main.locator("#cards .small");
    await cards.nth(1).click();
    await main.getByRole("button", { name: "Price Check" }).click();
    await main.getByRole("button", { name: "Search", exact: true }).click();
    const price = main.locator("#history .estimate");
    await expect(price).toHaveText("~22 Exalted Orbs");
    await cards.first().click();
    await expect(price).toHaveCount(0);
    await cards.nth(1).click();
    await expect(price).toHaveText("~22 Exalted Orbs");
    await main.getByRole("button", { name: "Details" }).click();
    await expect(main.locator("#history .checked strong")).toHaveCount(2);
  });

  test("the items and prices are still there, until they are cleared", async ({ app: { main, tab, folder } }) => {
    await tab("history");
    const cards = main.locator("#cards .small");
    await expect(cards).toHaveCount(2);
    await expect(cards.first()).toContainText("Test Bow");
    // Versions up to 0.5.4 saved a range.
    await expect(cards.nth(1)).toContainText("~23 Exalted Orbs");
    await cards.nth(1).click();
    const log = main.locator("#history .side .checked");
    await expect(log).toContainText("~23 Exalted Orbs Rough Trade Site, 3h ago, 12 found in Test League");
    await expect(log).toContainText(
      "Rare, Item Level (75+), +92 to maximum Life (80-99) Fractured, 1 of 2 modifiers, In Person",
    );
    await main.getByRole("button", { name: "Clear History" }).click();
    await expect(cards).toHaveCount(0);
    await expect(main.locator("#no-history")).toBeVisible();
    expect(readFileSync(join(folder, "history.json"), "utf8")).toBe("[]");
  });
});
