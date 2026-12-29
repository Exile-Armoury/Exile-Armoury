import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { open } from "@tauri-apps/plugin-dialog";
import { forgetRemoved, loadGear } from "./gear";
import {
  addReport,
  type Logged,
  loadHistory,
  setOptions,
  setPicked,
  setPrices,
  setView,
  startHistory,
} from "./history";
import { slotLabel } from "./item";
import { explainKeywords } from "./keywords";
import { $, attempt, isMac, say } from "./page";
import { hasPrice, type Listings } from "./prices";
import { timeAgo } from "./time";

interface Settings {
  dataFolder: string | null;
  mode: "popup" | "both" | "window";
  compare: boolean;
  priceCheck: boolean;
  textSize: "small" | "medium" | "large";
  theme: "system" | "light" | "dark";
  league: string;
  listings: Listings;
  /** "tier", "any" or a percentage. */
  lowestRoll: string;
  account: string;
  checkUpdates: boolean;
  /** The same as Start with Windows until the user changes it. */
  startMinimized: boolean | null;
  /** "tiles" or "list". */
  historyView: string;
}
interface Status {
  settings: Settings;
  dataFolderOk: boolean;
  dataFolder: string;
  characters: { id: string; name: string }[];
  /** The id of the one being played. */
  character: string | null;
  gameActive: boolean;
  buildSummary: string | null;
  buildError: string | null;
  /** Milliseconds since 1970. */
  buildSaved: number;
  /** Changed in the app since the build was imported. */
  changedSlots: string[];
  isNew: boolean;
  version: string;
  update: string | null;
}

const gear = $("#gear");
const importMessage = $("#import-message");
const textSize = $<HTMLSelectElement>("#text-size");
const theme = $<HTMLSelectElement>("#theme");
const systemLight = matchMedia("(prefers-color-scheme: light)");
const autostart = $<HTMLInputElement>("#autostart");
const startMinimized = $<HTMLInputElement>("#start-minimized");
const checkUpdates = $<HTMLInputElement>("#check-updates");
const mode = $<HTMLSelectElement>("#mode");
const compare = $<HTMLInputElement>("#compare");
const prices = $<HTMLInputElement>("#price-check");
const league = $<HTMLSelectElement>("#league");
const listings = $<HTMLSelectElement>("#listings");
const lowestRoll = $<HTMLSelectElement>("#lowest-roll");
const account = $<HTMLInputElement>("#account");
const character = $<HTMLSelectElement>("#character");

let settings: Settings;

function showTab(name: string) {
  for (const section of document.querySelectorAll<HTMLElement>("main > section")) {
    section.hidden = section.id !== name;
  }
  for (const button of document.querySelectorAll<HTMLElement>("nav button")) {
    button.setAttribute("aria-current", String(button.dataset.tab === name));
  }
  say("");
  if (name === "gear") void attempt(loadGear);
  if (name === "settings" && settings?.priceCheck) {
    void attempt(loadLeagues);
    updatePriceTime();
  }
}

/** Selects the saved league. Adds it if the list isn't loaded, or no longer has it. */
function showLeague() {
  if (![...league.options].some((option) => option.value === settings.league)) {
    league.append(new Option(settings.league));
  }
  league.value = settings.league;
}

/** Gets the leagues from the trade site, the first time Settings is opened. */
async function loadLeagues() {
  if (league.options.length > 2) return;
  const names = await invoke<string[]>("get_leagues");
  league.length = 0; // removes the options, but not the button
  league.append(new Option("Choose a League", ""), ...names.map((name) => new Option(name)));
  showLeague();
}

const priceTime = $("#price-time");

/** Such as "Dec 25, 5:36 PM (2 hours ago)", in the player's own time zone. */
function timeAndAge(time: string) {
  const shown = new Date(time).toLocaleString("en", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
  return `${shown} (${timeAgo(time)})`;
}

/** Says when the prices were collected. Without a league there are none. */
function updatePriceTime() {
  const { league, priceCheck } = settings;
  const on = priceCheck && !!league;
  if (!on) {
    say("", false, priceTime);
    return;
  }
  void attempt(async () => {
    const time = await invoke<string>("price_time");
    if (league === settings.league && settings.priceCheck)
      say(`poe.ninja prices updated ${timeAndAge(time)}`, false, priceTime); // or changed while waiting
  }, priceTime);
}
setInterval(() => {
  if (settings && !$("#settings").hidden) updatePriceTime();
}, 60_000);

/** Without the overlay, an item's price shows in History. */
function onCopied(logged: Logged) {
  const { mode, compare, priceCheck, league } = settings;
  const showsPrice = mode === "window" && !!league && priceCheck && hasPrice(logged.report);
  // The window has just come up to show this item.
  const isShownHere = mode !== "popup" && (compare || priceCheck);
  addReport(logged, isShownHere, showsPrice);
  if (isShownHere) showTab("history");
}

startHistory(
  (historyView) => attempt(() => save({ historyView })),
  () => {
    showTab("settings");
    league.focus();
    say("Select a league to check prices.");
  },
);
explainKeywords();

function describeBuild(status: Status) {
  if (status.buildError) return status.buildError;
  if (!status.buildSummary) return "None";
  const date = new Date(status.buildSaved).toLocaleDateString(undefined, { dateStyle: "medium" });
  const changes = status.changedSlots.map(slotLabel);
  const since = changes.length ? ` Changed since: ${changes.join(", ")}.` : "";
  return `${status.buildSummary}, ${date}.${since}`;
}

/** The list's last option. No character can have this name. */
const NEW = ":new";
/** Asks for a new character's name. Hidden until it is needed. */
const addForm = $("#add-character");
const newCharacter = $<HTMLInputElement>("#new-character");
const addButton = $<HTMLButtonElement>("#add-character button[type=submit]");
const addMessage = $("#add-message");

function askName(ask: boolean) {
  addForm.hidden = !ask;
  $("#import").hidden = ask; // it would import to the old one
  newCharacter.value = "";
  addButton.disabled = true;
  say("", false, addMessage);
  if (ask) newCharacter.focus();
}

/** The character shown last, to notice a switch. Undefined until the first one is known. */
let playing: string | null | undefined;

function showCharacters({ characters, character: id }: Status) {
  character.length = 0; // removes the options, but not the button
  character.append(...characters.map((c) => new Option(c.name, c.id)), new Option("New Character…", NEW));
  character.value = addForm.hidden ? (id ?? "") : NEW;
  $("#character-row").hidden = !characters.length;
  if (id !== playing) forgetRemoved();
  playing = id;
}

function applyAppearance() {
  const system = systemLight.matches ? "light" : "dark";
  document.documentElement.dataset.textSize = settings.textSize;
  document.documentElement.dataset.theme = settings.theme === "system" ? system : settings.theme;
}

function showWatching(gameActive: boolean) {
  const watching = $("#watching");
  watching.textContent = gameActive ? "Ready" : "Waiting for Path of Exile 2";
  watching.className = gameActive ? "good" : "muted";
}

/** How many changes there were, and how many are still being saved. */
let changes = 0;
let saving = 0;

async function refresh() {
  const before = changes;
  const status = await invoke<Status>("get_status");
  // Read before a newer change, it would put that control back. Saving the change refreshes again.
  if (saving || changes !== before) return status;
  settings = status.settings;
  applyAppearance();
  setView(settings.historyView);
  setOptions(settings);
  showWatching(status.gameActive);
  $("#no-folder").hidden = status.dataFolderOk;
  $("#open-folder").hidden = !status.dataFolderOk;
  $("#folder").textContent = status.dataFolder;
  showCharacters(status);
  const build = $("#build");
  build.textContent = describeBuild(status);
  build.className = status.buildError ? "bad" : "muted";
  if (!gear.hidden) await loadGear();
  textSize.value = settings.textSize;
  theme.value = settings.theme;
  mode.value = settings.mode;
  compare.checked = settings.compare;
  prices.checked = settings.priceCheck;
  $("#nothing-on").hidden = settings.compare || settings.priceCheck;
  for (const control of [league, listings, lowestRoll, account]) control.disabled = !settings.priceCheck;
  checkUpdates.checked = settings.checkUpdates;
  showLeague();
  if (!$("#settings").hidden) updatePriceTime();
  listings.value = settings.listings;
  lowestRoll.value = settings.lowestRoll;
  account.value = settings.account;
  ({ version, update: available } = status);
  showUpdate();
  autostart.checked = await isEnabled();
  startMinimized.checked = settings.startMinimized ?? autostart.checked;
  return status;
}

async function save(change: Partial<Settings>) {
  changes++;
  saving++;
  try {
    settings = { ...settings, ...change }; // so another change right after keeps this one
    await invoke("save_settings", { settings });
    say(""); // the control shows the change
  } finally {
    saving--;
    await refresh(); // put the controls back if it was refused
  }
}

for (const button of document.querySelectorAll<HTMLElement>("nav button")) {
  button.addEventListener("click", () => showTab(button.dataset.tab!));
}
mode.addEventListener("change", () => attempt(() => save({ mode: mode.value as Settings["mode"] })));
compare.addEventListener("change", () => attempt(() => save({ compare: compare.checked })));
prices.addEventListener("change", () =>
  attempt(async () => {
    await save({ priceCheck: prices.checked });
    if (!settings.priceCheck) return;
    if (!settings.league) say("Select a league.");
    await loadLeagues();
  }),
);
listings.addEventListener("change", () => attempt(() => save({ listings: listings.value as Listings })));
lowestRoll.addEventListener("change", () => attempt(() => save({ lowestRoll: lowestRoll.value })));
account.addEventListener("change", () => attempt(() => save({ account: account.value.trim() })));
league.addEventListener("change", () => attempt(() => save({ league: league.value })));
textSize.addEventListener("change", () => attempt(() => save({ textSize: textSize.value as Settings["textSize"] })));
theme.addEventListener("change", () => attempt(() => save({ theme: theme.value as Settings["theme"] })));
systemLight.addEventListener("change", applyAppearance);
autostart.addEventListener("change", () =>
  attempt(async () => {
    await (autostart.checked ? enable() : disable());
    await save({ startMinimized: null }); // on or off with it
  }),
);
startMinimized.addEventListener("change", () => attempt(() => save({ startMinimized: startMinimized.checked })));
$("#choose-folder").addEventListener("click", () =>
  attempt(async () => {
    const folder = await open({ directory: true, title: "Choose your data folder" });
    if (!folder) return;
    await invoke("choose_folder", { folder });
    await refresh();
    say("");
  }),
);

$("#open-folder").addEventListener("click", () => attempt(() => invoke("open_data_folder")));

character.addEventListener("change", () =>
  attempt(async () => {
    askName(character.value === NEW);
    if (character.value === NEW) return;
    const { text } = character.selectedOptions[0];
    try {
      await invoke("choose_character", { id: character.value });
    } finally {
      await refresh(); // put the list back if it was refused
    }
    say(`Switched to ${text}.`);
  }),
);
newCharacter.addEventListener("input", () => {
  addButton.disabled = !newCharacter.value.trim();
  say("", false, addMessage);
});
$("#cancel-character").addEventListener("click", () => {
  askName(false);
  void attempt(async () => void (await refresh())); // puts the list back
});
addForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void attempt(async () => {
    const name = newCharacter.value.trim();
    await invoke("add_character", { name });
    askName(false);
    await refresh();
    say(`${name} added. Import a build for this character.`, false, importMessage);
  }, addMessage);
});

const code = $<HTMLInputElement>("#code");
const codeStatus = $("#code-status");
const importButton = $<HTMLButtonElement>("#import button");
let checks = 0;

/** Says whether what's in the box can be imported, and only then allows it. */
async function checkCode() {
  const check = ++checks; // an older answer may arrive after a newer one
  importButton.disabled = true;
  say("", false, importMessage);
  if (!code.value.trim()) {
    codeStatus.hidden = true;
    return;
  }
  let text: string;
  let valid = true;
  try {
    text = `✓ Valid: ${await invoke<string>("check_import", { text: code.value })}`;
  } catch (error) {
    text = `✕ Invalid: ${error}`;
    valid = false;
  }
  if (check !== checks) return;
  codeStatus.textContent = text;
  codeStatus.className = valid ? "good" : "bad";
  codeStatus.hidden = false;
  importButton.disabled = !valid;
}
code.addEventListener("input", () => void checkCode());
// Right-click pastes, like in Path of Building 2.
code.addEventListener("contextmenu", (event) => {
  event.preventDefault();
  void attempt(async () => {
    code.value = (await invoke<string>("read_clipboard")).trim();
    code.focus();
    await checkCode();
  }, importMessage);
});
$("#import").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (importButton.disabled) return;
  importButton.disabled = true;
  say("");
  say("Importing…", false, importMessage);
  await attempt(async () => {
    await invoke("import_build", { text: code.value });
    code.value = "";
    await checkCode();
    await refresh();
    say("Build imported. Your gear is in the Gear tab.", false, importMessage);
  }, importMessage);
  importButton.disabled = !code.value; // a failed download can be tried again
});

const checkButton = $<HTMLButtonElement>("#check-now");
const install = $<HTMLButtonElement>("#install-update");
const updateStatus = $("#update-status");
/** Checking is often too quick to see, so its progress shows for at least this long. */
const SHOW_PROGRESS = 900;
let updating = false;
let version = "";
let available: string | null = null;

/** Offers the update, if there is one. A dot on the Settings tab shows it from the other tabs. */
function showUpdate(checked = false) {
  const tab = $('[data-tab="settings"]');
  tab.classList.toggle("dot", !!available);
  tab.title = available ? "An update is available" : "";
  if (updating) return;
  checkButton.hidden = !!available;
  install.hidden = !available;
  const note = available ? ` (${available} is available)` : checked ? " (latest version)" : "";
  say(version + note, false, updateStatus);
}

/** Runs one step of an update. Its progress shows inside the button, so nothing around it moves. */
async function updateStep(button: HTMLButtonElement, doing: string, step: () => Promise<void>) {
  if (updating) return;
  const label = button.textContent;
  updating = button.disabled = true;
  button.classList.add("busy");
  button.textContent = doing;
  const shown = new Promise((resolve) => setTimeout(resolve, SHOW_PROGRESS));
  let problem = "";
  try {
    await step();
  } catch (error) {
    problem = String(error);
  }
  await shown;
  updating = button.disabled = false;
  button.classList.remove("busy");
  button.style.removeProperty("--done");
  button.textContent = label;
  showUpdate(true);
  if (problem) say(problem, true, updateStatus);
}

const checkNow = () =>
  updateStep(checkButton, "Checking…", async () => {
    available = await invoke<string | null>("check_for_update");
  });
checkButton.addEventListener("click", checkNow);
checkUpdates.addEventListener("change", () => attempt(() => save({ checkUpdates: checkUpdates.checked })));
install.addEventListener(
  "click",
  () => updateStep(install, "Downloading…", () => invoke("install_update")), // the app closes if this works
);
const showLicenses = $("#show-licenses");
showLicenses.addEventListener("click", () =>
  attempt(async () => {
    const licenses = $("#licenses");
    if (!licenses.textContent) licenses.textContent = await (await fetch("/licenses.txt")).text();
    licenses.hidden = !licenses.hidden;
    showLicenses.ariaExpanded = String(!licenses.hidden);
    if (!licenses.hidden) licenses.scrollIntoView();
  }),
);

/** In Windows the title bar is part of the page. It follows Microsoft's guidance for custom ones. */
function startTitleBar() {
  const pressTitle = (button: string) => void invoke("title_button", { button });
  for (const button of document.querySelectorAll<HTMLElement>("[data-press]")) {
    button.addEventListener("click", () => pressTitle(button.dataset.press!));
  }
  // Like every window's icon: one click opens the window's menu, two close it.
  let iconClick = 0;
  $("#app-icon").addEventListener("click", ({ detail }) => {
    clearTimeout(iconClick);
    if (detail > 1) pressTitle("close");
    else iconClick = setTimeout(() => pressTitle("menu"), 300);
  });
  const maximize = $('[data-press="maximize"]');
  async function placeMaximize() {
    const { x, y, width, height } = maximize.getBoundingClientRect();
    const maximized = await invoke<boolean>("place_maximize_button", { x, y, width, height });
    maximize.textContent = maximized ? "\uE923" : "\uE922";
    maximize.title = maximize.ariaLabel = maximized ? "Restore" : "Maximize";
  }
  addEventListener("resize", () => void placeMaximize());
  void placeMaximize();
  // An invisible window over the button gets the pointer instead, for snap layouts.
  void self.listen<string>("maximize-state", ({ payload }) => (maximize.dataset.state = payload));
}

const self = getCurrentWebviewWindow();
if (isMac) {
  document.documentElement.dataset.system = "mac";
  $("#titlebar").remove(); // its window has the system's own
  for (const text of document.querySelectorAll<HTMLElement>("[data-mac]")) text.textContent = text.dataset.mac!;
} else startTitleBar();
// The window's own focus: it can be in front without its page having the keyboard.
void self.onFocusChanged(({ payload }) => {
  document.body.classList.toggle("inactive", !payload);
});
void self.listen("check-updates", () => {
  showTab("settings");
  $("#update").scrollIntoView({ block: "center" });
  void checkNow();
});
void self.listen<number>("update-progress", ({ payload }) => {
  install.style.setProperty("--done", `${payload}%`);
  install.textContent = payload < 100 ? `Downloading… ${payload}%` : "Installing…";
});
void self.listen<Logged>("report", ({ payload }) => onCopied(payload));
void self.listen<Omit<Logged, "report">>("priced", ({ payload: { id, prices } }) => setPrices(id, prices));
void self.listen<Logged>("picked", ({ payload }) => setPicked(payload));
void self.listen<boolean>("game-active", ({ payload }) => showWatching(payload));
void self.listen("settings-changed", () => attempt(async () => void (await refresh())));

showTab("history");
void attempt(async () => {
  const status = await refresh();
  if (!status.dataFolderOk) {
    showTab("settings");
    say("Data folder not found.", true);
  } else if (status.isNew) {
    showTab("settings");
    say("Import a build to begin.");
  }
  await loadHistory();
});
