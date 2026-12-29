// The window opens where it was left. The monitors it can be on are tested in src-tauri/src/placement.rs.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./app.mjs";
import { desktop } from "./desktop.mjs";

const MAIN = "Exile Armoury";
const left = { x: 60, y: 50, width: 500, height: 450, maximized: false };
/** Rounded like `place` in desktop.mjs. */
const placeOf = ({ x, y, width, height }) => [x, y, width, height].map((n) => Math.round(n * 100) / 100);
const read = (folder) => {
  const file = join(folder, "window.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
};

test("where the window is left is saved", async ({ app: { menu, folder, pid } }) => {
  const windows = desktop(pid);
  const [x, y] = windows.place(MAIN);
  expect(x).toBeGreaterThan(0); // in the middle of the main monitor
  expect(y).toBeGreaterThanOrEqual(0); // at the top of a small one, such as GitHub's
  windows.move(MAIN, 40, 30, 640, 520);
  const place = windows.place(MAIN);
  expect(place[0]).toBeLessThan(60);
  await expect.poll(() => read(folder) && placeOf(read(folder))).toEqual(place);
  expect(read(folder).maximized).toBe(false);

  // Also when the app is closed right after.
  windows.move(MAIN, 90, 80, 600, 500);
  const last = windows.place(MAIN);
  expect(last).not.toEqual(place);
  await menu
    .getByText("Exit")
    .evaluate((node) => node.click())
    .catch(() => {}); // the page goes with it
  await expect.poll(() => placeOf(read(folder)), { intervals: [50] }).toEqual(last);
});

test.describe("after a restart", () => {
  test.use({ files: { "window.json": JSON.stringify(left) } });
  test("the window is where it was left", async ({ app: { folder, pid } }) => {
    expect(desktop(pid).place(MAIN)).toEqual(placeOf(left));
    await new Promise((later) => setTimeout(later, 1000)); // longer than it waits to save
    expect(read(folder)).toEqual(left);
  });
});

test.describe("after it was left maximized", () => {
  test.use({ files: { "window.json": JSON.stringify({ ...left, maximized: true }) } });
  test("the window is maximized once it is opened", async ({ app: { menu, folder, pid } }) => {
    const windows = desktop(pid);
    expect(windows.isShown(MAIN)).toBe(false);
    await menu.getByText("Open Exile Armoury").evaluate((node) => node.click());
    await expect.poll(() => windows.isShown(MAIN)).toBe(true);
    expect(windows.isMaximized(MAIN)).toBe(true);
    await new Promise((later) => setTimeout(later, 1000));
    expect(read(folder)).toEqual({ ...left, maximized: true }); // still knows its smaller size
  });
});

test.describe("after its monitor was removed", () => {
  test.use({ files: { "window.json": JSON.stringify({ ...left, x: -30000, y: -30000 }) } });
  test("the window opens on one that is left", async ({ app: { pid } }) => {
    const [x, y, width, height] = desktop(pid).place(MAIN);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeGreaterThanOrEqual(0);
    expect([width, height]).toEqual([left.width, left.height]);
  });
});

test.describe("with a damaged file", () => {
  test.use({ files: { "window.json": '{"x":' } });
  test("the window opens as if for the first time", async ({ app: { pid } }) => {
    expect(desktop(pid).place(MAIN)[0]).toBeGreaterThan(0);
  });
});
