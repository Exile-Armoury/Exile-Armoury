# Data Folder

Where players' characters are saved: `Exile Armoury` in Documents, or a folder they choose in Settings. Players already have these files, so a change to their names or format breaks existing folders.

`src-tauri/src/data.rs` and `src-tauri/src/characters.rs` are the only code that reads or writes characters.

## Characters

Each has a folder, `characters/<name>/`, and `characters/active.txt` names the one being played. The list of characters is whatever folders are there. In each:

- `notes/current-build.xml`: the imported build. The app's only copy.
- `notes/gear/<slot>.txt`: raw item text, as copied from the game.
- `notes/gear/changed.txt`: the slots changed in the app since the build was imported.
- `notes/current-build.md`: a summary for AI assistants, written when the build or gear changes.
- `notes/character.md`: the app only reads it, for its `Fire/Cold/Lightning/Chaos res` table rows.
- `guides/`: for the player and their assistant. The app doesn't read it.

Each file has one writer: the app owns the build and gear, and the assistant owns `character.md` and `guides/`. Don't store anything twice.

When there is a build, it replaces `character.md` and `notes/gear/`, except for:

- slots in `changed.txt`. One without a saved item is empty
- a saved copy of the same weapon, because builds don't include weapon damage and ours is an estimate

Folders chosen in 0.3.0 and earlier have one character straight in the data folder, with the same `notes` inside. The app still supports them.

## For AI assistants

The app replaces the files in `prices/` (poe.ninja's prices) and `trade/` (how to search the trade site) in the top folder. `src-tauri/src/assistant.rs` writes them. Players' assistants only write links to searches, which the player opens. They never search the site or the player's stash themselves.

The files in `src-tauri/template/` are added to the default folder, and to any other when it is chosen. Files the player changed are never replaced.

The template's `AGENTS.md` and `README.md` are brought up to date if they are still exactly as an older version added them. When you change either, add the released text to `src-tauri/template/old/` and to `OLD` in `src-tauri/src/data.rs`.
