// These use the real mouse and keyboard, so they have a command of their own: `npm run test:focus`.
import { copy, expect, test } from "./app.mjs";
import { desktop, middleOf, movePointer, pointer } from "./desktop.mjs";
import { ring } from "./items.mjs";

const [MAIN, OVERLAY, MENU] = ["Exile Armoury", "Exile Armoury popup", "Exile Armoury menu"];

test.use({ settings: { league: "Test League", startMinimized: false } });

let before;
test.beforeAll(() => {
  before = pointer();
});
test.afterAll(() => {
  movePointer(before);
});

/** Clicks the window's title bar, so that it is the one with the keyboard. It stands in for the game. */
async function useMain(windows) {
  await expect.poll(() => windows.isShown(MAIN)).toBe(true);
  windows.click(MAIN, 200, 20);
  await expect.poll(() => windows.hasKeyboard(MAIN)).toBe(true);
}

test("the overlay leaves the keyboard alone, and Esc closes it", async ({ app: { overlay, pid } }) => {
  const windows = desktop(pid);
  await useMain(windows);
  copy(ring);
  await expect.poll(() => windows.isShown(OVERLAY)).toBe(true);
  await expect(overlay.locator(".report")).toBeVisible();
  expect(windows.hasKeyboard(MAIN)).toBe(true);
  windows.pressEsc(MAIN);
  await expect.poll(() => windows.isShown(OVERLAY)).toBe(false);
});

test("typing in the overlay takes the keyboard, then gives it back", async ({ app: { overlay, pid } }) => {
  const windows = desktop(pid);
  await useMain(windows);
  copy(ring);
  await expect.poll(() => windows.isShown(OVERLAY)).toBe(true);
  const box = overlay.getByLabel(/^Minimum: /).first();
  windows.click(OVERLAY, ...(await middleOf(box)));
  await expect(box).toBeFocused();
  await expect.poll(() => windows.hasKeyboard(OVERLAY)).toBe(true);
  windows.pressEnter(OVERLAY);
  await expect.poll(() => windows.hasKeyboard(MAIN)).toBe(true);
});

test("the tray menu opens the window with the keyboard, and changes settings", async ({ app }) => {
  const { main, menu, pid, saved } = app;
  const windows = desktop(pid);
  await useMain(windows);
  // What a right-click on the tray icon does.
  const open = async () => {
    await menu.evaluate(() =>
      window.__TAURI_INTERNALS__.invoke("plugin:event|emit_to", {
        target: { kind: "AnyLabel", label: "menu" },
        event: "open-menu",
      }),
    );
    await expect.poll(() => windows.isShown(MENU)).toBe(true);
  };
  const choose = async (name) => {
    windows.click(MENU, ...(await middleOf(menu.getByText(name, { exact: true }))));
    await expect.poll(() => windows.isShown(MENU)).toBe(false);
  };
  await main.getByRole("button", { name: "Close" }).click();
  await expect.poll(() => windows.isShown(MAIN)).toBe(false);
  await open();
  await choose("Open Exile Armoury");
  await expect.poll(() => windows.isShown(MAIN)).toBe(true);
  await expect.poll(() => windows.hasKeyboard(MAIN)).toBe(true);
  await open();
  await choose("App");
  await expect.poll(saved).toMatchObject({ mode: "window" });
});
