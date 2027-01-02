import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { copy, expect, test } from "./app.mjs";
import { currency, rolledUnique, unidentified, unique } from "./items.mjs";
import { pictureAddress } from "./sites.mjs";

test.use({ settings: { league: "Test League" } });

test("an unidentified unique is picked by its picture, then priced", async ({ app, sites }) => {
  const { main, overlay, tab, folder } = app;
  await tab("history");
  copy(unidentified("Heavy Belt"));
  const choices = overlay.locator(".choice");
  await expect(choices).toHaveText(["Costly Belt", "Cheap Belt"]); // no prices yet
  await expect(overlay.locator(".prices")).toContainText("Select the picture that matches the item.");
  const pictures = choices.locator("> .picture img");
  await expect(pictures).toHaveCount(2);
  expect(await pictures.evaluateAll((all) => all.map((image) => image.naturalWidth))).toEqual([1, 1]);
  // The overlay's window grows to show them all.
  const hidden = () => overlay.evaluate(() => document.getElementById("report").scrollHeight - innerHeight);
  await expect.poll(hidden).toBeLessThanOrEqual(1);
  await choices.first().hover();
  await expect(overlay.locator(".details.shown")).toContainText("Test modifier");
  expect(sites.searches()).toBe(0);

  await choices.first().click();
  const price = overlay.locator(".answer").first();
  await expect(price).toContainText("Costly Belt");
  await expect(price).toContainText("Price of identified items.");
  const card = main.locator("#history .side .card");
  await expect(card).toContainText("Costly Belt");
  await expect(main.locator("#cards .small")).toContainText("Costly Belt");
  await expect(card.locator(".checked")).toContainText("poe.ninja, just now");

  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect(card.locator(".checked strong")).toHaveCount(2);
  // Only the panel around both prices can scroll.
  const scrollbar = overlay.locator(".prices .prices").evaluate((panel) => panel.offsetWidth - panel.clientWidth);
  expect(await scrollbar).toBe(0);
  const [query] = sites.queries;
  expect([query.name, query.type]).toEqual(["Costly Belt", "Heavy Belt"]);
  expect(query.filters.misc_filters.filters.identified).toEqual({ option: "false" });

  // Another one starts over, because the prices were for the first.
  await overlay.getByRole("button", { name: "Change" }).click();
  await choices.last().click();
  await expect(price).toContainText("Cheap Belt");
  await expect(card).toContainText("Cheap Belt");
  await expect(card.locator(".checked strong")).toHaveCount(1);
  const saved = JSON.parse(readFileSync(join(folder, "history.json"), "utf8"));
  expect(saved.map(({ text }) => text.split("\n")[2])).toEqual(["Cheap Belt"]);

  // Pictures are only downloaded once.
  const kept = readdirSync(join(folder, "pictures")).filter((name) => /Cheap|Costly|Belt/.test(name));
  expect(kept).toContain("2DItems-Belts-Cheap.webp");
  expect(kept).toContain("2DItems-Belts-Costly.webp");
  // And the one of its type.
  expect(kept).toHaveLength(3);
  const downloads = sites.requests.filter((path) => /repoe/.test(path));
  expect(new Set(downloads).size).toBe(downloads.length);
});

test("what an unidentified unique could have can be searched for", async ({ app: { main, overlay, tab }, sites }) => {
  await tab("history");
  copy(unidentified("Heavy Belt"));
  await overlay.locator(".choice").first().click();
  const tag = overlay.getByRole("button", { name: "Unidentified", exact: true });
  const boxes = overlay.locator(".filters input[type=checkbox]");
  const search = overlay.getByRole("button", { name: "Search", exact: true });
  await expect(tag).toHaveAttribute("aria-pressed", "true");
  await expect(boxes).toHaveCount(0);
  await expect(overlay.getByRole("button", { name: "Change" })).toHaveClass("primary");
  await search.click();
  await expect(overlay.locator(".prices").first()).toContainText("Cheapest Listings");
  await expect(search).not.toHaveClass("primary");

  await tag.click();
  await expect(search).toHaveClass("primary");
  await expect(overlay.locator(".filters label")).toHaveText([
    "#% increased Stun Threshold",
    "+# to maximum Life",
    "+100 to Strength",
  ]);
  await expect(overlay.locator(".filters .range")).toHaveText(["20-30", "40-60", "", ""]);
  // The site can't search for this one.
  await expect(overlay.locator(".filters")).toContainText("Test modifier");
  await expect(overlay.locator(".filters input[type=checkbox]:checked")).toHaveCount(0);
  await expect(overlay.locator("[data-values]")).toHaveCount(0);

  await overlay.getByLabel("+# to maximum Life", { exact: true }).check();
  await overlay.getByLabel("Minimum: +# to maximum Life").click();
  await overlay.getByLabel("Minimum: +# to maximum Life").fill("55");
  await overlay.getByLabel("Minimum: +# to maximum Life").press("Enter");
  await expect.poll(() => sites.queries.length).toBe(2);
  const query = sites.queries[1];
  expect(query.name).toBe("Costly Belt");
  expect(query.filters.misc_filters.filters.identified).toEqual({ option: "true" });
  expect(query.stats[0].filters).toEqual([{ id: "explicit.stat_3299347043", value: { min: 55 } }]);
  await expect(main.locator("#history .side .checked")).toContainText("+# to maximum Life (55+)");

  // An unidentified item has none of them.
  await tag.click();
  await expect(boxes).toHaveCount(0);
  await tag.click();
  await expect(overlay.locator(".filters input[type=checkbox]:checked")).toHaveCount(0);
});

test("an identified unique can be compared with unidentified ones", async ({ app: { overlay }, sites }) => {
  copy(rolledUnique);
  const tag = overlay.getByRole("button", { name: "Unidentified", exact: true });
  const strength = overlay.getByLabel("+44 to Strength", { exact: true });
  await expect(tag).toHaveAttribute("aria-pressed", "false");
  await expect(overlay.locator(".filters .range")).toHaveText(["30-40", "40-50", ""]);
  await strength.check();
  await tag.click();
  await expect(strength).not.toBeChecked();
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(1);
  expect(sites.queries[0].filters.misc_filters.filters.identified).toEqual({ option: "false" });
  await strength.check();
  await expect(tag).toHaveAttribute("aria-pressed", "false");
});

test("names can have any letters", async ({ app: { overlay, folder }, sites }) => {
  copy(unidentified("Torment Club"));
  await expect(overlay.locator(".prices .title").first()).toContainText("Mjölner");
  await expect(overlay.locator(".estimate")).toHaveText("3 Divine Orbs");
  await expect.poll(() => readdirSync(join(folder, "pictures"))).toContain("2DItems-Belts-Mjolner.webp");
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(1);
  expect(sites.queries[0].name).toBe("Mjölner");
  const saved = JSON.parse(readFileSync(join(folder, "history.json"), "utf8"));
  expect(saved[0].text).toContain("Mjölner");
});

test("the only possible unique is picked by itself", async ({ app: { overlay } }) => {
  copy(unidentified("Sapphire Ring"));
  const panel = overlay.locator(".prices").first();
  await expect(panel).toContainText("Lone Ring");
  await expect(panel).toContainText("The only unique listed for this base type.");
  await expect(overlay.getByRole("button", { name: "Change" })).toHaveCount(0);
  // It has no picture.
  await expect(panel.locator(".head .title")).toBeVisible();
  await expect(panel.locator(".head > .picture")).toHaveCount(0);

  copy(unidentified("Ruby Ring"));
  await expect(panel).toContainText("No uniques are listed for this base type.");
  await expect(overlay.getByRole("button", { name: "Search", exact: true })).toBeVisible();
});

test("it can be picked in the window too", async ({ app: { main, overlay, tab } }) => {
  await tab("history");
  copy(unidentified("Heavy Belt"));
  await expect(overlay.locator(".choice")).toHaveCount(2);
  const card = main.locator("#history .side .card");
  await card.getByRole("button", { name: "Price Check" }).click();
  await card.locator(".choice").last().click();
  await expect(card.locator(".prices").first()).toContainText("Price of identified items.");
  await card.getByRole("button", { name: "Details" }).click();
  await expect(card.locator(".checked")).toContainText("poe.ninja");

  copy(unique);
  await expect(overlay.locator(".estimate")).toHaveText("2 Divine Orbs");
  // It has no picture of its own, so this is the one of its type.
  await expect(overlay.locator(".prices .head > .picture img")).toHaveCount(1);
});

test("currency shows its picture, and prices the one of theirs", async ({ app: { overlay, folder }, sites }) => {
  copy(currency);
  await expect(overlay.locator(".prices .head > .picture img")).toHaveCount(1);
  await expect(overlay.locator(".estimate img")).toHaveCount(1);
  // Chaos, Exalted and Divine.
  await expect.poll(() => readdirSync(join(folder, "pictures")).length).toBe(3);
  // Where they are is part of the app.
  expect(sites.requests.filter((path) => path.includes("pictures.tsv"))).toHaveLength(0);
});

test.describe("after a restart", () => {
  const picture = readFileSync("src-tauri/icons/32x32.png");
  const list = `# Pictures\nname\tbase\tpicture\nCheap Belt\tHeavy Belt\t${pictureAddress("Cheap")}\n`;
  test.use({ files: { "pictures/list.tsv": list, "pictures/2DItems-Belts-Cheap.webp": picture } });

  test("nothing is downloaded again", async ({ app: { overlay }, sites }) => {
    copy(unidentified("Heavy Belt"));
    const picture = overlay.locator(".choice > .picture img");
    await expect(picture).toHaveCount(1);
    expect(await picture.evaluate((image) => image.naturalWidth)).toBe(32);
    expect(sites.requests.filter((path) => /Cheap|pictures\.tsv/.test(path))).toEqual([]);
  });
});
