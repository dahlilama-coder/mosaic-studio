# Mosaic desktop apps (Windows)

Two apps are built from this folder:
- **Mosaic Studio** (design editor), shipped as `Mosaic-Studio-win-x64.zip`
- **Mosaic Photo** (photo editor), shipped as `Mosaic-Photo-win-x64.zip`

## Install
1. Unzip the zip somewhere permanent, e.g. `C:\Users\<you>\Apps\`.
2. Open the unzipped folder and double-click **Mosaic Studio.exe** or **Mosaic Photo.exe**.
3. Optional: right-click the .exe → **Show more options → Send to → Desktop (create shortcut)**,
   or pin it to Start/taskbar once it's running.

The first time, Windows may say "Windows protected your PC". The apps aren't signed
with a paid code-signing certificate. Click **More info → Run anyway**.

## Where things go
- Exports are saved to `Downloads\Mosaic Studio\` or `Downloads\Mosaic Photo\`.
  The menu **Help → Open exports folder** opens it; press Alt to show the menu bar.
- Mosaic Studio autosaves inside the app. To keep a copy you can back up or move, use
  **Save** in Studio or **File → Save project (.mphoto)** in Photo.

## Rebuilding (developers)
You need Node.js 18+, Python 3 and `zip`. From this folder:
    npm install
    bash build.sh studio   # → dist/Mosaic-Studio-win-x64.zip
    bash build.sh photo    # → dist/Mosaic-Photo-win-x64.zip
    npm start              # runs whichever app was built last, on this computer
The editors are `../index.html` (Studio) and `../photo/index.html` (Photo). The build copies
one of them in and swaps Google Fonts for the bundled offline copies in `app/fonts`.
