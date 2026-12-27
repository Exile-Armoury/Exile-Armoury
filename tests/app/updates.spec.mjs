import { expect, test } from "./app.mjs";

test("an update that isn't signed for its file is refused", async ({ app: { main, tab }, sites }) => {
  sites.answers.update = "99.0.0";
  await tab("settings");
  const status = main.locator("#update-status");
  await main.locator("#check-now").click();
  await expect(status).toContainText("(99.0.0 is available)");
  expect(sites.requests).not.toContain("/setup.exe"); // nothing is downloaded without a click
  await main.getByRole("button", { name: "Install and Restart" }).click();
  await expect(status).toContainText("Unable to install the update: ");
  expect(sites.requests).toContain("/setup.exe");
  await expect(main.getByRole("button", { name: "Install and Restart" })).toBeEnabled();
});

test("an older version is not an update", async ({ app: { main, tab }, sites }) => {
  sites.answers.update = "0.0.1";
  await tab("settings");
  await main.locator("#check-now").click();
  await expect(main.locator("#update-status")).toContainText("(latest version)");
  await expect(main.locator("#install-update")).toBeHidden();
});

test.describe("with automatic checks", () => {
  test.use({ settings: { checkUpdates: true } });

  test("a failed check says nothing until the player asks", async ({ app: { main, tab }, sites }) => {
    await expect.poll(() => sites.requests).toContain("/latest.json");
    await tab("settings");
    const status = main.locator("#update-status");
    await expect(status).not.toContainText("Unable");
    await main.locator("#check-now").click();
    await expect(status).toContainText("Unable to check for updates: ");
  });
});
