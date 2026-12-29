// Two steps of a release, for .github/workflows/release.yml:
//   node scripts/release.mjs notes <tag>            prints that version's part of the changelog
//   node scripts/release.mjs latest <tag> <folder>  checks the signed files there, and adds latest.json
import { createHash, createPublicKey, verify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** What installed copies download to update, by the name the updater has for each system. */
const UPDATES = {
  "windows-x86_64": "Exile-Armoury-setup.exe",
  "darwin-aarch64": "Exile-Armoury-mac.app.tar.gz",
};
const [step, tag, folder] = process.argv.slice(2);
const config = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
if (tag !== `v${config.version}`) throw new Error(`Tag ${tag} but app version ${config.version}`);

function notes() {
  const parts = readFileSync("CHANGELOG.md", "utf8").replaceAll("\r\n", "\n").split(/^## /m).slice(1);
  const part = parts.find((text) => text.split(/\s/, 1)[0] === config.version);
  const text = part?.slice(part.indexOf("\n")).trim();
  if (!text) throw new Error(`CHANGELOG.md has nothing for ${tag}`);
  return text;
}

/** The second line of a minisign key or signature: 2 bytes for the kind, 8 for the key's id, then the rest. */
const minisign = (text) => Buffer.from(Buffer.from(text, "base64").toString().split("\n")[1], "base64");

/** Installed copies only accept updates signed with the key they know, so check with that one. */
function signature(file) {
  const text = readFileSync(join(folder, `${file}.sig`), "utf8").trim();
  const known = minisign(config.plugins.updater.pubkey).subarray(10);
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: known.toString("base64url") }, format: "jwk" });
  const hash = createHash("blake2b512")
    .update(readFileSync(join(folder, file)))
    .digest();
  if (!verify(null, hash, key, minisign(text).subarray(10))) throw new Error(`${file} isn't signed with the app's key`);
  return text;
}

if (step === "notes") console.log(notes());
else if (step === "latest" && folder) {
  const releases = `https://github.com/${process.env.GITHUB_REPOSITORY}/releases/download/${tag}`;
  const platforms = Object.fromEntries(
    Object.entries(UPDATES).map(([system, file]) => [
      system,
      { signature: signature(file), url: `${releases}/${file}` },
    ]),
  );
  const latest = { version: config.version, pub_date: new Date().toISOString(), platforms };
  writeFileSync(join(folder, "latest.json"), `${JSON.stringify(latest, null, 2)}\n`);
} else throw new Error("Unknown step");
