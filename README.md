<div align="center">

<img src="src-tauri/icons/128x128.png" width="96" alt="">

# Exile Armoury

**A free, open source gear companion for Path of Exile 2.**

Copy an item in game to see whether it improves your build and what it is worth.

[![Latest release](https://img.shields.io/github/v/release/exile-armoury/exile-armoury)](https://github.com/exile-armoury/exile-armoury/releases/latest) [![Test](https://github.com/exile-armoury/exile-armoury/actions/workflows/test.yml/badge.svg)](https://github.com/exile-armoury/exile-armoury/actions/workflows/test.yml) [![Licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

[**Download**](#download) · [Getting started](#getting-started) · [User guide](docs/guide.md) · [Get involved](#get-involved) · [Report a problem](https://github.com/exile-armoury/exile-armoury/issues/new/choose)

<img src="docs/images/overview.jpg" alt="Price checked uniques in Exile Armoury, with the overlay showing what Headhunter sells for">

</div>

## Features

### Know whether an item is an upgrade

- Compares an item with what you are wearing, and gives a verdict: **Upgrade**, **Sidegrade**, **Risky** or **Skip**.
- Shows what gets better and worse, and warns when a swap lowers chaos resistance or may uncap an elemental resistance.
- Shows the tier and roll range of each modifier.

### Know what it is worth

- Estimates a price from similar listings on the trade site, when you select **Search**.
- Shows current prices for uniques and currency from [poe.ninja](https://poe.ninja/poe2/economy).
- Lists unidentified uniques by picture, so you can select the one that matches.

### Keep track of your build

- Imports builds from Path of Building 2, pobb.in and poe.ninja, for as many characters as you like.
- Shows all your gear in one place, including every weapon set.
- Keeps the last 100 items you copied, with their price checks.

### Bring your own AI assistant

- Keeps your build, gear and current prices in a folder that an AI assistant can read, so you can ask it for help with upgrades.

## Download

**[Download for Windows](https://github.com/exile-armoury/exile-armoury/releases/latest/download/Exile-Armoury-setup.exe)** · **[Download for Mac](https://github.com/exile-armoury/exile-armoury/releases/latest/download/Exile-Armoury-mac.zip)**

Requires Windows 10 or 11, or macOS 26 or later on Apple silicon. Windows may display an unknown publisher warning. On a Mac, move the app to **Applications** and open it. When macOS blocks it, select **Done**, then **Open Anyway** in **System Settings** → **Privacy & Security**.

Updates are offered in the app, and older versions are on the [releases page](https://github.com/exile-armoury/exile-armoury/releases).

## Getting Started

1. Set Path of Exile 2 to **Windowed Fullscreen** so that the overlay can appear above it.
2. Open **Settings** and import a build.
3. To see prices, turn on **Price Check** and select a league.
4. In game, hover over an item and press `Ctrl+C`.

The [user guide](docs/guide.md) covers each feature in detail.

## Your Game and Your Data

- **No automation:** Exile Armoury does not send input to the game or read its memory. It reads an item only after you copy it.
- **No account:** there is nothing to sign up for, and your characters stay on your computer.
- **Open:** all of the code is here. [SECURITY.md](SECURITY.md) lists everything the app can access and every site it contacts.

## Get Involved

Exile Armoury is a community project, and you do not need to write code to help.

| If you want to        | Start here                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| Report a wrong result | Open a [bug report](https://github.com/exile-armoury/exile-armoury/issues/new/choose) and paste the item text |
| Suggest a feature     | Open a [feature request](https://github.com/exile-armoury/exile-armoury/issues/new/choose)                    |
| Improve the guide     | Edit [docs/guide.md](docs/guide.md) and open a pull request                                                   |
| Change the code       | Read [CONTRIBUTING.md](CONTRIBUTING.md), then see [Development](#development)                                 |

## Development

The app is built with [Tauri](https://tauri.app), Rust and TypeScript. It requires [Rust](https://rustup.rs), Node.js 26, and the Visual Studio C++ Build Tools in Windows or the Xcode Command Line Tools on a Mac. Rustup installs the right Rust version the first time.

```
npm install
npm run tauri dev
```

See [AGENTS.md](AGENTS.md) for the project structure and release process, and [CHANGELOG.md](CHANGELOG.md) for what has changed.

## Credits

Exile Armoury builds on the work of others:

- [Path of Building Community](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2): item data, and the rules for modifiers and weapon damage.
- [poe.ninja](https://poe.ninja): prices for currency and uniques.
- [RePoE](https://github.com/repoe-fork/repoe): item pictures and keyword definitions.

[THIRD-PARTY.md](THIRD-PARTY.md) has the details and licences.

## Licence

Released under the [MIT licence](LICENSE).

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
