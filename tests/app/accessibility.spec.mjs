import { copy, expect, test } from "./app.mjs";
import { boots, ring, unique } from "./items.mjs";

test.use({ settings: { mode: "both" } });

/** The panel of an item that was just copied. */
async function openItem({ main, tab }) {
  await tab("history");
  copy(ring);
  const panel = main.locator("#history .side");
  await expect(panel).toContainText("Cold Resistance");
  return panel;
}

test("the keyboard reaches a keyword's explanation", async ({ app }) => {
  const { main } = app;
  const panel = await openItem(app);
  const word = panel.locator("[data-keyword]", { hasText: "Cold Resistance" });
  const tip = main.locator(".tip");
  await panel.getByRole("button").last().focus();
  for (let i = 0; i < 20 && !(await word.evaluate((node) => node === document.activeElement)); i++) {
    await main.keyboard.press("Shift+Tab");
  }
  await expect(word).toBeFocused();
  await expect(tip).toBeVisible();
  await expect(word).toHaveAccessibleDescription(/Cold/);
  await main.keyboard.press("Escape");
  await expect(tip).toBeHidden();
});

test("screen readers find an item and its parts by their headings", async ({ app }) => {
  const panel = await openItem(app);
  await expect(panel.getByRole("heading", { level: 2 })).toContainText("Test Loop");
  await expect(panel.getByRole("heading", { name: "Modifiers", level: 3 })).toBeVisible();
});

test("high contrast themes show what is selected", async ({ app }) => {
  const { main } = app;
  await openItem(app);
  await main.emulateMedia({ forcedColors: "active" });
  const background = (name) =>
    main.getByRole("button", { name, exact: true }).evaluate((node) => getComputedStyle(node).backgroundColor);
  expect(await background("History")).not.toBe(await background("Gear"));
  expect(await background("Tiles")).not.toBe(await background("List"));
});

test("the arrow keys move between items, and Tab goes past them", async ({ app }) => {
  const { main } = app;
  const panel = await openItem(app);
  const cards = main.locator("#cards .small");
  for (const [i, item] of [boots, unique].entries()) {
    copy(item);
    await expect(cards).toHaveCount(i + 2);
  }
  await main.getByRole("button", { name: "Clear History" }).focus();
  const press = (key) => main.keyboard.press(key);
  await press("Tab");
  const open = main.locator("#cards .small[aria-current=true]");
  await expect(open).toBeFocused();
  await press("End");
  await expect(cards.last()).toBeFocused();
  await press("ArrowLeft");
  await expect(cards.nth(1)).toBeFocused();
  await press("Home");
  await expect(cards.first()).toBeFocused();
  await press("Tab");
  await expect(panel.locator(":focus")).toHaveCount(1);
  await press("Shift+Tab");
  await expect(open).toBeFocused();

  // The list has two columns here, so the third is under the first.
  const list = main.getByRole("button", { name: "List", exact: true });
  await list.click();
  await expect(list).toHaveAttribute("aria-pressed", "true"); // once it is saved
  await cards.first().focus();
  await press("ArrowDown");
  await expect(cards.nth(2)).toBeFocused();
  await press("ArrowUp");
  await expect(cards.first()).toBeFocused();

  // In a narrow window the open item hides them.
  await main.setViewportSize({ width: 480, height: 700 });
  const back = main.getByRole("button", { name: "Back" });
  if (await back.isVisible()) await back.click();
  await cards.nth(1).focus();
  await press("Enter");
  await expect(back).toBeFocused();
  await press("Enter");
  await expect(cards.nth(1)).toBeFocused();
});

test("the tray menu works with the keyboard", async ({ app: { menu, saved } }) => {
  const item = (name) => menu.getByText(name, { exact: true });
  // Its page may still be loading.
  await expect(async () => {
    await menu.keyboard.press("Home");
    await expect(item("Open Exile Armoury")).toBeFocused({ timeout: 500 });
  }).toPass();
  await menu.keyboard.press("End");
  await expect(item("Exit")).toBeFocused();
  await menu.keyboard.press("ArrowDown"); // back to the start
  for (let i = 0; i < 3; i++) await menu.keyboard.press("ArrowDown");
  await expect(item("App")).toBeFocused();
  await menu.keyboard.press("Enter");
  await expect.poll(saved).toMatchObject({ mode: "window" });
});
