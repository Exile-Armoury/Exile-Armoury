// Runs the real app on a Mac. Playwright can't reach a Mac app's pages, so this only does what a player can: it
// copies, presses keys and clicks, and looks at the windows and saved files. It takes over the screen, so it has a
// command of its own: `npm run test:mac`.

import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test as base, expect } from "@playwright/test";
import { ring } from "./items.mjs";
import { startSites } from "./sites.mjs";

const program = join(process.env.CARGO_TARGET_DIR ?? "src-tauri/target", "debug", "exile-armoury");
/** The levels macOS gives an ordinary window and the overlay. */
const [WINDOW, OVERLAY] = [0, 101];
const [F, W, ENTER, ESC] = [3, 13, 36, 53];

const copy = (text) => execFileSync("pbcopy", { input: text.replaceAll("\n", "\r\n") });
/** To look at when a test fails, or the interface changes. */
const picture = (name) => execFileSync("screencapture", ["-x", test.info().outputPath(`${name}.png`)]);
const moment = () => new Promise((later) => setTimeout(later, 500));

const test = base.extend({
  settings: [{}, { option: true }],
  /** Where the window was left, if it was. */
  left: [null, { option: true }],

  desktop: [
    async ({}, use) => {
      const folder = mkdtempSync(join(tmpdir(), "exile-armoury-desktop-"));
      const file = join(folder, "desktop");
      execFileSync("swiftc", ["tests/app/mac.swift", "-o", file], { stdio: "inherit" });
      const run = (...what) => execFileSync(file, what.map(String), { encoding: "utf8" }).trim();
      await use({ file, run });
      rmSync(folder, { recursive: true, force: true });
    },
    { scope: "worker", timeout: 180_000 },
  ],

  app: async ({ settings, left, desktop }, use) => {
    if (!existsSync(program)) throw new Error(`Build the app first: npm run build:test (no ${program})`);
    const sites = await startSites();
    const folder = mkdtempSync(join(tmpdir(), "exile-armoury-test-"));
    writeFileSync(join(folder, "settings.json"), JSON.stringify({ checkUpdates: false, ...settings }));
    const place = join(folder, "window.json");
    if (left) writeFileSync(place, JSON.stringify(left));
    const env = {
      ...process.env,
      EXILE_ARMOURY_CONFIG: folder,
      EXILE_ARMOURY_ANY_WINDOW: "1",
      EXILE_ARMOURY_SITES: sites.address,
    };
    const running = spawn(program, [], { env, stdio: ["ignore", "ignore", "inherit"] });
    const closed = new Promise((resolve) => running.once("exit", resolve));
    const history = join(folder, "history.json");
    try {
      // It saves this once it has started. A copy made before that isn't noticed.
      await expect.poll(() => existsSync(place), { timeout: 20_000 }).toBe(true);
      await use({
        /** One of its windows, if it is on screen. */
        shown: (layer) => JSON.parse(desktop.run("windows", running.pid)).find((each) => each.layer === layer),
        copied: () => (existsSync(history) ? readFileSync(history, "utf8") : ""),
        place: () => (existsSync(place) ? JSON.parse(readFileSync(place, "utf8")) : null),
        isRunning: () => running.exitCode === null,
      });
    } finally {
      running.kill();
      await closed;
      await sites.stop();
      rmSync(folder, { recursive: true, force: true });
    }
  },

  /** What the stand-in for the game says happened to it. */
  game: async ({ desktop }, use) => {
    const running = spawn(desktop.file, ["game"], { stdio: ["ignore", "pipe", "inherit"] });
    const closed = new Promise((resolve) => running.once("exit", resolve));
    const said = [];
    running.stdout.on("data", (text) => said.push(...String(text).trim().split("\n")));
    await expect.poll(() => said, { timeout: 20_000 }).toContain("ready");
    await moment(); // the screen is still moving
    said.length = 0;
    await use(said);
    running.kill();
    await closed;
  },
});

test.describe("the window", () => {
  test.use({ settings: { mode: "window", startMinimized: false } });

  test("opens, and a copied item is read", async ({ app }) => {
    await expect.poll(() => app.shown(WINDOW), { timeout: 20_000 }).toBeTruthy();
    await moment();
    picture("settings");
    copy(ring);
    await expect.poll(app.copied).toContain("Test Loop");
    await moment();
    picture("history");
    expect(app.isRunning()).toBe(true);
  });

  test("leaves nothing behind when it is closed in full screen", async ({ app, desktop }) => {
    await expect.poll(() => app.shown(WINDOW), { timeout: 20_000 }).toBeTruthy();
    await moment();
    desktop.run("press", F, "command", "control");
    await expect.poll(() => desktop.run("shows-desktop"), { timeout: 10_000 }).toBe("false");
    await moment();
    await moment(); // the screen is still moving
    desktop.run("press", W, "command");
    await expect.poll(() => app.shown(WINDOW), { timeout: 10_000 }).toBeFalsy();
    picture("closed");
    expect(desktop.run("shows-desktop")).toBe("true");
    expect(app.isRunning()).toBe(true);
  });
});

test.describe("the clipboard", () => {
  test.use({ settings: { mode: "window", startMinimized: true, compare: false, priceCheck: false } });

  test("is read once a slow copy is complete", async ({ app, desktop }) => {
    for (const [i, name] of [..."ABCDEFGHIJKL"].entries()) {
      const input = ring.replace("Test Loop", `Slow Loop ${name}`).replaceAll("\n", "\r\n");
      execFileSync(desktop.file, ["copy-slowly", i % 2 ? "30" : "400"], { input });
      await expect.poll(app.copied, { timeout: 2000 }).toContain(`Slow Loop ${name}`);
    }
  });
});

test.describe("the window after a restart", () => {
  const left = { x: 120, y: 90, width: 520, height: 460, maximized: false };
  test.use({ settings: { mode: "window", startMinimized: false }, left });

  test("is where it was left", async ({ app }) => {
    await expect.poll(() => app.shown(WINDOW), { timeout: 20_000 }).toBeTruthy();
    const { x, y, width, height } = app.shown(WINDOW);
    expect({ x, y, width, height, maximized: false }).toEqual(left);
    await new Promise((later) => setTimeout(later, 1000)); // longer than it waits to save
    expect(app.place()).toEqual(left);
  });
});

test.describe("the overlay", () => {
  test.use({ settings: { mode: "popup", startMinimized: true, league: "Test League" } });

  test("shows over a full screen game, which keeps the keyboard", async ({ app, desktop, game }) => {
    expect(desktop.run("can-press"), "macOS lets this test press keys").toBe("true");
    desktop.run("move", 300, 300);
    copy(ring);
    await expect.poll(() => app.shown(OVERLAY)).toBeTruthy();
    await moment();
    picture("overlay");
    expect(game).toEqual([]); // it is still the active app

    desktop.run("press", W);
    await expect.poll(() => game).toContain(`key ${W}`);
    // Clicking the overlay stays in the game too.
    game.length = 0;
    const { x, y } = app.shown(OVERLAY);
    desktop.run("click", x + 40, y + 20);
    await moment();
    expect(app.shown(OVERLAY)).toBeTruthy();
    desktop.run("press", W);
    await expect.poll(() => game).toEqual([`key ${W}`]);

    // Esc only closes the overlay. The game gets the next one.
    desktop.run("press", ESC);
    await expect.poll(() => app.shown(OVERLAY)).toBeFalsy();
    await moment();
    expect(game).toEqual([`key ${W}`]);
    desktop.run("press", ESC);
    await expect.poll(() => game).toEqual([`key ${W}`, `key ${ESC}`]);
  });

  test("takes the keyboard only to type", async ({ app, desktop, game }) => {
    test.setTimeout(90_000);
    desktop.run("move", 300, 300);
    copy(ring);
    await expect.poll(() => app.shown(OVERLAY)).toBeTruthy();
    await moment();
    const { x, y, width, height } = app.shown(OVERLAY);
    /** Whether a key reaches the game. */
    const plays = async () => {
      game.length = 0;
      desktop.run("press", W);
      await moment();
      return game.includes(`key ${W}`);
    };
    // Clicks down the column of minimums, until one is on a box.
    let typing = false;
    for (let down = 100; down < height - 60 && !typing; down += 14) {
      desktop.run("click", x + width - 141, y + down);
      typing = !(await plays());
    }
    picture("typing");
    expect(typing).toBe(true);
    expect(app.shown(OVERLAY)).toBeTruthy();
    desktop.run("press", ENTER);
    await moment();
    expect(await plays()).toBe(true);
    expect(game).not.toContain("inactive");
  });

  test("closes on a click somewhere else", async ({ app, desktop, game }) => {
    desktop.run("move", 300, 300);
    copy(ring);
    await expect.poll(() => app.shown(OVERLAY)).toBeTruthy();
    await moment();
    desktop.run("click", 20, 300);
    await expect.poll(() => app.shown(OVERLAY)).toBeFalsy();
    expect(game).toEqual([]);
  });
});

test.describe("the overlay without prices", () => {
  test.use({ settings: { mode: "popup", startMinimized: true } });

  test("explains the keyword under the pointer while the game has the keyboard", async ({ app, desktop, game }) => {
    test.setTimeout(60_000);
    desktop.run("move", 300, 300);
    // This keyword's explanation is much taller than the overlay, which has to grow for it.
    copy(ring.replace("+92 to maximum Life\n+32% to Fire Resistance", "15% increased Stun Buildup"));
    await expect.poll(() => app.shown(OVERLAY)).toBeTruthy();
    await moment();
    const { x, y, height } = app.shown(OVERLAY);
    let grew = false;
    for (let down = 60; down < height && !grew; down += 10) {
      desktop.run("move", x + 240, y + down);
      await moment();
      grew = app.shown(OVERLAY).height > height + 100;
    }
    picture("keyword");
    expect(grew).toBe(true);
    expect(game).toEqual([]);
  });
});
