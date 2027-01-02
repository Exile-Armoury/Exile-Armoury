import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copy, expect, test } from "./app.mjs";
import {
  boots,
  bow,
  currency,
  fracturedBoots,
  hybrid,
  jewel,
  normalBelt,
  ring,
  rolledUnique,
  towerShield,
  twoLines,
  ultimatum,
  unique,
  waystone,
} from "./items.mjs";

test.use({ settings: { league: "Test League", account: "Me#1234" } });

/** Copies an item and searches for it. */
async function searchFor(overlay, text) {
  copy(text);
  await expect(overlay.locator(".prices .answer").last()).toContainText("Select Search");
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
}

test("copying an item doesn't search", async ({ app: { overlay }, sites }) => {
  copy(ring);
  const prices = overlay.locator(".prices");
  await expect(prices).toContainText("Trade Site Price");
  await expect(prices).toContainText("Select Search to check the price.");
  await expect(prices).not.toContainText("poe.ninja");
  await overlay.waitForTimeout(700);
  expect(sites.requests.filter((path) => /\/(search|fetch)\//.test(path))).toEqual([]);
});

test("a unique shows its going price, then listings when asked", async ({ app: { overlay }, sites }) => {
  copy(unique);
  const [ninja, site] = [0, 1].map((i) => overlay.locator(".prices .answer").nth(i));
  await expect(ninja).toContainText("poe.ninja");
  await expect(ninja.locator(".estimate")).toHaveText("2 Divine Orbs");
  await expect(site).toContainText("Trade Site Price");
  await expect(site).toContainText("Select Search for current listings.");
  expect(sites.searches()).toBe(0);
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect(site.locator(".estimate")).toContainText("Exalted");
  // Both are in the currency the listings use.
  await expect(ninja.locator(".estimate")).toHaveText("400 Exalted Orbs");
});

test("each search asks for details once, with one listing for each seller", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, ring);
  await expect(overlay.locator(".estimate")).toBeVisible();
  expect(sites.requests.filter((path) => path.includes("/fetch/"))).toHaveLength(1);
  expect(sites.queries[0].filters.trade_filters.filters.collapse.option).toBe("true");
});

test("a short wait for the search limit is waited out", async ({ app: { overlay }, sites }) => {
  // Two in 5 seconds, and the site has counted two.
  sites.answers.limit = ["2:5:60", "2:5:0"];
  await searchFor(overlay, ring);
  await expect(overlay.locator(".estimate")).toBeVisible();
  await searchFor(overlay, boots);
  await expect(overlay.locator(".prices")).toContainText("Waiting for the trade site…");
  expect(sites.searches()).toBe(1);
  await expect(overlay.locator(".estimate")).toBeVisible({ timeout: 15_000 });
  expect(sites.searches()).toBe(2);
});

test("Search shows the price", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, ring);
  const prices = overlay.locator(".prices");
  await expect(prices.locator(".estimate")).toHaveText("~23 Exalted Orbs");
  await expect(prices).toContainText("1 outlier excluded");
  await expect(prices.locator(".listing").first()).toContainText(/1\s+Exalted Orb Outlier/);
  await expect(prices.locator(".listing", { hasText: "You" })).toHaveCount(1);
  expect(sites.searches()).toBe(1);

  // The same search again soon doesn't ask the site again.
  copy("");
  await searchFor(overlay, `${ring}\n`);
  await expect(prices.locator(".estimate")).toBeVisible();
  expect(sites.searches()).toBe(1);
});

test("listings at the same price share a row until it is clicked", async ({ app: { overlay }, sites }) => {
  sites.answers.amounts = [1, 20, 21, 21, 21, 25, 26, 27, 28, 30];
  await searchFor(overlay, ring);
  const rows = overlay.locator(".listing:visible");
  const shared = overlay.locator(".listing[role=button]");
  await expect(shared).toHaveText(/21\s+Exalted Orbs 3 listings/);
  await expect(rows).toHaveCount(8);
  await shared.click();
  await expect(rows).toHaveCount(11);
  await shared.click();
  await expect(rows).toHaveCount(8);
});

test("a listing shows its item like every other view", async ({ app: { overlay } }) => {
  await searchFor(overlay, ring);
  await overlay.locator(".listing").nth(2).dispatchEvent("mouseenter");
  const details = overlay.locator(".details.shown");
  for (const text of ["Listed Loop", "Sockets", "85-99", "T2", "Corrupted"]) await expect(details).toContainText(text);
  const width = async (locator) => (await locator.boundingBox()).width;
  expect(await width(details)).toBe(await width(overlay.locator(".report")));
});

test("a normal item is only compared with normal ones", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, normalBelt);
  const button = overlay.getByRole("button", { name: "Rarity: Normal" });
  await expect(button).toHaveText("Normal");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(overlay.locator(".estimate")).toBeVisible();
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const rarity = (query) => query.filters.type_filters.filters.rarity.option;
  expect(sites.queries.map(rarity)).toEqual(["normal", "nonunique"]);
  expect(sites.queries[0].type).toBe("Heavy Belt");
});

test("the rows are in the same order as the item's", async ({ app: { overlay } }) => {
  copy(hybrid);
  await expect(overlay.locator(".prices")).toContainText("Select Search");
  const kinds = (selector) => overlay.locator(`${selector} .kind.first`);
  // The price check has the picture, so the comparison doesn't.
  await expect(overlay.locator(".prices .head img")).toHaveCount(1);
  await expect(overlay.locator(".report .picture")).toHaveCount(0);
  await expect(kinds(".report")).toHaveText(["Item", "Defences", "Implicit", "Prefix", "Suffix"]);
  await expect(kinds(".filters")).toHaveText([
    "Item",
    "Defences",
    "Prefix",
    "Suffix",
    "Total",
    "Values",
    "Needed",
    "Listings",
  ]);
});

test("both panels have the same columns", async ({ app: { overlay } }) => {
  copy(boots);
  // Without results, so that it doesn't need a scroll bar on GitHub's small screen.
  await expect(overlay.locator(".prices")).toContainText("Select Search");
  // How far each is from the edges of its own panel.
  const place = (selector) =>
    overlay
      .locator(selector)
      .first()
      .evaluate((node) => {
        const [own, panel] = [node, node.closest(".card")].map((each) => each.getBoundingClientRect());
        return [own.left - panel.left, panel.right - own.right].map(Math.round);
      });
  expect((await place(".filters .options"))[0]).toBe((await place(".by-kind .properties"))[0]);
  expect((await place(".filters .tier"))[1]).toBe((await place(".by-kind .tier"))[1]);
  // A minimum is under "Min".
  const [heading] = await place(".filters .column");
  expect((await place('[aria-label="Minimum: +148 to maximum Life"]'))[0]).toBe(heading);
});

test("armour and its modifiers are listed, but only searched for when chosen", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, boots);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const armour = overlay.getByRole("button", { name: "Armour", exact: true });
  await expect(armour).toHaveAttribute("aria-pressed", "false");
  await expect(overlay.getByLabel("+50 to Armour", { exact: true })).not.toBeChecked();
  // Its value is there already.
  await expect(overlay.getByLabel("Minimum: Armour")).toHaveValue("162");
  await armour.click();
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const [before, after] = sites.queries.map((query) => query.filters.equipment_filters?.filters);
  expect(before).toBeUndefined();
  expect(after).toEqual({ ar: { min: 162 } });
});

test("the quality changes the armour that is searched for", async ({ app: { overlay }, sites }) => {
  // 180 with 20% quality is 150 without.
  await searchFor(overlay, boots.replace("\n--------\nCorrupted", ""));
  await expect(overlay.locator(".estimate")).toBeVisible();
  const quality = overlay.getByLabel("Minimum: Quality");
  const [armour, evasion] = ["Armour", "Evasion"].map((name) => overlay.getByLabel(`Minimum: ${name}`));
  await expect(quality).toHaveValue("20");
  await expect(armour).toHaveValue("162");
  // Both fit on one line.
  const top = async (box) => (await box.boundingBox()).y;
  expect(await top(armour)).toBe(await top(evasion));
  const type = async (box, text) => {
    await box.click();
    await box.fill(text);
    await box.blur();
  };
  await type(evasion, "100");
  await type(quality, "0");
  await expect(armour).toHaveValue("135");
  await expect(evasion).toHaveValue("100"); // typed, so it stays
  await type(quality, "28");
  await expect(armour).toHaveValue("172");
  // Off, the armour is for the usual 20% again.
  const button = overlay.getByRole("button", { name: "Quality", exact: true });
  await button.click();
  await expect(armour).toHaveValue("162");
  await button.click();
  await expect(armour).toHaveValue("172");
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const { type_filters: type_, equipment_filters: equipment } = sites.queries[1].filters;
  expect(type_.filters.quality).toEqual({ min: 28 });
  expect(equipment.filters).toEqual({ ev: { min: 100 } });
});

test("a unique's modifiers are searched by their exact rolls, once selected", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, rolledUnique);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const strength = overlay.getByLabel("+44 to Strength", { exact: true });
  await expect(strength).not.toBeChecked();
  await expect(overlay.getByRole("button", { name: "Item Level", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await strength.check();
  await expect(overlay.getByLabel("Maximum: +44 to Strength")).toHaveValue("");
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const [before, after] = sites.queries;
  expect(before.name).toBe("Meginord's Girdle");
  expect(before.stats[0].filters).toEqual([]);
  expect(before.filters.type_filters?.filters.ilvl).toBeUndefined();
  expect(after.stats[0].filters).toEqual([{ id: "explicit.stat_4080418644", value: { min: 44 } }]);
});

test("Exact Roll selects all of a unique's modifiers, and a second click undoes it", async ({
  app: { overlay },
  sites,
}) => {
  await searchFor(overlay, rolledUnique);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const values = overlay.getByRole("group", { name: "Values" }).getByRole("button");
  await expect(values).toHaveText(["Exact Roll"]);
  await expect(values).toHaveAttribute("aria-pressed", "false");
  const checked = overlay.locator(".filters input[type=checkbox]:checked");
  const strength = overlay.getByLabel("+44 to Strength", { exact: true });
  await strength.check();
  await values.click();
  await expect(checked).toHaveCount(3);
  await expect(values).toHaveAttribute("aria-pressed", "true");
  await expect(values).toBeFocused(); // the keyboard stays there
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const [{ filters, type }] = sites.queries[1].stats;
  expect(type).toBe("and");
  expect(filters.map(({ value }) => value.min)).toEqual([36, 44, 100]);
  expect(sites.queries[1].filters.type_filters?.filters.ilvl).toBeUndefined();

  // Without one of them, it can select them all again.
  await strength.uncheck();
  await expect(values).toHaveAttribute("aria-pressed", "false");
  await strength.check();
  await expect(values).toHaveAttribute("aria-pressed", "true");
  await values.click();
  await expect(checked).toHaveCount(1);
  await expect(strength).toBeChecked();
});

test("a normal item's implicit modifiers start with their exact rolls", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, normalBelt);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const values = overlay.getByRole("group", { name: "Values" }).getByRole("button");
  const stun = overlay.getByRole("checkbox", { name: "Stun Threshold" });
  await expect(values).toHaveText(["Exact Roll"]);
  await expect(values).toHaveAttribute("aria-pressed", "true");
  await stun.uncheck();
  await expect(values).toHaveAttribute("aria-pressed", "false");
  await values.click();
  await expect(stun).toBeChecked();
  expect(sites.queries[0].stats[0].filters).toEqual([{ id: "implicit.stat_680068163", value: { min: 25 } }]);
});

test.describe("the Values row", () => {
  /** The parts of the row, and the boxes of three modifiers. */
  const parts = (overlay) => {
    const row = overlay.getByRole("group", { name: "Values" });
    const button = (name) => row.getByRole("button", { name });
    const min = (name) => overlay.getByLabel(`Minimum: ${name}`);
    return {
      exact: button("Exact Roll"),
      tier: button("Same Tier"),
      any: button("Any Roll"),
      mana: min("+21 to maximum Mana"),
      fire: min("+32% Elemental Resistance"),
      stun: min("+114 to Stun Threshold"),
      min,
    };
  };
  const type = async (box, text) => {
    await box.click();
    await box.fill(text);
    await box.blur();
  };

  test("changes every minimum, and what is searched for", async ({ app: { overlay }, sites }) => {
    await searchFor(overlay, fracturedBoots);
    await expect(overlay.locator(".estimate")).toBeVisible();
    const { exact, tier, any, mana, fire, stun, min } = parts(overlay);
    const all = async (...values) => {
      for (const [i, box] of [mana, fire, stun].entries()) await expect(box).toHaveValue(values[i]);
    };
    await expect(tier).toHaveAttribute("aria-pressed", "true");
    await all("15", "31", "98");
    const stunBox = overlay.getByRole("checkbox", { name: "Stun Threshold" });
    await expect(stunBox).not.toBeChecked();
    await exact.click();
    await expect(stunBox).toBeChecked();
    await expect(overlay.getByText("4 of 4")).toBeVisible();
    // A second click goes back to what was chosen before.
    await exact.click();
    await expect(tier).toHaveAttribute("aria-pressed", "true");
    await expect(stunBox).not.toBeChecked();
    await expect(overlay.getByText("3 of 3")).toBeVisible();
    await all("15", "31", "98");
    await exact.click();
    await expect(exact).toHaveAttribute("aria-pressed", "true");
    await expect(tier).toHaveAttribute("aria-pressed", "false");
    await all("21", "32", "114");
    await expect(min("Item Level")).toHaveValue("83"); // not a roll
    await expect(exact).toBeFocused(); // the keyboard stays in the row
    await overlay.getByRole("button", { name: "Search", exact: true }).click();
    await expect.poll(() => sites.queries.length).toBe(2);
    const mins = sites.queries.map(({ stats }) => {
      const found = stats.flatMap(({ filters }) => filters).find(({ id }) => id === "fractured.stat_2250533757");
      return found.value.min;
    });
    expect(mins).toEqual([30, 30]);
    await any.click();
    await all("", "", "");
    await tier.click();
    await all("15", "31", "98");
    await expect(stunBox).toBeChecked(); // Same Tier only changes the numbers

    // The next item starts with Same Tier again.
    copy(ring);
    await expect(overlay.locator(".report")).toContainText("Test Loop");
    await expect(tier).toHaveAttribute("aria-pressed", "true");
  });

  test("Any Roll finds the same base with the same modifiers", async ({ app: { overlay }, sites }) => {
    await searchFor(overlay, ring);
    await expect(overlay.locator(".estimate")).toBeVisible();
    const { tier, any } = parts(overlay);
    const [base, level] = ["Base: Sapphire Ring", "Item Level"].map((name) =>
      overlay.getByRole("button", { name, exact: true }),
    );
    await any.click();
    await expect(any).toHaveAttribute("aria-pressed", "true");
    await expect(base).toHaveAttribute("aria-pressed", "true");
    await expect(level).toHaveAttribute("aria-pressed", "false");
    await overlay.getByRole("button", { name: "Search", exact: true }).click();
    await expect.poll(() => sites.queries.length).toBe(2);
    const { type, filters, stats } = sites.queries[1];
    expect(type).toBe("Sapphire Ring");
    expect(filters.type_filters.filters.ilvl).toBeUndefined();
    // Its own resistances, not any that add up. None has a minimum.
    const wanted = stats.flatMap((group) => group.filters);
    expect(wanted).toHaveLength(3);
    expect(wanted.every(({ id, value }) => !id.startsWith("pseudo.") && !value)).toBe(true);
    await expect(overlay.locator(".prices")).toContainText("10 found in Test League");

    // Without its base it isn't the same any more. A second click goes back to how it started.
    await base.click();
    await expect(any).toHaveAttribute("aria-pressed", "false");
    await base.click();
    await any.click();
    await expect(tier).toHaveAttribute("aria-pressed", "true");
    await expect(base).toHaveAttribute("aria-pressed", "false");
    await expect(level).toHaveAttribute("aria-pressed", "false");
  });

  test("never changes a typed number, even one it would have used", async ({ app: { overlay } }) => {
    await searchFor(overlay, fracturedBoots);
    await expect(overlay.locator(".estimate")).toBeVisible();
    const { exact, tier, any, mana, fire, stun } = parts(overlay);
    await type(mana, "17");
    await type(stun, "114"); // the exact roll
    await type(fire, "");
    for (const button of [exact, any, tier]) {
      await button.click();
      await expect(mana).toHaveValue("17");
      await expect(stun).toHaveValue("114");
      await expect(fire).toHaveValue("");
    }
  });

  test("keeps a minimum below a typed maximum, and still changes it after", async ({ app: { overlay } }) => {
    await searchFor(overlay, fracturedBoots);
    await expect(overlay.locator(".estimate")).toBeVisible();
    const { exact, tier, any, mana } = parts(overlay);
    await overlay.getByRole("checkbox", { name: "maximum Mana" }).check();
    await type(overlay.getByLabel("Maximum: +21 to maximum Mana"), "19");
    await exact.click();
    await expect(mana).toHaveValue("15");
    await any.click();
    await expect(mana).toHaveValue("");
    await tier.click();
    await expect(mana).toHaveValue("15");
  });

  test("works with another quality", async ({ app: { overlay } }) => {
    // 180 with 20% quality is 150 without.
    await searchFor(overlay, boots.replace("\n--------\nCorrupted", ""));
    await expect(overlay.locator(".estimate")).toBeVisible();
    const { exact, tier, any, min } = parts(overlay);
    const armour = min("Armour");
    await exact.click();
    await expect(armour).toHaveValue("180");
    await type(min("Quality"), "0");
    await expect(armour).toHaveValue("150");
    // Any Roll turns Quality off, so the armour is for the usual 20% again. A second click brings it back.
    await any.click();
    await expect(armour).toHaveValue("162");
    await any.click();
    await expect(armour).toHaveValue("150");
    await expect(min("Quality")).toHaveValue("0");
    await tier.click();
    await type(min("Quality"), "20");
    await expect(armour).toHaveValue("162");
  });
});

test("modifiers with the same text are one row", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, hybrid);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const both = overlay.getByLabel("100% increased Armour and Evasion", { exact: true });
  await expect(both).not.toBeChecked();
  await both.check();
  // All were needed, so this one is too.
  await expect(overlay.getByText("4 of 4")).toBeVisible();
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  expect(sites.queries[1].stats[0].filters).toContainEqual({ id: "explicit.stat_2451402625", value: { min: 95 } });
});

test("a tower shield can be searched for by its base", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, towerShield);
  await expect(overlay.locator(".estimate")).toBeVisible();
  await expect(overlay.locator(".report")).toContainText("+176 to maximum Life");
  await overlay.getByRole("button", { name: "Base: Stone Tower Shield", exact: true }).click();
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  expect(sites.queries[1].type).toBe("Stone Tower Shield");
});

test("a magic jewel can be searched for by its modifiers", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, jewel);
  await expect(overlay.locator(".estimate")).toBeVisible();
  await expect(overlay.locator(".prices")).not.toContainText("poe.ninja");
  const [query] = sites.queries;
  expect(query.filters.type_filters.filters.category.option).toBe("jewel");
  expect(query.type).toBeUndefined();
  expect(query.stats[0].filters).toContainEqual({ id: "explicit.stat_4188894176", value: { min: 9 } });
});

test("a waystone is searched for by its tier", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, waystone);
  await expect(overlay.locator(".estimate")).toBeVisible();
  await expect(overlay.getByLabel("Monsters have 16% increased Accuracy Rating", { exact: true })).not.toBeChecked();
  const base = overlay.getByRole("button", { name: "Base: Waystone (Tier 1)", exact: true });
  await expect(base).toHaveAttribute("aria-pressed", "true");
  expect(sites.queries[0].type).toBe("Waystone (Tier 1)");
  expect(sites.queries[0].stats[0].filters).toEqual([]);
  // What its modifiers add up to for the map.
  const pressed = (name) => overlay.getByRole("button", { name, exact: true }).getAttribute("aria-pressed");
  expect(await pressed("Waystone Drop Chance")).toBe("true");
  expect(await pressed("Pack Size")).toBe("true");
  expect(await pressed("Revives")).toBe("false");
  expect(sites.queries[0].filters.map_filters.filters).toEqual({ map_bonus: { min: 10 }, map_packsize: { min: 7 } });
});

test("a weapon is searched for by its damage, critical hit chance and requirements", async ({
  app: { overlay },
  sites,
}) => {
  await searchFor(overlay, bow);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const button = (name) => overlay.getByRole("button", { name, exact: true });
  const rows = await overlay
    .locator(".filters .options")
    .evaluateAll((all) =>
      all.map((row) => [
        row.previousElementSibling.textContent,
        [...row.querySelectorAll("button")].map((b) => b.textContent),
      ]),
    );
  expect(Object.fromEntries(rows)).toMatchObject({
    Item: ["Ironwood Shortbow", "Rare", "Corrupted", "Desecrated", "Item Level"],
    Requires: ["Level ≤", "Dex ≤"],
    Damage: ["Total DPS", "Physical DPS", "Elemental DPS", "Crit", "Attacks per Second"],
  });
  for (const [name, on] of Object.entries({
    Corrupted: true,
    Desecrated: false,
    "Level ≤": false,
    "Total DPS": true,
    "Physical DPS": false,
    Crit: true,
  })) {
    await expect(button(name)).toHaveAttribute("aria-pressed", String(on));
  }
  await button("Corrupted").click();
  await button("Desecrated").click();
  await button("Dex ≤").click();
  // Typing a number includes it, as for the others.
  await overlay.getByLabel("Maximum: Requires Level").fill("70");
  await overlay.getByLabel("Maximum: Requires Level").blur();
  await expect(button("Level ≤")).toHaveAttribute("aria-pressed", "true");
  await button("Search").click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const [before, after] = sites.queries.map(({ filters }) => filters);
  expect(Object.keys(before.equipment_filters.filters).sort()).toEqual(["crit", "dps"]);
  expect(before.misc_filters.filters.corrupted).toEqual({ option: "true" });
  expect(before.req_filters).toBeUndefined();
  expect(after.misc_filters.filters.corrupted).toBeUndefined();
  expect(after.misc_filters.filters.desecrated).toEqual({ option: "true" });
  expect(after.req_filters.filters).toEqual({ lvl: { max: 70 }, dex: { max: 134 } });
});

test("a unique that isn't corrupted is compared with others like it", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, rolledUnique);
  await expect(overlay.locator(".estimate")).toBeVisible();
  await overlay.getByRole("button", { name: "Not Corrupted", exact: true }).click();
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const [before, after] = sites.queries.map(({ filters }) => filters.misc_filters?.filters.corrupted);
  expect(before).toEqual({ option: "false" });
  expect(after).toBeUndefined();
});

test("a trial is searched for by its area level and hint", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, ultimatum);
  await expect(overlay.locator(".estimate")).toBeVisible();
  await expect(overlay.getByLabel("Minimum: Area Level")).toHaveValue("80");
  const hint = overlay.getByRole("button", { name: "Hint: Deadly", exact: true });
  await expect(hint).toHaveText("Deadly");
  await expect(hint).toHaveAttribute("aria-pressed", "true");
  await hint.click();
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const [before, after] = sites.queries;
  expect(before.type).toBe("Inscribed Ultimatum");
  expect(before.filters.misc_filters.filters.area_level).toEqual({ min: 80 });
  expect(before.filters.map_filters.filters.ultimatum_hint.option).toBe("Deadly");
  expect(after.filters.map_filters).toBeUndefined();
});

test("modifiers with two lines or a choice can be searched for", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, twoLines);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const both = overlay.getByLabel("Requires no charge to use Cannot be used more than once per second");
  // One checkbox, with a line for each.
  const height = async (text) => (await overlay.locator(".prices label", { hasText: text }).boundingBox()).height;
  expect(await height("Requires no charge")).toBeGreaterThan((await height("Upgrades Radius")) * 1.5);
  await both.check();
  await overlay.getByRole("checkbox", { name: "Upgrades Radius to Large" }).check();
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  expect(sites.queries[1].stats[0].filters).toEqual([
    { id: "explicit.stat_3891355829|2" },
    { id: "explicit.stat_239702896" },
  ]);
});

test("a modifier's tier can be clicked to search for it as fractured", async ({ app: { overlay }, sites }) => {
  await searchFor(overlay, fracturedBoots);
  const prices = overlay.locator(".prices");
  await expect(prices.locator(".estimate")).toBeVisible();
  const tier = (text) => prices.getByRole("button", { name: new RegExp(`^Fracture: .*${text}`) });
  await expect(tier("Evasion Rating$").first()).toHaveAttribute("aria-pressed", "true");
  await expect(tier("Movement Speed")).toHaveAttribute("aria-pressed", "true");
  await expect(prices.locator(".filters .badge.fractured")).toHaveCount(2);
  await expect(tier("maximum Mana")).toHaveAttribute("title", "Fracture");

  // Marking one only changes the search. It doesn't start it.
  await tier("maximum Mana").click();
  await expect(tier("maximum Mana")).toHaveAttribute("aria-pressed", "true");
  await expect(prices.getByRole("checkbox", { name: "maximum Mana" })).toBeChecked();
  await tier("Movement Speed").click();
  await expect(prices.locator(".filters .badge.fractured")).toHaveCount(2);
  await overlay.waitForTimeout(700);
  expect(sites.searches()).toBe(1);

  await prices.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.length).toBe(2);
  const [before, after] = sites.queries.map(({ stats }) => JSON.stringify(stats));
  expect(before).toContain("fractured.stat_2250533757");
  expect(after).toContain("explicit.stat_2250533757");
  expect(after).toContain("fractured.stat_1050105434");
});

test("Search stands out until the results are for what is chosen", async ({ app: { overlay } }) => {
  await searchFor(overlay, ring);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const search = overlay.getByRole("button", { name: "Search", exact: true });
  await expect(search).not.toHaveClass(/primary/);
  const rarity = overlay.getByRole("button", { name: "Rarity: Rare" });
  await rarity.click();
  await expect(search).toHaveClass(/primary/);
  await rarity.click();
  await expect(search).not.toHaveClass(/primary/);
  await rarity.click();
  await search.click();
  await expect(overlay.locator(".estimate")).toBeVisible();
  await expect(search).not.toHaveClass(/primary/);
});

test("the listings can be changed for one search", async ({ app: { overlay, saved }, sites }) => {
  await searchFor(overlay, ring);
  await expect(overlay.locator(".estimate")).toBeVisible();
  const listings = overlay.getByRole("button", { name: "Listings: " });
  await expect(listings).toHaveText("Instant Buyout");
  await listings.click();
  await expect(listings).toHaveText("In Person");
  await overlay.getByRole("button", { name: "Search", exact: true }).click();
  await expect.poll(() => sites.queries.map((query) => query.status.option)).toEqual(["securable", "onlineleague"]);
  expect((await saved()).listings ?? "instant").toBe("instant");
});

test.describe("with other listings chosen in Settings", () => {
  test.use({ settings: { league: "Test League", listings: "both" } });

  test("searches start with those", async ({ app: { overlay }, sites }) => {
    await searchFor(overlay, ring);
    await expect(overlay.getByRole("button", { name: "Listings: " })).toHaveText("Instant Buyout and In Person");
    await expect.poll(() => sites.queries.map((query) => query.status.option)).toEqual(["available"]);
  });
});

test("the search limit is reported, and remembered", async ({ app: { overlay, folder }, sites }) => {
  sites.answers.busy = true;
  await searchFor(overlay, ring);
  await expect(overlay.locator(".prices")).toContainText("Search limit reached. Try again in 3");
  expect(sites.searches()).toBe(1);
  const until = Number(readFileSync(join(folder, "trade-block.txt"), "utf8"));
  expect(until - Date.now() / 1000).toBeGreaterThan(20);
});

test.describe("with a block from before a restart", () => {
  test.use({ files: { "trade-block.txt": String(Math.floor(Date.now() / 1000) + 300) } });

  test("nothing is sent until it ends", async ({ app: { overlay }, sites }) => {
    await searchFor(overlay, ring);
    await expect(overlay.locator(".prices")).toContainText(/Search limit reached. Try again in \d minutes/);
    expect(sites.searches()).toBe(0);
  });
});

test("currency shows its going price without a search", async ({ app: { overlay }, sites }) => {
  copy(currency);
  const prices = overlay.locator(".prices");
  await expect(prices.locator(".estimate")).toHaveText("20 Exalted Orbs");
  await expect(prices).toContainText("poe.ninja, Test League");
  await expect(prices).toContainText("Your stack of 10: 200 Exalted Orbs");
  expect(sites.searches()).toBe(0);
});

test.describe("with comparisons off", () => {
  test.use({ settings: { league: "Test League", compare: false } });

  test("the price card has the item's name and picture", async ({ app: { overlay } }) => {
    await searchFor(overlay, ring);
    const card = overlay.locator("#report > .card");
    await expect(card).toHaveClass(/\brare\b/);
    await expect(card.locator(".title").first()).toContainText("Test Loop");
    await expect(card.locator(".head img")).toHaveCount(1);
  });
});

test.describe("with price checks off", () => {
  test.use({ settings: { league: "Test League", priceCheck: false } });

  test("only pictures are downloaded", async ({ app: { main, overlay, tab }, sites }) => {
    copy(ring);
    await expect(overlay.locator(".card")).toContainText("Test Loop");
    await tab("settings");
    await main.waitForTimeout(1000);
    const [picture, ...others] = sites.requests;
    expect(picture).toBe("/repoe-fork.github.io/poe2/Art/2DItems/Rings/Basetypes/SapphireRing.webp");
    expect(others).toEqual([]);
  });
});
