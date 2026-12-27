# Going Online

The app only contacts the sites here. [SECURITY.md](../../SECURITY.md) tells users the same, so change both together. Check a site's terms before proposing a new one.

- **Updates** (`src-tauri/src/updates.rs`): from this repo's releases, and only installed after a click.
- **Prices for the data folder and price checks** (`src-tauri/src/ninja.rs`): from this repo's `prices` branch, at most every 15 minutes, once a league is chosen and Price Check is on.
- **Trade site** (`src-tauri/src/prices.rs`): searches, and the list of leagues when Settings opens with Price Check on.
- **Pictures** (`src-tauri/src/pictures.rs`): of the items and currency shown, from `repoe-fork.github.io`. Each is downloaded once and kept.
- **Builds** (`src-tauri/src/import.rs`): from a pobb.in or poe.ninja link the user just pasted, never in the background. Maxroll is not supported: its terms don't allow automated downloads without permission.

## Trade site

`/api/trade2` is the only undocumented GGG endpoint to use, and GGG could object to it at any time, so use it lightly:

- Only for a search the player clicked, never just because an item was copied, and never in the background.
- Always through the rate limiter, and with the app's own user agent.
- Never message sellers or buy anything.
- Keep searches simple and easy to read. Optimize one only when there is a reason, such as the site refusing it as too complex.
- `npm run trade` reads the site's lists of filters, modifiers and currency. GitHub runs it once for each release. If the site refuses, don't retry or work around it.

## poe.ninja

Its API rules ask desktop apps to go through their own backend. Ours is `scripts/prices.mjs`, which `.github/workflows/prices.yml` runs to update the `prices` branch. `service/` starts it from Cloudflare every hour, because GitHub skips most scheduled runs. The prices change about hourly, so don't collect them more often.

## Tests

`npm run test:app` uses stand-ins for every site (`tests/app/sites.mjs`) and never reaches the real ones. In debug builds, `EXILE_ARMOURY_SITES` sends every request except updates to another server.
