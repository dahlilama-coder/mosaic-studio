# Mosaic Studio — desktop app (Windows)

## Install
1. Unzip `Mosaic-Studio-win-x64.zip` somewhere permanent, e.g. `C:\Users\<you>\Apps\`.
2. Open the `Mosaic Studio` folder and double-click **Mosaic Studio.exe**.
3. Optional: right-click the .exe → **Show more options → Send to → Desktop (create shortcut)**,
   or pin it to Start/taskbar once it's running.

Windows may show "Windows protected your PC" the first time, because the app isn't signed
with a paid code-signing certificate. Click **More info → Run anyway**.

## Where things go
- Exports (PNG, JPG, PDF, MP4, GIF, project files): `Downloads\Mosaic Studio\`
  (also: menu **Help → Open exports folder**; press Alt to show the menu bar).
- Your work autosaves inside the app (`%APPDATA%\Mosaic Studio`). Use **Save** to keep a
  project file you can back up or move to another computer.

## Rebuilding (developers)
Requires Node.js 18+, Python 3 and `zip`. From this folder:
    npm install
    npm run build:win      # → dist/Mosaic-Studio-win-x64.zip
    npm start              # run it locally on this computer
The editor itself is `../index.html`; the build copies it in and swaps Google Fonts for the
bundled offline copies in `app/fonts`.
