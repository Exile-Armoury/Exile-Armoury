// Keeps AGENTS.md short, and checks that it and docs/dev/ only name files and commands that exist.
// `npm run check` runs it.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const LONGEST = 10_000; // bytes. Assistants follow a long file less well.
const { scripts } = JSON.parse(readFileSync("package.json", "utf8"));
const tops = ["src", "src-tauri", "scripts", "docs", "tests", "service", ".github"];
const problems = [];

const size = readFileSync("AGENTS.md").length;
if (size > LONGEST) problems.push(`AGENTS.md is ${size} bytes, over ${LONGEST}. Move details to docs/dev/.`);

const files = ["AGENTS.md", ...readdirSync("docs/dev").map((name) => `docs/dev/${name}`)];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  const missing = (what) => problems.push(`${file} names ${what}, which doesn't exist.`);
  for (const [, link] of text.matchAll(/\]\((?!https?:|#)([^)#]+)[^)]*\)/g)) {
    if (!existsSync(join(dirname(file), link))) missing(link);
  }
  for (const [, code] of text.matchAll(/`([^`\n]+)`/g)) {
    const command = code.match(/^npm run (?!tauri )(\S+)/)?.[1];
    if (command && !scripts[command]) missing(code);
    const path = code.match(/^(?:node )?([\w.-]+\/[\w./-]*)/)?.[1];
    if (path && !code.includes("<name>") && tops.includes(path.split("/")[0]) && !existsSync(path)) missing(path);
  }
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`AGENTS.md is ${size} of ${LONGEST} bytes`);
