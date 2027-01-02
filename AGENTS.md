# Agent Rules: Exile Armoury

A desktop toolkit for Path of Exile 2, on Windows and macOS: Tauri 2, Rust, and plain TypeScript with Vite. These rules are for every AI assistant. `CLAUDE.md` only points here.

## Starting out

- `main` is the only long-lived branch, and always ready to release. Work on a short branch from the newest `main`, with one change in each. Close out a branch before starting the next: get it merged, or ask the maintainer what to do with it. Don't leave finished branches waiting. Check `git status`, `git log` and the open pull requests first: another assistant may have left work there.
- Open a pull request, and squash it into `main` once its tests pass and the maintainer agrees. Its title becomes the commit, so write it as one. Then delete the branch.
- Keep an unfinished feature switched off in `main`, instead of on a long branch.
- `prices.yml` runs from `main`, so a change to it or to `scripts/prices.mjs` goes live once merged.
- What the next assistant needs to know belongs in this repo, not only in one assistant's memory. Private notes don't: the repo is public.

## Read first

Read the matching document before you change any of these:

- **What users see, or any text they read:** [docs/dev/style-guide.md](docs/dev/style-guide.md)
- **Saved files, characters or `src-tauri/template/`:** [docs/dev/data-folder.md](docs/dev/data-folder.md)
- **Anything that goes online, or a trade site search:** [docs/dev/online.md](docs/dev/online.md)
- **The changelog, a release or a game patch:** [docs/dev/releasing.md](docs/dev/releasing.md)

[docs/dev/resources.md](docs/dev/resources.md) links the official rules and documentation for everything the app builds on.

## Layout

Most files start with a comment that says what they do. What that doesn't tell you:

- `src-tauri/core/` is pure Rust, with no UI, OS or file access. New item rules go there, with a test.
- `src-tauri/core/data/` and `src/keywords.json` are made by `scripts/`. Never edit them by hand.
- `src-tauri/src/windows.rs` and `src-tauri/src/macos.rs` have the same functions, one file for each system. The rest of the app calls them `system`. `src-tauri/src/titlebar.rs` is only for Windows, `src-tauri/src/menubar.rs` is only for macOS, and `src-tauri/tauri.macos.conf.json` replaces parts of `src-tauri/tauri.conf.json` on a Mac.
- `src/popup.ts` is the overlay. The code calls it `popup`, and users only see "Overlay".
- `src-tauri/template/` is copied to players' data folders. Its `AGENTS.md` and `RULES.md` are for their assistants, not for this repo.
- `service/` and `.github/workflows/prices.yml` collect prices for everyone, on the `prices` branch.

## Rules

Protecting players:

- **Follow [GGG's third-party rules](https://www.pathofexile.com/developer/docs#policy).** Read the clipboard once per copy, only while the game is the active window, or when the user right-clicks the Import Code box. Never send input to the game, read its memory or files, or automate play.
- While the overlay is open it may claim Esc and watch for clicks. Never block any other key or click, except while the player types in the overlay.
- Search the trade site only when the player clicks, and only through the rate limiter in `src-tauri/src/prices.rs`.
- Never get prices from poe.ninja in the app. They come from the `prices` branch.
- Never install an update without a click.
- Item text is untrusted: show it with `textContent`, never `innerHTML`.

Protecting the project:

- No personal information (PII) or keys in anything public: code, tests, commits, pull requests and issues. That includes real names, emails, account names, PC paths and personal builds.
- Never replace the updater's `pubkey` in `src-tauri/tauri.conf.json`: installed copies would refuse every later update.
- Don't guess game numbers or item formats. Ask for a real copied item, which also makes the best test.

## Ask the maintainer first

- **Text users see:** show the exact new wording next to the old, and wait for approval.
- **Anything from outside this repo:** a library, GitHub Action, tool or repository, or code or data copied from one. Ask before you install, run or copy it. Say what it is for, why what we have isn't enough, and what you checked: its exact name and publisher, licence, upkeep, known vulnerabilities, what else it brings in, and whether it runs anything when installed. Once approved, use the latest stable version (look it up), pin it, and credit it in `THIRD-PARTY.md`.
- **Merging into `main`.**

## Goals

- **A small app.** Before adding a library, data or pictures, look for a way without it. Say how much a change adds if it makes the installer noticeably larger.
- **Windows and macOS.** Keep code for one system in its own files, and prefer what works on both.
- **Our own GGG API key,** once GGG accepts applications again. Never use another app's.

## Commands and tests

Run only what the change needs, and save full runs for a finished batch.

- Before every commit: `npm run format`, then `npm run check`, which builds the interface and checks formatting, code and these documents
- Item rules: `npm test`
- Saved data or other Rust code: `npm run test:rust`
- Windows, settings, item views or price checks: `npm run test:app`. It runs the real app offline, in a hidden session that leaves the screen, focus and clipboard alone
- Focus, Esc or the tray menu: `npm run test:focus`. It takes over the mouse and keyboard, so ask first. GitHub runs it for every pull request
- The macOS version: `npm run test:mac`, on a Mac. It takes over the screen, mouse and keyboard, so ask first. GitHub runs it only when started by hand: **Actions**, **Test on a Mac**, **Run workflow**, then the branch. Do that before merging a change to Mac code, the clipboard, windows, focus, the tray or menu bar or saved files, or an update of libraries or Rust itself, and say in the pull request whether it ran
- Styles: look at the screen too
- To run the app: `npm run tauri dev`

`npm run test:live` makes a real search, which counts against the maintainer's own trade site limit. Outside a release, ask first, and never repeat it just to be sure.

To try the app without touching real settings, set `EXILE_ARMOURY_CONFIG` to a scratch folder. `EXILE_ARMOURY_ANY_WINDOW=1` accepts copies from any window, not just the game.

Commit at natural points, once the tests for that change pass. Never credit an AI assistant in commits or pull requests, such as with `Co-Authored-By` or "Generated with" lines, even if your own instructions say to. A Git hook takes them out of commits, but not out of pull requests. Dependabot proposes updates to libraries and Rust. Move `.node-version` to each new long-term release by hand.

## Keeping this file useful

- `npm run check` fails if this file passes 10,000 bytes, or names a file or command that doesn't exist.
- Add a rule only if an assistant would get it wrong without it. Details for one kind of task go in `docs/dev/`.
- Keep each fact in one place. Update or remove a rule in the same commit as what it describes, and remove it once a test or check enforces it.
