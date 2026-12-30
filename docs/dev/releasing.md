# Releasing

## Changelog

`CHANGELOG.md` is for players, and each version's part is shown on its release page. It follows [Keep a Changelog](https://keepachangelog.com), kept simple.

- Add a line under `## Unreleased` only for what players would notice: new features, changed behaviour, fixes for problems they could run into, security fixes, and anything they need to do after updating. Most commits need none.
- Say what changes for the player, in one short line, and have the maintainer approve the wording. No filler such as "Minor fixes and improvements".

## Release

1. In Windows, run `npm run test:all`, then `npm run test:live` once. Start **Test on a Mac** on `main` in GitHub's **Actions**, and wait until it passes.
2. Set the same version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`.
3. Review the lines under `## Unreleased` together, not one by one. None may contradict or repeat another, the last releases or `docs/guide.md`, or describe something that was changed again or that players would not notice. Show the maintainer the old and new wording of any change.
4. In `CHANGELOG.md`, rename `## Unreleased` to the version. The release fails without a part for it.
5. Review `AGENTS.md` and `docs/dev/` for anything out of date.
6. Commit steps 2 to 5 on a short branch, and squash it into `main` through a pull request, as `AGENTS.md` describes. Once the maintainer agrees to release, tag that commit on `main`, such as `v0.7.0`, and push the tag. A published release can't be changed: fixing one takes a new version.
7. Compare the sizes of the Windows installer and the Mac app with the last release's. If one grew by more than 10%, find out why and tell the maintainer. In 0.6.2 the installer was 3.6 MB.

GitHub then updates the trade site's lists once, and runs the tests and builds and signs the app on Windows and macOS. It collects everything in a draft release, and publishes it only when both are ready. Installed copies read its `latest.json`.

- If GitHub has no Mac free, that job is cancelled and nothing is published. Run only the failed jobs again: the draft keeps the rest.
- The `draft` job's log shows what was new or gone in the trade site's lists. The repo's own copy stays as it was.
- The release fails if the site has a kind of gear the app doesn't know, or no longer has something the app uses. Fix that first.
- If the site refuses the requests, that job warns and uses the repo's copy. Don't work around it, or use another project's copy.
- Signing uses the repo secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. `scripts/release.mjs` checks the result with the app's own key.
- The Mac app is only signed for updates, not by Apple, which costs money each year. Players approve it once.

## After a game patch

1. Update Path of Building 2, then run `node scripts/weapons.mjs "<PoB2 folder>"` and `node scripts/mods.mjs "<PoB2 folder>"`.
2. Once RePoE has the patch, run `node scripts/repoe.mjs`.
3. Check the changes in `src-tauri/core/data/`.

The next release updates the trade site's lists.
