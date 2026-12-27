# Resources

Look things up here rather than rely on memory. Add a link when it settles a question that will come up again.

## Grinding Gear Games

- [Third-party policy](https://www.pathofexile.com/developer/docs#policy): what tools may do. For apps like this one, the clipboard may be read once per key press, only if the user knows what it is used for. Anything that interacts with the game or its files is banned.
- [Terms of Use](https://www.pathofexile.com/legal/terms-of-use-and-privacy-policy): section 7 covers third-party software.
- [API authorization](https://www.pathofexile.com/developer/docs/authorization) and [reference](https://www.pathofexile.com/developer/docs/reference): what an API key would allow, such as reading characters.

GGG was not accepting new API applications on 27 December 2026. When it does again:

- A desktop app must be a public OAuth client: no keys in the code or the installer.
- Requests need GGG's own user agent format, with a contact address.
- The app must show GGG's notice that it is not affiliated. The README has it.

## Data

- [Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2): modifiers, item types and weapon damage
- [RePoE](https://repoe-fork.github.io/poe2/): pictures and keywords, from the game's files
- [poe.ninja API](https://poe.ninja/docs/api): prices, and the rules for using them

## Building the app

- [Tauri 2](https://v2.tauri.app/start/), and [signing for macOS](https://v2.tauri.app/distribute/sign/macos/)
- [Windows design guidance](https://learn.microsoft.com/windows/apps/design/), [title bars](https://learn.microsoft.com/windows/apps/design/basics/titlebar-design), and [when a window may take the keyboard](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-setforegroundwindow#remarks)
- [Apple's Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/), for the macOS version
- [WCAG 2.2](https://www.w3.org/WAI/WCAG22/quickref/): contrast and other accessibility rules
- [Biome](https://biomejs.dev), [Playwright](https://playwright.dev) and [Cloudflare Workers](https://developers.cloudflare.com/workers/)
