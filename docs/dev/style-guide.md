# Style Guide

For anything users see. It keeps the overlay, History, Gear, Settings and the tray menu looking like one app. Reuse what is here before making something new, and update this guide when a pattern changes.

## New UI

Start with a mockup in plain HTML, CSS and JavaScript, and build it in the app once the maintainer is happy with it. Small changes, such as one more switch in Settings, can go straight in.

- Use the real `src/style.css` and the class names of the app, so that it looks the same. Show realistic items, and the states that matter: empty, loading, an error and long text.
- Name it `<name>.local.html` in the top folder. Git ignores those, and `npm run dev` serves it at `http://localhost:1420/<name>.local.html`.
- What the maintainer approves includes the wording.

## Windows and macOS

Follow Microsoft's guidance on Windows, and Apple's on macOS. [resources.md](resources.md) links both. Read the page about a control or pattern before you add or change one, and ask the maintainer where it disagrees with this guide.

- What the system has too follows that system: title bar, menus, tray or menu bar, dialogs and shortcuts. Items, prices and colours look the same on both.
- Take the keyboard only when the player just asked for it, such as by opening the app or clicking a box. Never for news, such as a price or an update, and never from a window they went to since.

## Colours and sizes

`src/style.css` is the only place for them, so they aren't repeated here.

- Use its variables, never a colour of your own. Each is set for both dark and light, and the overlay is always dark.
- Use a text size, spacing and corner that is already there. Text sizes are in `rem`, because the user can choose Small, Medium or Large.
- Text keeps a contrast of at least 4.5:1 on both backgrounds.
- Use `--muted` for what is off, not transparency. Only disabled controls are faded.
- Colour is never the only sign: pair it with a word, a heading or ⚠.
- High contrast themes drop our colours and backgrounds. Anything that shows a state, such as what is selected, needs a rule in the `forced-colors` part of `src/style.css`.

## Patterns

- **Answer first:** a panel starts with its verdict or price in large text, then why, then the details in grey. One about an item uses `itemHead`: the picture, the answer and the name.
- **Lists and panels:** History and Gear show small cards, all the same size, with the open one in a panel on the right (`.split`). In a narrow window the panel takes their place, with **Back**. The left edge of a card is its verdict. In Gear and the overlay's price check it is the rarity.
- **One order:** an item, its price check and a listing all have the item itself, defences or damage, implicit, prefixes, then suffixes. No empty rows.
- **Tables** use `.table`: kind, name, numbers, then tier or change. Headings come from `sectionHeading`, and a minimum is always under Min.
- **Prices** come from `priceText`: one number with the currency's picture and full name. "~" is only for our own estimates.
- **Keywords** come from `keyWordText`, never coloured by hand.
- **Badges** (`.badge`) show states such as Corrupted, Fractured or Outlier.

## Controls

- Whatever the pointer can do in the window works with the keyboard too, tooltips included, and has a name for screen readers. The overlay is the exception: it leaves the keyboard to the game.
- Settings uses switches, and changes apply at once. Don't confirm a change: the control shows it.
- In a price check, what is about the item is a button with its number inside, and modifiers have checkboxes. One that is off keeps its number, in grey.
- Buttons use the shared `button` styles, with a hover and a pressed state. One whose action takes a moment is disabled until it is done.

## Wording

Show the maintainer the exact wording first, with the old next to it.

- Formal and neutral: "and" rather than "&", no contractions, chatty phrases or exclamation marks. The README and other public documents use the same tone.
- Less is more. Add helper text only for what the name and options don't already say, in one short, direct phrase. Most settings need none.
- Title Case for headings, setting names, options, buttons and menu items. Sentence case for sentences, such as notes and messages.
- The README is a general overview. Details go in `docs/guide.md`.

Use one name for each thing:

- **import code:** the text Path of Building 2 generates to share a build. Not "export code" or "build code".
- **data folder:** where gear is saved.
- **Overlay**, **Overlay and App** and **App:** where item results show, in Settings and the tray.
- **Set as …:** the button that saves an item as the one being worn.

## Before you finish

Look at the change on screen: in the overlay and the window if both show it, in dark and light, at Small and Large text, and in a narrow window.
