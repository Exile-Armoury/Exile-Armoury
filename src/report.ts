import { el } from "./dom";
import {
  itemDetails,
  itemHead,
  type Rarity,
  type ShownItem,
  sectionHeading,
  slotLabel,
  splitName,
  titleCase,
} from "./item";
import { keyWordText } from "./keywords";
import type { Market, Search } from "./prices";

// Mirrors the Rust types in src-tauri/core/src/compare.rs.
interface Comparison {
  slot: string;
  name: string;
  rarity: Rarity;
  verdict: string;
  /** Why it is risky. */
  reasons: string[];
  changes: { stat: string; amount: string; note: string; kind: string }[];
  /** Modifiers on the worn item only, that have no effect on the verdict. */
  lost: string[];
}
export interface Report extends ShownItem {
  verdict: string;
  slots: string[];
  comparisons: Comparison[];
  lines: { text: string; kind: string }[];
  /** How to look for its price, if it can be searched for. */
  search: Search | null;
  /** Currency and uniques have a going price on poe.ninja. */
  market: Market | null;
  text: string;
}

const verdictText = (verdict: string) => titleCase(verdict.replaceAll("-", " "));

type Change = Comparison["changes"][number];
const isBetter = ({ kind }: Change) => kind === "good";
const isCapped = ({ note }: Change) => note.endsWith("capped") && !note.endsWith("uncapped");

function warning(text: string, className = "") {
  const line = keyWordText(text, className);
  line.prepend(el("span", "warn", "⚠ "));
  return line;
}

/** What would change, worst first: the stat, then your total or a note, then by how much. */
function comparisonTable(comparison: Comparison, brief: boolean, slots: number, only: boolean) {
  const { slot, name, rarity, verdict, reasons, changes, lost } = comparison;
  const table = el("div", "table");
  const worn = el("div", "", `Compared With ${slots > 1 ? `${titleCase(slotLabel(slot))} - ` : ""}`);
  worn.append(el("span", `rarity ${rarity}`, splitName(name)[0]));
  // With two slots, says which one the item is better for.
  if (!only) worn.append(" ", el("b", `verdict-text ${verdict}`, verdictText(verdict)));
  table.append(sectionHeading(worn, "Total", "Change"));

  if (!only) table.append(...reasons.map((reason) => warning(reason, "wide")));

  const rows = (label: string, group: Change[]) => {
    for (const [i, { stat, amount, note, kind }] of group.entries()) {
      // "79% → 29%, uncapped" is already clear from the numbers.
      const total = note.includes("→") ? note.split(", ")[0] : note;
      table.append(
        i ? el("div", "kind") : el("div", "kind first", label),
        keyWordText(stat),
        el("div", "range", total),
        el("div", `amount ${kind}`, amount),
      );
    }
  };
  // Resistances that stay capped change nothing, so they share a line.
  const capped = changes.filter((change) => change.kind === "muted" && isCapped(change));
  rows("Worse", [...changes.filter(({ kind }) => kind === "warn"), ...changes.filter(({ kind }) => kind === "bad")]);
  rows("Better", changes.filter(isBetter));
  rows(
    "Other",
    changes.filter((change) => change.kind === "muted" && !isCapped(change)),
  );
  if (capped.length) {
    const totals = capped.map(({ stat, note }) => {
      const total = note.match(/→ (\S+%)/)?.[1];
      return stat.replace(" Resistance", "") + (total ? ` ${total}` : "");
    });
    table.append(el("div", "kind first", "Capped"), el("div", "rest muted", totals.join(", ")));
  }
  if (!changes.length) table.append(el("div", "wide", "No scored stats change."));
  if (lost.length && brief) {
    const count = lost.length === 1 ? "1 unscored modifier" : `${lost.length} unscored modifiers`;
    table.append(el("div", "rest muted", `Also loses ${count}. See History.`));
  } else if (lost.length) {
    table.append(sectionHeading("Also Loses (Not Scored)"), ...lost.map((text) => keyWordText(text, "rest")));
  }
  return table;
}

/** Why, and anything else worth knowing first. */
function noteRows({ lines, comparisons }: Report) {
  // With two slots, each has its own reasons.
  const reasons = comparisons.length === 1 ? comparisons[0].reasons : [];
  const rows = [
    ...reasons.map((reason) => warning(reason)),
    ...lines.map(({ text, kind }) => (kind === "warn" ? warning(text) : keyWordText(text, kind))),
  ];
  if (!rows.length) return [];
  const notes = el("div", "notes");
  notes.append(...rows);
  return [notes];
}

/** The most important thing to know, on one line: a warning, or else what changes the most. */
export function mainReason(report: Report) {
  const { comparisons, lines, verdict, mods } = report;
  const best = comparisons.find((comparison) => comparison.verdict === verdict);
  if (best?.reasons.length) return warning(best.reasons[0]);
  const warned = lines.find(({ kind }) => kind === "warn");
  if (warned) return warning(warned.text);
  const change = best?.changes.find(verdict === "skip" ? ({ kind }) => kind === "bad" : isBetter);
  if (change) {
    const line = keyWordText(change.stat);
    line.append(" ", el("span", change.kind, change.amount));
    return line;
  }
  if (lines.length) return keyWordText(lines[0].text);
  const own = mods.find(({ kind }) => !["rune", "enchant", "implicit"].includes(kind));
  return own && !best ? keyWordText(own.text) : null;
}

export const verdictLine = ({ verdict }: Report) => el("div", "verdict", verdictText(verdict));

/** An item's name and picture, with the verdict if there are comparisons. */
export const reportHead = (report: Report, compare: boolean, picture = true) =>
  itemHead(report, compare ? verdictLine(report) : undefined, picture);

/** What there is to say about an item. `brief` leaves out what can wait until you look at History. */
export function reportDetails(report: Report, compare: boolean, brief = false) {
  const { comparisons, slots } = report;
  // What can't be worn, such as a waystone, has its modifiers in its notes.
  if (!compare) return [...(slots.length ? [] : noteRows(report)), ...itemDetails(report)];
  return [
    ...noteRows(report),
    ...comparisons.map((c) => comparisonTable(c, brief, slots.length, comparisons.length === 1)),
    ...itemDetails(report),
  ];
}

/** The overlay's card. Without `picture` if the price check next to it has it. */
export function overlayCard(report: Report, compare: boolean, picture: boolean) {
  const card = el("article", compare ? `card report ${report.verdict}` : `card item ${report.rarity}`);
  card.append(reportHead(report, compare, picture), ...reportDetails(report, compare, true));
  return card;
}
