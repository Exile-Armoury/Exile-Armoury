# Security

To report a security issue, [submit a private report](https://github.com/exile-armoury/exile-armoury/security/advisories/new). Do not open a public issue.

Only the latest release receives security fixes.

## What the App Can Access

- **Clipboard:** read only after you copy something while Path of Exile 2 is the active window, or when you right-click the **Import Code** box to paste.
- **Keyboard and mouse:** used only while the overlay is open, to close it or operate its price check. The app checks for `Esc` and mouse clicks, and the game does not receive `Esc` during this time. When you select a box in the overlay, it receives keyboard input until you finish. Nothing is recorded or sent.
- **Files:** the app's settings, the last 100 items you copied with their price checks, and the data folder with your characters, which is in Documents unless you choose another.
- **Permissions on a Mac:** macOS asks before the app opens your Documents folder, and may ask before it reads the clipboard. The app needs no other permission.
- **Network:**
  - **GitHub:** checks for and downloads updates. Automatic checks can be turned off in **Settings**.
  - **pobb.in and poe.ninja:** fetch a build when you import its link. Import codes are read locally.
  - **pathofexile.com:** provides the list of leagues when **Settings** is opened with **Price Check** on. Once a league is selected, price checks send the stats of the copied item.
  - **GitHub, for prices:** provides poe.ninja's price lists for the selected league. It does not receive the copied item.
  - **Item pictures:** downloads pictures of the items and currency shown, including when **Price Check** is off. Each is downloaded once and kept on your computer.

Your account name is stored only on your computer. Turning off **Price Check** stops all price and league requests.

Updates are signed. The app rejects any update that does not match the public key in `src-tauri/tauri.conf.json`.
